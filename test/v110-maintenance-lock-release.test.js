"use strict";

/**
 * Regression (1.1.0): a TLS plan or backup that is rejected by the operation
 * coordinator (ERR_BUSY because another operation such as a monitor run is
 * active) must not leave a phantom `activeMaintenanceRun`. Previously the run
 * was published before the coordinator was acquired, so every later
 * maintenance action failed with "A maintenance run is already active" until
 * Node-RED was restarted. Also covers the bounded read-only TLS plan.
 */
const assert = require("node:assert/strict");
const test = require("node:test");
const { Inventory } = require("../lib/inventory");
const { OperationCoordinator } = require("../lib/operation-coordinator");
const { ShellyAdminRuntime } = require("../lib/runtime");

function runtime() {
  const instance = Object.create(ShellyAdminRuntime.prototype);
  instance.ready = Promise.resolve();
  instance.inventory = new Inventory();
  instance.inventory.upsert({ id: "lock-a", ip: "192.0.2.41", model: "Synthetic", generation: 3, reachable: true });
  instance.inventory.upsert({ id: "lock-b", ip: "192.0.2.42", model: "Synthetic", generation: 3, reachable: true });
  instance.policies = [];
  instance.config = { maintenanceRunTimeoutMs: 600000, maintenanceDeviceTimeoutMs: 15000, tlsAutomation: { rebootTimeoutMs: 180000 } };
  instance.operationCoordinator = new OperationCoordinator();
  instance.activeMaintenanceRun = null;
  instance.save = async () => ({ saved: true });
  instance.reportMaintenanceProgress = () => {};
  return instance;
}

for (const action of ["tls-plan", "backup"]) {
  test(`${action}: coordinator ERR_BUSY leaves no phantom maintenance run`, async () => {
    const instance = runtime();
    const monitorToken = instance.operationCoordinator.begin("monitor", { runId: "monitor-1" });
    await assert.rejects(instance.maintain({ action, allowAll: true, dryRun: true }), (error) => {
      assert.equal(error.code, "ERR_BUSY");
      assert.equal(error.details.blockers[0].operation, "monitor");
      return true;
    });
    assert.equal(instance.activeMaintenanceRun, null, "no phantom run");
    assert.equal(instance.maintenanceAbortController || null, null);
    instance.operationCoordinator.end("monitor", monitorToken);
    // The next attempt is no longer blocked by "A maintenance run is already active".
    let secondError = null;
    try {
      await instance.maintain({ action, allowAll: true, dryRun: true });
    } catch (error) {
      secondError = error;
    }
    assert.notEqual(secondError && secondError.message, "A maintenance run is already active.");
    assert.equal(instance.activeMaintenanceRun, null, "run released after completion or failure");
    assert.equal(instance.operationCoordinator.status().length, 0, "coordinator released");
  });
}

test("read-only TLS plan for a device that never answers ends at the run deadline", async () => {
  const instance = runtime();
  instance.tlsCertificateService = { plan: () => new Promise(() => {}) };
  const started = Date.now();
  let outcome;
  try {
    outcome = await instance.maintain({ action: "tls-plan", allowAll: true, dryRun: true, runTimeoutMs: 1000 });
  } catch (error) {
    outcome = error;
  }
  assert.ok(Date.now() - started < 5000, "bounded by the run timeout");
  assert.ok(outcome, "the run ends with a result or an abort error instead of hanging");
  assert.equal(instance.activeMaintenanceRun, null, "maintenance lock released");
  assert.equal(instance.operationCoordinator.status().length, 0, "coordinator released");
});

test("dashboard 08 shows a refused maintenance request (ERR_BUSY) in plain language", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const nodes = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "examples", "08-dashboard-safe-change-tls.json"), "utf8"));
  const update = nodes.find((node) => node.type === "function" && node.name === "Shelly-Modell aktualisieren");
  const build = nodes.find((node) => node.type === "function" && node.name === "Dashboard-Modell erzeugen");
  const stores = new Map();
  const flow = { get: (key, store) => stores.get(`${store || "memory"}:${key}`), set: (key, value, store) => stores.set(`${store || "memory"}:${key}`, value) };
  const node = { status() {}, warn() {}, error() {} };
  const activeRun = { runId: "maintenance-x", operation: "maintenance", action: "tls-plan", state: "running", phase: "planning", startedAt: "2026-12-22T14:37:26.264Z", processed: 0, total: 27 };
  const payload = { schema: "shelly-admin.errors/1", timestamp: "2026-12-22T14:39:29.265Z", activeRun, errors: [{ code: "ERR_BUSY", message: "A maintenance run is already active.", retryable: true, details: { activeRun }, operation: "backup" }] };
  new Function("msg", "flow", "node", update.func)({ source: "errors", action: "backup", payload }, flow, node);
  const out = new Function("msg", "flow", "node", build.func)({}, flow, node).payload;
  const [error] = out.errors;
  assert.equal(error.code, "ERR_BUSY");
  assert.match(error.text, /^Backup nicht gestartet: TLS-Prüfung läuft bereits seit \d\d:\d\d \(0\/27\)/);
  assert.match(error.textEn, /^Backup not started: TLS check is already running since \d\d:\d\d \(0\/27\)/);
  assert.ok(out.maintenanceBlocked, "blocked notice exported for the backup center");
  assert.equal(out.maintenanceBlocked.running, "tls-plan");
  const center = nodes.find((item) => item.name === "Backup & Konfigurationszentrale").format;
  assert.ok(center.includes("blockedNotice ()"));
  assert.ok(center.includes(":disabled=\"maintenanceBusy"), "maintenance buttons are disabled while a run is active");
});
