"use strict";

/**
 * 1.1.0 backup firmware requirement: native backups need Gen2+ firmware 2.x.
 * The advertised RPC methods remain the only support criterion; the reason
 * code only explains why a device cannot be backed up. Identifiers are
 * synthetic.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { BackupService } = require("../lib/backup-service");
const { ShellyAdminRuntime } = require("../lib/runtime");

const METHODS = ["Sys.CreateBackup", "Sys.DownloadBackup", "Shelly.GetStatus"];

function service(methods) {
  return new BackupService({ async listMethods() { return methods; } }, null);
}

test("capability explains a missing backup with firmware below 2.0.0", async () => {
  const old = await service(["Shelly.GetStatus"]).capability({ id: "a", generation: 2, firmware: { current: "1.4.4" } });
  assert.equal(old.supported, false);
  assert.equal(old.reason, "firmware-below-2.0.0");
  assert.equal(old.firmware, "1.4.4");
  assert.equal(old.minimumFirmware, "2.0.0");

  const build = await service(["Shelly.GetStatus"]).capability({ id: "b", generation: 2, firmware: { current: "20241011-114455/1.4.4-g6d2a586" } });
  assert.equal(build.reason, "firmware-below-2.0.0", "Gen2 build identifiers are parsed");

  const newer = await service(["Shelly.GetStatus"]).capability({ id: "c", generation: 3, firmware: { current: "2.2.0" } });
  assert.equal(newer.reason, "methods-not-advertised");

  const unknown = await service(["Shelly.GetStatus"]).capability({ id: "d", generation: 2 });
  assert.equal(unknown.reason, "methods-not-advertised", "unknown firmware is not guessed");

  const supported = await service(METHODS).capability({ id: "e", generation: 2, firmware: { current: "1.4.4" } });
  assert.equal(supported.supported, true, "advertised methods win over the version");
  assert.equal(supported.reason, null);
});

function runtimeWith(create, devices) {
  const runtime = Object.create(ShellyAdminRuntime.prototype);
  Object.assign(runtime, {
    config: { maintenanceDeviceTimeoutMs: 30000, maintenanceRunTimeoutMs: 600000 },
    policies: {},
    inventory: { applyPolicies() {}, applyDeviceSettings() {}, list: () => devices },
    getDeviceSettingsResolver: () => null,
    resolveDeviceSettings: () => ({}),
    backupRepository: { list: () => [], freshness: () => ({ state: "missing", fresh: false }) },
    backupService: { freshnessDays: 30, freshness: () => ({ state: "missing", fresh: false }), create },
    operationCoordinator: null,
    maintenanceHistory: [],
    emitSafely() {},
    async save() {}
  });
  runtime.reportMaintenanceProgress = () => {};
  return runtime;
}

const devices = [
  { id: "plus-old", name: "Old", ip: "192.0.2.21", generation: 2, reachable: true, deviceClass: "standard", firmware: { current: "1.4.4" } },
  { id: "plus-new", name: "New", ip: "192.0.2.22", generation: 2, reachable: true, deviceClass: "standard", firmware: { current: "2.2.0" } },
  { id: "plus-busy", name: "Busy", ip: "192.0.2.23", generation: 3, reachable: true, deviceClass: "standard", firmware: { current: "2.2.0" } }
];

const plans = {
  "plus-old": { eligible: false, capability: { supported: false, reason: "firmware-below-2.0.0" } },
  "plus-new": { eligible: false, capability: { supported: false, reason: "methods-not-advertised" } },
  "plus-busy": { eligible: false, capability: { supported: true, reason: null } }
};

test("fleet dry run reports the unsupported reason per device", async () => {
  const runtime = runtimeWith(async (device) => ({ schema: "shelly-admin.backup-plan/1", device: { id: device.id }, ...plans[device.id] }), devices);
  const result = await runtime.maintainAdvanced({ action: "backup", allowAll: true, selectors: [], dryRun: true });
  const reason = (id) => result.results.find((item) => item.device.id === id);
  assert.equal(reason("plus-old").status, "unsupported");
  assert.equal(reason("plus-old").reason, "firmware-below-2.0.0");
  assert.equal(reason("plus-new").reason, "methods-not-advertised");
  assert.equal(reason("plus-busy").reason, "not-eligible");
  assert.equal(result.summary.wouldBackUp, 0);
});

test("live fleet run keeps the firmware reason of an unsupported device", async () => {
  const runtime = runtimeWith(async (device, options) => {
    if (options.dryRun !== false) return { eligible: true };
    throw Object.assign(new Error("unsupported"), { code: "ERR_BACKUP_UNSUPPORTED", details: plans[device.id] });
  }, devices.slice(0, 1));
  const result = await runtime.maintainAdvanced({ action: "backup", allowAll: true, selectors: [], dryRun: false, confirmed: true });
  assert.equal(result.results[0].status, "unsupported");
  assert.equal(result.results[0].reason, "firmware-below-2.0.0");
  assert.equal(result.errors.length, 0);
});

test("dashboard 08 names the firmware 2.x requirement and explains a disabled start button", () => {
  const flow = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "examples", "08-dashboard-safe-change-tls.json"), "utf8"));
  const card = flow.find((node) => node.id === "b5a9c1e7d3f20468").format;
  assert.match(card, /'fbSkip_firmware-below-2\.0\.0': 'Backup erst ab Firmware 2\.x'/);
  assert.match(card, /'fbSkip_firmware-below-2\.0\.0': 'backup requires firmware 2\.x'/);
  assert.match(card, /Firmware 2\.x oder neuer möglich/);
  assert.match(card, /firmware 2\.x or newer/);
  assert.equal((card.match(/fbNothingToDo:/g) || []).length, 2, "DE and EN text");
  assert.match(card, /v-if="fleetPlanFresh && !\(fleetPlan\.wouldBackUp > 0\)"/);
  assert.match(card, /d\.status === 'unsupported' && d\.reason && d\.reason !== 'methods-not-advertised'/);
});
