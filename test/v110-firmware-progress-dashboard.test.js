"use strict";

/**
 * Dashboard example 08 (1.1.0): firmware/reboot progress card.
 * Runs the real function-node code with real maintenance-progress shaped
 * messages and checks the template contract (DE/EN texts, locking, cancel).
 * Browser rendering is not exercised here.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const nodes = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "examples", "08-dashboard-safe-change-tls.json"), "utf8"));
const update = nodes.find((n) => n.type === "function" && n.name === "Shelly-Modell aktualisieren");
const build = nodes.find((n) => n.type === "function" && n.name === "Dashboard-Modell erzeugen");
const template = nodes.find((n) => n.id === "ccbc75521418607a").format;

function context() {
  const stores = new Map();
  return {
    get(key, store) { return stores.get(`${store || "memory"}:${key}`); },
    set(key, value, store) { stores.set(`${store || "memory"}:${key}`, value); }
  };
}
function run(fn, msg, flow) {
  return new Function("msg", "flow", "node", fn.func)(msg, flow, { status() {}, warn() {}, error() {} });
}
function progress(extra) {
  return {
    schema: "shelly-admin.maintenance-progress/1", runId: "run-1", action: "update", dryRun: false,
    phase: "updating", state: "running", processed: 3, total: 9, selectedTotal: 9, checked: 9, eligible: 9,
    skipped: 0, updated: 2, failed: 1, timeouts: 0, currentDevice: { id: "dev-4", name: "Device 4" },
    summary: { selected: 9, checked: 9, updated: 2, failed: 1, skipped: 0, timeouts: 0, completed: 2 },
    lifecycle: { state: "running", phase: "updating", processed: 3, total: 9, runId: "run-1", startedAt: "2026-12-22T09:00:00.000Z" },
    ...extra
  };
}

test("08: running firmware update exposes real counters and current device", () => {
  const flow = context();
  run(update, { source: "progress", payload: progress() }, flow);
  const r = run(build, {}, flow).payload.maintRun;
  assert.equal(r.action, "update");
  assert.equal(r.final, false);
  assert.equal(r.processed, 3);
  assert.equal(r.total, 9);
  assert.equal(r.updated, 2);
  assert.equal(r.failed, 1);
  assert.deepEqual(r.currentDevice, { id: "dev-4", name: "Device 4" });
  assert.equal(r.startedAt, "2026-12-22T09:00:00.000Z");
  assert.ok(!("percent" in r) && !("eta" in r), "no invented percentages or ETA in the model");
});

test("08: reboot run (the ERR_BUSY case) is shown as reboot in waiting phase", () => {
  const flow = context();
  run(update, { source: "progress", payload: progress({ runId: "r", action: "reboot", phase: "waiting", processed: 2, total: 3, summary: { completed: 2 } }) }, flow);
  const r = run(build, {}, flow).payload.maintRun;
  assert.equal(r.action, "reboot");
  assert.equal(r.phase, "waiting");
  assert.equal(r.completed, 2);
});

test("08: final result ends the run, clears the busy notice and keeps the summary", () => {
  const flow = context();
  run(update, { source: "errors", payload: { errors: [{ code: "ERR_BUSY", operation: "update", details: { activeRun: { action: "reboot", processed: 2, total: 3 } } }] } }, flow);
  assert.ok(run(build, {}, flow).payload.maintenanceBlocked, "busy notice present");
  run(update, { source: "progress", payload: progress() }, flow);
  run(update, { source: "maint", payload: { ...progress({ phase: "completedWithIssues", state: "completed-with-issues", processed: 9, currentDevice: null }), summary: { updated: 8, failed: 1, skipped: 0, checked: 9, timeouts: 0 } } }, flow);
  const out = run(build, {}, flow).payload;
  assert.equal(out.maintRun.final, true);
  assert.equal(out.maintRun.currentDevice, null);
  assert.equal(out.maintRun.updated, 8);
  assert.equal(out.maintenanceBlocked, null);
});

test("08: backup/TLS progress does not hijack the firmware card", () => {
  const flow = context();
  run(update, { source: "progress", payload: progress({ action: "backup", backupProgress: { phase: "backup-creating" } }) }, flow);
  assert.equal(run(build, {}, flow).payload.maintRun, null);
});

test("08: template renders progress card, locks controls, offers cancel, DE/EN complete", () => {
  for (const needle of ["mp-card", "role=\"progressbar\"", "aria-live=\"polite\"", "cancelMaintenance", "action: 'cancel'",
    ":disabled=\"updateBusy || !hasStableUpdate(d)\"", "busyReason", "model.maintenanceBlocked"]) {
    assert.ok(template.includes(needle), needle);
  }
  const keys = ["mpRunning", "mpDone", "mpDoneIssues", "mpCancelled", "mpAct_update", "mpAct_reboot", "mpAct_check", "mpDevices",
    "mpCurrent", "mpChecked", "mpUpdated", "mpCompleted", "mpFailed", "mpSkipped", "mpCancel", "mpLockHint", "mpBusyReason",
    "rebootRunning", "checkRunning", "lockedHint", "mpPh_waiting", "mpPh_updating"];
  for (const k of keys) {
    const hits = template.match(new RegExp(`\\b${k}: '`, "g")) || [];
    assert.equal(hits.length, 2, `${k} present in DE and EN`);
  }
});
