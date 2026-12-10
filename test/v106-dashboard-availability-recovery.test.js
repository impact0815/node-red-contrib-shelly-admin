"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const dashboards = ["06-fleet-dashboard-flowfuse.json", "08-dashboard-safe-change-tls.json"];

function executeModel(file, initialModel, payload, source = "health") {
  const flowJson = JSON.parse(fs.readFileSync(path.join(root, "examples", file), "utf8"));
  const modelNode = flowJson.find((node) => node.type === "function" && node.name === "Shelly-Modell aktualisieren");
  assert.ok(modelNode, `${file}: missing model function`);
  const stores = new Map([["file:shellyDash", structuredClone(initialModel)]]);
  const flow = {
    get(key, store) { return stores.get(`${store || "memory"}:${key}`); },
    set(key, value, store) { stores.set(`${store || "memory"}:${key}`, value); }
  };
  const node = { status() {} };
  const run = new Function("msg", "flow", "node", modelNode.func);
  run({ source, payload }, flow, node);
  return stores.get("file:shellyDash");
}

function device(id, reachable = true) {
  const suffix = String(Number(id.replace(/\D/g, "")) || 1).padStart(2, "0");
  return {
    id,
    name: `Device ${id}`,
    ip: `192.0.2.${suffix}`,
    model: "Synthetic",
    generation: 2,
    reachable,
    online: reachable,
    directReachable: reachable,
    confirmedOffline: !reachable
  };
}

function availabilityAlert(id) {
  return {
    key: `${id}:availability`,
    deviceId: id,
    deviceName: `Device ${id}`,
    ip: device(id).ip,
    kind: "availability",
    severity: "warning",
    lifecycle: "present",
    text: "offline",
    textEn: "offline",
    at: "2026-12-10T07:00:00.000Z"
  };
}

function storedModel(count = 28) {
  const devices = {};
  const alerts = {};
  for (let index = 1; index <= count; index += 1) {
    const id = `device-${index}`;
    devices[id] = device(id, false);
    alerts[`${id}:availability`] = availabilityAlert(id);
  }
  alerts["device-1:temperature"] = {
    key: "device-1:temperature",
    deviceId: "device-1",
    kind: "temperature",
    severity: "warning",
    lifecycle: "present",
    text: "warm",
    textEn: "warm",
    at: "2026-12-10T07:00:00.000Z"
  };
  return {
    devices,
    alerts,
    alertLog: [],
    runs: {},
    errors: [],
    safeChange: { devices: {}, backups: [], history: [], latest: null, active: null }
  };
}

function completedMonitor(devices, overrides = {}) {
  const reachable = devices.filter((entry) => entry.directReachable === true).length;
  const summary = {
    devices: devices.length,
    reachable,
    unreachable: devices.length - reachable,
    processed: 0,
    total: 0,
    unprocessed: 0,
    cancelled: false,
    errors: 0,
    ...overrides.summary
  };
  const result = {
    schema: "shelly-admin.monitor-result/2",
    state: "completed",
    lifecycle: { state: "completed" },
    summary,
    devices,
    observations: [],
    errors: [],
    ...overrides
  };
  result.summary = summary;
  return result;
}

