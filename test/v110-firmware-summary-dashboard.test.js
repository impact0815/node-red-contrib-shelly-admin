"use strict";

/**
 * Dashboard examples 06 and 08 (1.1.0): the fleet firmware summary replaces
 * one active alert per device. Device tiles no longer turn "warning" because
 * of a stable firmware offer, while example 08 keeps the per-device note in
 * the device details. Runs the real function-node code with a fake context.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const policy = require("../lib/firmware-notification-policy");

const root = path.join(__dirname, "..");

function nodesOf(file) {
  return JSON.parse(fs.readFileSync(path.join(root, "examples", file), "utf8"));
}

function context() {
  const stores = new Map();
  return {
    stores,
    get(key, store) { return stores.get(`${store || "memory"}:${key}`); },
    set(key, value, store) { stores.set(`${store || "memory"}:${key}`, value); }
  };
}

function run(fn, msg, flow) {
  const execute = new Function("msg", "flow", "node", fn.func);
  return execute(msg, flow, { status() {}, warn() {}, error() {} });
}

function monitorPayload(count) {
  const devices = [];
  const observations = [];
  for (let index = 0; index < count; index += 1) {
    const id = `fw-device-${index}`;
    devices.push({ id, name: `Device ${index}`, ip: `192.0.2.${20 + index}`, model: "Synthetic", generation: 3, reachable: true, online: true, directReachable: true, firmware: { current: "2.2.0", available: { stable: "2.2.2" } } });
    observations.push({
      id: `${id}:firmware-update:firmware`, kind: "firmware-update", category: "firmware", severity: "warning", lifecycle: "present",
      notify: false, aggregatedInto: policy.SUMMARY_ID, device: { id, name: `Device ${index}` }, displayName: `Device ${index}`,
      summaryText: `Device ${index} has firmware information or an eligible update.`, summaryTextDe: `Device ${index} hat Firmwareinformationen oder ein berechtigtes Update.`,
      observation: { current: "2.2.0", stable: "2.2.2", eligible: true, selectedChannel: "stable" }
    });
  }
  const evaluation = policy.evaluate(policy.mergeDeviceOffers({}, observations, new Set(devices.map((d) => d.id)), null), {}, "daily", Date.parse("2026-12-22T08:00:00Z"));
  observations.push(policy.summaryObservation(evaluation, Date.parse("2026-12-22T08:00:00Z")));
  return { schema: "shelly-admin.monitor-result/2", devices, observations };
}

for (const file of ["06-fleet-dashboard-flowfuse.json", "08-dashboard-safe-change-tls.json"]) {
  test(`${file}: ten firmware offers produce one fleet alert and green tiles`, () => {
    const nodes = nodesOf(file);
    const update = nodes.find((node) => node.type === "function" && node.name === "Shelly-Modell aktualisieren");
    const build = nodes.find((node) => node.type === "function" && node.name === "Dashboard-Modell erzeugen");
    assert.ok(update && build, `${file}: model functions present`);
    const flow = context();
    const payload = monitorPayload(10);
    run(update, { source: "health", payload }, flow);
    run(update, { source: "alerts", payload: { schema: "shelly-admin.alerts/2", observations: payload.observations } }, flow);
    const out = run(build, {}, flow).payload;
    assert.equal(out.alerts.length, 1, "exactly one active alert");
    const [alert] = out.alerts;
    assert.equal(alert.kind, "firmware-summary");
    assert.equal(alert.deviceId, "global");
    assert.equal(alert.deviceName, "Firmware-Updates");
    assert.equal(alert.deviceNameEn, "Firmware updates");
    assert.match(alert.text, /10 Gerät\(e\)/);
    assert.match(alert.textEn, /10 device\(s\)/);
    for (const device of out.devices) {
      assert.notEqual(device.status, "warning", `${device.id} is not a warning tile`);
      assert.equal(device.alerts.warning, 0);
    }
    if (file.startsWith("08")) {
      assert.equal(alert.fleetDevices, 10);
      assert.deepEqual(alert.fleetVersions, ["2.2.2"]);
      assert.equal(alert.frequency, "daily");
      assert.equal(out.deviceNotices.length, 10, "per-device notes stay available for device details");
      assert.equal(out.acknowledgedAlerts.length, 0);
    }
  });
}

test("08: an accepted summary disappears; seen keeps it in the acknowledged section", () => {
  const nodes = nodesOf("08-dashboard-safe-change-tls.json");
  const update = nodes.find((node) => node.name === "Shelly-Modell aktualisieren");
  const build = nodes.find((node) => node.name === "Dashboard-Modell erzeugen");
  for (const mode of ["accepted", "seen"]) {
    const flow = context();
    const payload = monitorPayload(3);
    run(update, { source: "health", payload }, flow);
    run(update, { source: "monitor", payload: { schema: "shelly-admin.finding-acknowledgements/1", acknowledgements: { [policy.SUMMARY_ID]: { mode, timestamp: "2026-12-22T08:05:00Z" } }, suppressed: [policy.SUMMARY_ID] } }, flow);
    const out = run(build, {}, flow).payload;
    assert.equal(out.alerts.length, 0, `${mode}: no active alert`);
    assert.equal(out.acknowledgedAlerts.length, mode === "seen" ? 1 : 0);
    assert.equal(out.deviceNotices.length, 3);
  }
});

test("08 template renders the fleet summary bilingually and opens the Firmware view", () => {
  const nodes = nodesOf("08-dashboard-safe-change-tls.json");
  const template = nodes.find((node) => node.type === "ui-template" && node.name === "Shelly Flotten-Dashboard").format;
  for (const needle of ["openAlert (a)", "alertTitle (a)", "fleetHint (a)", "detailNotices ()", "'kind_firmware-summary': 'Firmware-Sammelmeldung'", "'kind_firmware-summary': 'Firmware summary'", "freq_daily: 'einmal am Tag'", "freq_daily: 'once a day'", "deviceNotes:"]) {
    assert.ok(template.includes(needle), `template contains ${needle}`);
  }
});

test("notification routing examples do not append an uptime to fleet entries", () => {
  const routing = nodesOf("05-notify-routing.json").find((node) => node.id === "filter-notify-050");
  const execute = new Function("msg", routing.func);
  const result = execute({ payload: { observations: [{ notify: true, fleet: true, kind: "firmware-summary", summaryText: "Stable firmware updates are available for 3 device(s) (version 2.2.2)." }, { notify: false, kind: "firmware-update" }] } });
  assert.equal(result.payload.length, 1);
  assert.equal(result.payload[0].notificationText, "Stable firmware updates are available for 3 device(s) (version 2.2.2).");
  for (const [file, id] of [["03-complete-operations-en.json", "fn-notify-en"], ["04-kompletter-betrieb-de.json", "fn-notify-de"]]) {
    const fn = nodesOf(file).find((node) => node.id === id);
    const out = new Function("msg", fn.func)({ payload: { notify: true, fleet: true, summaryText: "Fleet text", summaryTextDe: "Flottentext" } });
    assert.doesNotMatch(out.notificationText, /Uptime/);
  }
});
