"use strict";

/**
 * 1.1.0 fleet backup ("Backups für alle erstellen"): scope, Gen1/offline/
 * critical pre-filter, second confirmation for critical devices, archive
 * verification and the optional per-device retention cleanup.
 * All identifiers are synthetic.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { ShellyAdminRuntime } = require("../lib/runtime");
const { BackupRepository } = require("../lib/backup-repository");

const DAY = 86400000;

function fleet() {
  return [
    { id: "gen1-plug", name: "Gen1 Plug", ip: "192.0.2.11", generation: 1, reachable: true, deviceClass: "standard" },
    { id: "gen2-missing", name: "Lamp", ip: "192.0.2.12", generation: 2, reachable: true, deviceClass: "standard" },
    { id: "gen3-fresh", name: "Desk", ip: "192.0.2.13", generation: 3, reachable: true, deviceClass: "standard" },
    { id: "gen3-stale", name: "Hall", ip: "192.0.2.14", generation: 3, reachable: true, deviceClass: "standard" },
    { id: "gen4-critical", name: "Freezer", ip: "192.0.2.15", generation: 4, reachable: true, deviceClass: "standard", dashboardCritical: true },
    { id: "gen2-offline", name: "Garden", ip: "192.0.2.16", generation: 2, reachable: false, deviceClass: "standard" }
  ];
}

async function setup(t, options = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "shelly-admin-fleet-backup-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const repository = new BackupRepository({ directory, retentionCount: 20, retentionDays: 3650 });
  await repository.initialize();
  const seed = async (deviceId, ageDays, imported = false) => {
    const record = await repository.store({ id: deviceId, name: deviceId }, Buffer.from(`PK${deviceId}${ageDays}${Math.random()}`), imported ? { content: { importedOffline: true } } : {}, "key");
    const stored = repository.records.find((item) => item.id === record.id);
    stored.capturedAt = new Date(Date.now() - ageDays * DAY).toISOString();
    await repository.writeIndex();
    return record.id;
  };
  const created = [];
  const runtime = Object.create(ShellyAdminRuntime.prototype);
  Object.assign(runtime, {
    config: { maintenanceDeviceTimeoutMs: 30000, maintenanceRunTimeoutMs: 600000 },
    policies: {},
    inventory: { applyPolicies() {}, applyDeviceSettings() {}, list: () => (options.devices || fleet()) },
    getDeviceSettingsResolver: () => null,
    resolveDeviceSettings: () => ({}),
    backupRepository: repository,
    backupService: {
      freshnessDays: 30,
      freshness: (id) => repository.freshness(id, 30),
      async create(device, createOptions) {
        if (createOptions.dryRun !== false) return { schema: "shelly-admin.backup-plan/1", eligible: true, device: { id: device.id } };
        if (options.unsupported && options.unsupported.includes(device.id)) throw Object.assign(new Error("unsupported"), { code: "ERR_BACKUP_UNSUPPORTED" });
        created.push(device.id);
        const backup = await repository.store(device, Buffer.from(`PKnew-${device.id}-${Math.random()}`), {}, "key");
        if (options.corrupt === device.id) {
          await fs.writeFile(path.join(repository.archiveDirectory, backup.archive), "tampered");
        }
        return { schema: "shelly-admin.backup-result/1", status: "completed", device: { id: device.id }, backup };
      }
    },
    operationCoordinator: null,
    maintenanceHistory: [],
    reportMaintenanceProgress() {},
    async save() {}
  });
  return { runtime, repository, seed, created };
}

const statusOf = (result, id) => result.results.find((item) => item.device.id === id);

test("fleet backup dry run skips Gen1, offline, current and critical devices without contacting them", async (t) => {
  const { runtime, seed } = await setup(t);
  await seed("gen3-fresh", 2);
  await seed("gen3-stale", 45);
  const result = await runtime.maintainAdvanced({ action: "backup", allowAll: true, selectors: [], dryRun: true });
  assert.equal(statusOf(result, "gen1-plug").reason, "generation-1");
  assert.equal(statusOf(result, "gen2-offline").reason, "offline");
  assert.equal(statusOf(result, "gen3-fresh").reason, "backup-current");
  assert.equal(statusOf(result, "gen4-critical").reason, "critical-excluded");
  assert.equal(statusOf(result, "gen4-critical").critical, true);
  assert.equal(statusOf(result, "gen2-missing").status, "dry-run");
  assert.equal(statusOf(result, "gen3-stale").status, "dry-run");
  assert.equal(result.summary.wouldBackUp, 2);
  assert.equal(result.summary.criticalExcluded, 1);
  assert.equal(result.state, "completed", "expected skips are not issues");
  assert.deepEqual(result.fleetBackup, { scope: "missing-or-stale", includeCritical: false, keepPerDevice: null });
});

test("scope 'all' also re-backs up current devices; critical devices need a separate live confirmation", async (t) => {
  const { runtime, seed, created } = await setup(t);
  await seed("gen3-fresh", 2);
  const plan = await runtime.maintainAdvanced({ action: "backup", allowAll: true, selectors: [], dryRun: true, backupScope: "all", includeCritical: true });
  assert.equal(statusOf(plan, "gen3-fresh").status, "dry-run");
  assert.equal(statusOf(plan, "gen4-critical").status, "dry-run", "dry run may include critical devices");
  await assert.rejects(
    runtime.maintainAdvanced({ action: "backup", allowAll: true, selectors: [], dryRun: false, confirmed: true, backupScope: "all", includeCritical: true }),
    { code: "ERR_CONFIRMATION_REQUIRED" }
  );
  assert.deepEqual(created, [], "nothing was contacted");
  const live = await runtime.maintainAdvanced({ action: "backup", allowAll: true, selectors: [], dryRun: false, confirmed: true, backupScope: "all", includeCritical: true, confirmCritical: true });
  assert.deepEqual(created.sort(), ["gen2-missing", "gen3-fresh", "gen3-stale", "gen4-critical"]);
  assert.equal(live.summary.updated, 4);
});

test("live fleet backup requires confirmation and rejects invalid scope and retention values", async (t) => {
  const { runtime, created } = await setup(t);
  await assert.rejects(runtime.maintainAdvanced({ action: "backup", allowAll: true, selectors: [], dryRun: false }), { code: "ERR_CONFIRMATION_REQUIRED" });
  await assert.rejects(runtime.maintainAdvanced({ action: "backup", allowAll: true, selectors: [], backupScope: "everything" }), { code: "ERR_BACKUP_SCOPE" });
  for (const keepPerDevice of [0, 51, 2.5, "x"]) {
    await assert.rejects(runtime.maintainAdvanced({ action: "backup", allowAll: true, selectors: [], keepPerDevice }), { code: "ERR_BACKUP_KEEP" });
  }
  await assert.rejects(runtime.maintainAdvanced({ action: "backup", selectors: ["gen2-missing"], keepPerDevice: 3 }), { code: "ERR_BACKUP_SCOPE" }, "fleet options are rejected for explicit selections");
  assert.deepEqual(created, []);
});

test("cleanup keeps the newest N local backups, never imported ones, and only after a verified backup", async (t) => {
  const { runtime, repository, seed } = await setup(t, { devices: [fleet()[3]] });
  const old = [];
  for (const age of [40, 50, 60, 70]) old.push(await seed("gen3-stale", age));
  const imported = await seed("gen3-stale", 80, true);
  const result = await runtime.maintainAdvanced({ action: "backup", allowAll: true, selectors: [], dryRun: false, confirmed: true, keepPerDevice: 3 });
  const item = statusOf(result, "gen3-stale");
  assert.equal(item.status, "completed");
  assert.equal(item.response.archiveVerified, true);
  assert.equal(item.response.cleanup.deleted, 2);
  const remaining = repository.list("gen3-stale").map((record) => record.id);
  assert.ok(remaining.includes(item.response.backup.id), "new backup is kept");
  assert.ok(remaining.includes(old[0]) && remaining.includes(old[1]), "two newest old backups are kept");
  assert.ok(!remaining.includes(old[2]) && !remaining.includes(old[3]), "older backups are removed");
  assert.ok(remaining.includes(imported), "imported offline backups are never removed");
  assert.equal(result.summary.cleanedUp, 2);
});

test("a backup that fails verification is a failure and deletes nothing; unsupported devices are not failures", async (t) => {
  const devices = [fleet()[1], fleet()[3]];
  const { runtime, repository, seed } = await setup(t, { devices, corrupt: "gen3-stale", unsupported: ["gen2-missing"] });
  const old = [await seed("gen3-stale", 40), await seed("gen3-stale", 50)];
  const result = await runtime.maintainAdvanced({ action: "backup", allowAll: true, selectors: [], dryRun: false, confirmed: true, keepPerDevice: 1 });
  assert.equal(statusOf(result, "gen3-stale").status, "failed");
  assert.equal(statusOf(result, "gen3-stale").error.code, "ERR_BACKUP_VERIFY");
  assert.equal(statusOf(result, "gen2-missing").status, "unsupported");
  for (const id of old) assert.ok(repository.get(id), "old backups survive a failed verification");
  assert.equal(repository.list("gen3-stale").length, 2, "the unverified archive is not left in the index");
  assert.equal(result.state, "completed-with-issues");
});

test("pruneDevice protects the last backup and validates its limit", async (t) => {
  const { repository, seed } = await setup(t);
  const only = await seed("gen2-missing", 5);
  assert.deepEqual(await repository.pruneDevice("gen2-missing", 1), { deleted: 0, kept: 1, cleanupIncomplete: false });
  assert.ok(repository.get(only));
  await assert.rejects(repository.pruneDevice("gen2-missing", 0), { code: "ERR_BACKUP_KEEP" });
});

test("dashboard 08: fleet backup needs a matching fresh dry run, unlock, confirmation and critical confirmation", () => {
  const vm = require("node:vm");
  const flow = JSON.parse(require("node:fs").readFileSync(path.join(__dirname, "..", "examples", "08-dashboard-safe-change-tls.json"), "utf8"));
  const byName = (name) => flow.find((node) => node.name === name);
  const store = new Map();
  const run = (node, msg) => {
    const box = { msg, result: undefined, node: { status() {}, send() {}, warn() {}, error(e) { throw new Error(String(e)); } },
      flow: { get: (k) => store.get(k), set: (k, v) => store.set(k, v) }, context: { get() {}, set() {} }, global: { get() {} }, env: { get() {} }, setTimeout() {}, clearTimeout() {} };
    vm.runInNewContext(`result = (function(){${node.func}\n})()`, box);
    return box.result;
  };
  const gate = byName("Befehl prüfen & weiterleiten");
  const send = (payload) => run(gate, { payload: { target: "maintenance", ...payload } })[2];
  const plan = send({ action: "backup-plan-all", backupScope: "all", includeCritical: true });
  assert.deepEqual({ allowAll: plan.allowAll, dryRun: plan.dryRun, backupScope: plan.backupScope, includeCritical: plan.includeCritical }, { allowAll: true, dryRun: true, backupScope: "all", includeCritical: true });
  assert.equal(plan.devices, undefined, "fleet runs never send a device list");

  store.set("shellyArmedUntil", Date.now() + 600000);
  const create = { action: "backup-create-all", backupScope: "all", includeCritical: true, confirm: true, confirmCritical: true, keepPerDevice: 3 };
  assert.equal(send(create), null, "blocked without a dry run");
  const dryRun = { schema: "shelly-admin.maintenance-result/1", action: "backup", state: "completed", dryRun: true, runId: "r1", timestamp: new Date().toISOString(),
    summary: { wouldBackUp: 1 }, fleetBackup: { scope: "all", includeCritical: true, keepPerDevice: null },
    results: [{ device: { id: "synthetic-1", name: "Synthetic" }, action: "backup", dryRun: true, status: "dry-run", critical: true, response: { schema: "shelly-admin.backup-plan/1", eligible: true } }] };
  assert.deepEqual(JSON.parse(JSON.stringify(run(byName("Shelly-Modell aktualisieren"), { source: "maint", payload: dryRun }))), { trigger: true });
  assert.equal(send({ ...create, confirmCritical: false }), null, "critical devices need the second confirmation");
  assert.equal(send({ ...create, backupScope: "missing-or-stale" }), null, "dry run must match the options");
  assert.equal(send({ ...create, keepPerDevice: 0 }), null, "retention is validated");
  assert.equal(send({ ...create, confirm: false }), null);
  const live = send(create);
  assert.deepEqual({ dryRun: live.dryRun, confirm: live.confirm, confirmCritical: live.confirmCritical, keepPerDevice: live.keepPerDevice, failFast: live.failFast },
    { dryRun: false, confirm: true, confirmCritical: true, keepPerDevice: 3, failFast: false });
  store.set("shellyArmedUntil", 0);
  assert.equal(send(create), null, "locked maintenance blocks");

  const template = byName("Backup & Konfigurationszentrale").format;
  assert.ok(template.includes("fleetBackupClick") && template.includes("fbAckReboot") && template.includes("fleet-critical"));
  assert.ok(template.includes("Shelly → Dashboard Wartung Ergebnis"), "missing overview hint names the return link");
});