for (const file of dashboards) {
  test(`${file} accepts a complete 0/0 poll snapshot, preserves 28 devices and keeps the absent reserve device offline`, () => {
    const initial = storedModel(28);
    const monitored = Array.from({ length: 27 }, (_, index) => device(`device-${index + 1}`, true));
    const updated = executeModel(file, initial, completedMonitor(monitored));

    assert.equal(Object.keys(updated.devices).length, 28);
    assert.deepEqual(Object.keys(updated.alerts).sort(), ["device-1:temperature", "device-28:availability"]);
    assert.equal(updated.devices["device-28"].online, false);
    const reconciled = updated.alertLog.filter((entry) => entry.reconciledBy === "successful-monitor-snapshot");
    assert.equal(reconciled.length, 27);
    assert.ok(reconciled.every((entry) => entry.kind === "availability" && entry.lifecycle === "cleared"));
  });

  test(`${file} stores opened, updated and present lifecycles and removes cleared and suppressed lifecycles`, () => {
    const initial = storedModel(2);
    initial.alerts["clear:availability"] = availabilityAlert("clear");
    initial.alerts["suppress:availability"] = availabilityAlert("suppress");
    const observations = [
      { id: "open:availability", device: { id: "open" }, kind: "availability", severity: "warning", lifecycle: "opened" },
      { id: "update:availability", device: { id: "update" }, kind: "availability", severity: "warning", lifecycle: "updated" },
      { id: "present:availability", device: { id: "present" }, kind: "availability", severity: "warning", lifecycle: "present" },
      { id: "clear:availability", device: { id: "clear" }, kind: "availability", severity: "cleared", lifecycle: "cleared" },
      { id: "suppress:availability", device: { id: "suppress" }, kind: "availability", severity: "warning", lifecycle: "suppressed" }
    ];
    const updated = executeModel(file, initial, observations, "alerts");

    assert.equal(updated.alerts["open:availability"].lifecycle, "opened");
    assert.equal(updated.alerts["update:availability"].lifecycle, "updated");
    assert.equal(updated.alerts["present:availability"].lifecycle, "present");
    assert.equal(updated.alerts["clear:availability"], undefined);
    assert.equal(updated.alerts["suppress:availability"], undefined);
    assert.equal(updated.alertLog.filter((entry) => ["cleared", "suppressed"].includes(entry.lifecycle)).length, 2);
  });

  test(`${file} refuses cancellation, runtime errors, issue states and structurally incomplete snapshots`, () => {
    const initial = storedModel(1);
    const online = [device("device-1", true)];
    const invalid = [
      completedMonitor(online, { state: "cancelled", lifecycle: { state: "cancelled" }, summary: { cancelled: true } }),
      completedMonitor(online, { errors: [{ code: "ERR_TEST" }] }),
      completedMonitor(online, { state: "completed-with-issues", lifecycle: { state: "completed-with-issues" } }),
      completedMonitor(online, { summary: { devices: 2, reachable: 1, unreachable: 0 } }),
      completedMonitor(online, { summary: { processed: 1, total: 2 } }),
      completedMonitor(online, { summary: { errors: 1 } })
    ];

    for (const payload of invalid) {
      const updated = executeModel(file, initial, payload);
      assert.equal(updated.alerts["device-1:availability"].deviceId, "device-1");
      assert.equal(updated.alertLog.length, 0);
    }
  });

  test(`${file} never clears a device that the complete snapshot explicitly reports offline`, () => {
    const initial = storedModel(1);
    const updated = executeModel(file, initial, completedMonitor([device("device-1", false)]));
    assert.equal(updated.alerts["device-1:availability"].deviceId, "device-1");
    assert.equal(updated.alertLog.length, 0);
  });

  test(`${file} also accepts positive work counters when all devices were processed`, () => {
    const initial = storedModel(2);
    const monitored = [device("device-1", true), device("device-2", true)];
    const updated = executeModel(file, initial, completedMonitor(monitored, { summary: { processed: 2, total: 2 } }));
    assert.equal(updated.alerts["device-1:availability"], undefined);
    assert.equal(updated.alerts["device-2:availability"], undefined);
    assert.equal(updated.alerts["device-1:temperature"].kind, "temperature");
  });
}

test("publish workflow is included with Trusted Publishing, provenance and mandatory validation", () => {
  const workflow = fs.readFileSync(path.join(root, ".github", "workflows", "publish.yml"), "utf8");
  assert.match(workflow, /id-token:\s*write/);
  assert.match(workflow, /environment:\s*npm/);
  assert.match(workflow, /node-version:\s*24/);
  assert.match(workflow, /run:\s*npm run check/);
  assert.match(workflow, /run:\s*npm publish --dry-run/);
  assert.match(workflow, /npm publish --access public --provenance/);
  assert.doesNotMatch(workflow, /NPM_TOKEN|NODE_AUTH_TOKEN/);
});
