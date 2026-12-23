"use strict";

/**
 * 1.1.0 central finding acknowledgement ("warnings can be marked as seen or
 * accepted"): runtime rules, Monitor message/editor API and dashboard 08.
 * All identifiers are synthetic.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { EventEmitter } = require("node:events");
const { ShellyAdminRuntime } = require("../lib/runtime");
const { buildFindings } = require("../lib/findings");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const plain = (value) => JSON.parse(JSON.stringify(value));

function observation(extra = {}) {
  return {
    id: "synthetic-device-1:restart:uptimeSec", kind: "restart-pattern", severity: "warning", lifecycle: "present",
    device: { id: "synthetic-device-1", name: "Synthetic Plug", ip: "192.0.2.10" },
    openedAt: "2026-12-19T10:00:00.000Z", presentAt: "2026-12-19T10:05:00.000Z", ...extra
  };
}

function runtimeWith(observations) {
  const runtime = Object.create(ShellyAdminRuntime.prototype);
  runtime.currentFindings = buildFindings(observations);
  runtime.findingAcknowledgements = {};
  runtime.saves = 0;
  runtime.scheduleSave = () => { runtime.saves += 1; };
  return runtime;
}

test("seen acknowledgement hides the current episode and returns on recurrence or escalation", () => {
  const runtime = runtimeWith([observation()]);
  const state = runtime.setFindingAcknowledgement("synthetic-device-1:restart:uptimeSec", "seen");
  assert.deepEqual(state.suppressed, ["synthetic-device-1:restart:uptimeSec"]);
  assert.equal(runtime.saves, 1, "acknowledgement is persisted");
  let current = runtime.getCurrentFindings();
  assert.equal(current.activeFindings.length, 0);
  assert.equal(current.acknowledgedFindings.length, 1);

  // Every poll changes presentAt: still the same episode, still hidden.
  runtime.currentFindings = buildFindings([observation({ presentAt: "2026-12-19T10:30:00.000Z" })]);
  assert.equal(runtime.getCurrentFindings().activeFindings.length, 0);

  // Escalation to critical is always shown again.
  runtime.currentFindings = buildFindings([observation({ severity: "critical" })]);
  assert.equal(runtime.getCurrentFindings().activeFindings.length, 1);

  // A new episode (new openedAt) is shown again.
  runtime.currentFindings = buildFindings([observation({ openedAt: "2026-12-20T08:00:00.000Z" })]);
  assert.equal(runtime.getCurrentFindings().activeFindings.length, 1);

  // When the finding disappears the seen acknowledgement is dropped.
  runtime.currentFindings = buildFindings([]);
  assert.equal(runtime.pruneFindingAcknowledgements(), 1);
  assert.deepEqual(runtime.findingAcknowledgements, {});
});

test("accepted acknowledgement hides only the current occurrence; new episode, escalation and clear restore it", () => {
  const runtime = runtimeWith([observation()]);
  runtime.setFindingAcknowledgement("synthetic-device-1:restart:uptimeSec", "accepted");
  assert.equal(runtime.getCurrentFindings().activeFindings.length, 0, "current occurrence is removed");

  // Polling the same episode keeps it hidden.
  runtime.currentFindings = buildFindings([observation({ presentAt: "2026-12-19T11:00:00.000Z" })]);
  assert.equal(runtime.getCurrentFindings().activeFindings.length, 0);

  // A new occurrence (new openedAt) is a normal warning again.
  runtime.currentFindings = buildFindings([observation({ openedAt: "2026-12-21T08:00:00.000Z" })]);
  assert.equal(runtime.getCurrentFindings().activeFindings.length, 1, "new event is shown again");

  // Escalation is always shown.
  runtime.currentFindings = buildFindings([observation()]);
  runtime.setFindingAcknowledgement("synthetic-device-1:restart:uptimeSec", "accepted");
  runtime.currentFindings = buildFindings([observation({ severity: "critical" })]);
  assert.equal(runtime.getCurrentFindings().activeFindings.length, 1, "higher severity is shown again");

  // Clear restores the same occurrence immediately.
  runtime.currentFindings = buildFindings([observation()]);
  runtime.setFindingAcknowledgement("synthetic-device-1:restart:uptimeSec", "accepted");
  runtime.setFindingAcknowledgement("synthetic-device-1:restart:uptimeSec", "clear");
  assert.equal(runtime.getCurrentFindings().activeFindings.length, 1);

  // Once the finding is gone the acknowledgement is pruned, so a later event can never be hidden.
  runtime.setFindingAcknowledgement("synthetic-device-1:restart:uptimeSec", "accepted");
  runtime.currentFindings = buildFindings([]);
  assert.equal(runtime.pruneFindingAcknowledgements(), 1);
  runtime.currentFindings = buildFindings([observation()]);
  assert.equal(runtime.getCurrentFindings().activeFindings.length, 1, "same openedAt after pruning is active");

  assert.throws(() => runtime.setFindingAcknowledgement("x", "bogus"), { code: "ERR_FINDING_ACK" });
  assert.throws(() => runtime.setFindingAcknowledgement("unknown-id", "seen"), { code: "ERR_FINDING_NOT_FOUND" });
  assert.equal(runtime.setFindingAcknowledgement("unknown-id", "seen", { allowMissing: true }).acknowledgements["unknown-id"].active, true);
});

test("Monitor node: message action finding-ack/finding-acks and editor action use the runtime", async () => {
  const registered = [];
  const runtime = runtimeWith([observation()]);
  const RED = {
    nodes: {
      createNode(node) {
        const emitter = new EventEmitter();
        node.on = emitter.on.bind(emitter); node.emit = emitter.emit.bind(emitter);
        node.sent = []; node.status = () => {}; node.send = (messages) => node.sent.push(messages); node.warn = () => {}; node.error = () => {};
        node.context = () => ({ get: (_k, _s, cb) => (typeof _s === "function" ? _s : cb)(null, undefined), set: (_k, _v, _s, cb) => (typeof _s === "function" ? _s : cb) && (typeof _s === "function" ? _s : cb)(null) });
      },
      getNode: () => ({ runtime }),
      registerType(name, constructor) { registered.push({ name, constructor }); }
    }
  };
  require("../nodes/shelly-admin-monitor")(RED);
  const node = new registered[0].constructor({ admin: "cfg", periodic: false, scheduleHours: 0 });
  const input = (msg) => new Promise((resolve, reject) => node.emit("input", msg, null, (error) => (error ? reject(error) : resolve())));
  await input({ action: "finding-ack", findingId: "synthetic-device-1:restart:uptimeSec", mode: "seen" });
  const sent = node.sent.find((messages) => messages[0] && messages[0].topic === "shelly-admin/monitor/finding-acks");
  assert.ok(sent, "state is sent on output 1");
  assert.deepEqual(plain(sent[0].payload.suppressed), ["synthetic-device-1:restart:uptimeSec"]);
  await input({ action: "finding-acks" });
  assert.equal(runtime.getCurrentFindings().activeFindings.length, 0);
  const editor = await node.handleEditorAction({ action: "finding-ack", findingId: "synthetic-device-1:restart:uptimeSec", mode: "clear" });
  assert.deepEqual(plain(editor.acknowledgements.suppressed), []);
  if (typeof node.emit === "function") node.emit("close", () => {});
});

test("editor shows acknowledgement buttons with feedback in both findings views", () => {
  const html = read("nodes/shelly-admin-monitor.html");
  assert.ok(html.includes("function findingAckButton"));
  assert.ok(/\.fail\(function \(xhr\)[\s\S]{0,400}RED\.notify/.test(html), "failures are visible");
  assert.ok(html.includes("details.acknowledgedFindings"), "device details list acknowledged findings");
  assert.ok(html.includes("result.acknowledgedFindings"), "findings tab lists acknowledged findings");
});

test("dashboard 08 routes acknowledgements centrally and hides them from warnings", () => {
  const flow = JSON.parse(read("examples/08-dashboard-safe-change-tls.json"));
  const byName = (name) => flow.find((node) => node.name === name);
  const store = new Map();
  const run = (source, msg) => {
    const box = { msg, result: undefined, node: { status() {}, send() {}, warn() {}, error() {} },
      flow: { get: (key) => store.get(key), set: (key, value) => store.set(key, value) }, context: { get() {}, set() {} }, setTimeout() {} };
    vm.runInNewContext(`result = (function(){${source}\n})()`, box);
    return box.result;
  };
  const out = run(byName("Befehl prüfen & weiterleiten").func, { payload: { target: "monitor", action: "finding-ack", findingId: "synthetic-device-1:restart:uptimeSec", mode: "accepted", severity: "warning" } });
  assert.equal(out[1].action, "finding-ack");
  assert.equal(out[1].mode, "accepted");
  assert.equal(run(byName("Befehl prüfen & weiterleiten").func, { payload: { target: "monitor", action: "finding-ack", findingId: "", mode: "x" } })[1], null);

  const alert = { key: "synthetic-device-1:restart:uptimeSec", deviceId: "synthetic-device-1", kind: "restart-pattern", severity: "warning", lifecycle: "present", text: "Neustartmuster", at: "2026-12-19T10:00:00.000Z" };
  store.set("shellyDash", { devices: { "synthetic-device-1": { id: "synthetic-device-1", name: "Synthetic Plug" } }, alerts: { [alert.key]: alert }, alertLog: [], runs: {}, errors: [], safeChange: { devices: {}, backups: [], history: [] } });
  const applyAcks = (mode) => {
    const state = { schema: "shelly-admin.finding-acknowledgements/1", timestamp: "2026-12-19T11:00:00.000Z", suppressed: [alert.key], acknowledgements: { [alert.key]: { mode, timestamp: "2026-12-19T11:00:00.000Z", severity: "warning", active: true } } };
    assert.deepEqual(plain(run(byName("Shelly-Modell aktualisieren").func, { source: "health", topic: "shelly-admin/monitor/finding-acks", payload: state })), { trigger: true });
    return run(byName("Dashboard-Modell erzeugen").func, {}).payload;
  };

  // "Gesehen": no global warning, device green, note kept for the device details.
  let dashboard = applyAcks("seen");
  assert.equal(dashboard.alerts.length, 0, "seen alert is not an active warning");
  assert.equal(dashboard.devices[0].alerts.warning, 0, "device counter excludes it");
  assert.notEqual(dashboard.devices[0].status, "warning", "device is no longer shown as warning");
  assert.equal(dashboard.acknowledgedAlerts.length, 1, "seen alert stays available for the device details");
  assert.equal(dashboard.acknowledgedAlerts[0].ackMode, "seen");
  assert.equal(dashboard.acknowledgedAlerts[0].ackAt, "2026-12-19T11:00:00.000Z", "runtime timestamp is shown");

  // "Akzeptieren": the current occurrence disappears from all active views.
  dashboard = applyAcks("accepted");
  assert.equal(dashboard.alerts.length, 0);
  assert.equal(dashboard.devices[0].alerts.warning, 0);
  assert.equal(dashboard.acknowledgedAlerts.length, 0, "accepted alert is removed from the device details too");

  // Cleared acknowledgement (runtime reports a new occurrence as unsuppressed): normal warning again.
  assert.deepEqual(plain(run(byName("Shelly-Modell aktualisieren").func, { source: "health", topic: "shelly-admin/monitor/finding-acks", payload: { schema: "shelly-admin.finding-acknowledgements/1", suppressed: [], acknowledgements: {} } })), { trigger: true });
  dashboard = run(byName("Dashboard-Modell erzeugen").func, {}).payload;
  assert.equal(dashboard.alerts.length, 1, "new occurrence is a normal warning again");
  assert.equal(dashboard.devices[0].status, "warning");

  const template = byName("Shelly Flotten-Dashboard").format;
  assert.equal((template.match(/ackAlert\(a, 'seen'\)/g) || []).length, 2, "buttons in alert list and device detail");
  assert.ok(template.includes("ackAlert(a, 'clear')"));
  const inject = byName("Quittierungen laden (Start + alle 15 min)");
  assert.ok(inject && inject.once === true && inject.props.some((prop) => prop.v === "finding-acks"));
});

test("editor headline and counters only count active findings after acknowledgement", () => {
  const runtime = runtimeWith([observation()]);
  const before = runtime.getCurrentFindings();
  assert.equal(before.findingsSummary.total, 1);
  runtime.setFindingAcknowledgement("synthetic-device-1:restart:uptimeSec", "accepted");
  const after = runtime.getCurrentFindings();
  assert.equal(after.findingsSummary.total, 0, "acknowledged finding is not counted as active");
  assert.equal(after.allFindingsSummary.total, 1, "unfiltered counts remain available");
  assert.match(after.summaryTextDe, /1 quittiert$/);
  assert.match(after.summaryText, /1 acknowledged$/);
  assert.equal(after.findings.length, 1, "finding itself stays in the full list (history/safety)");
  // Unchanged output when nothing is acknowledged.
  runtime.setFindingAcknowledgement("synthetic-device-1:restart:uptimeSec", "clear");
  assert.equal(runtime.getCurrentFindings().allFindingsSummary, undefined);
});
