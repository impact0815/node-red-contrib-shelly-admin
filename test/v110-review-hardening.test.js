"use strict";

/**
 * Regression gates for the 1.1.0 review follow-up:
 * - MQTT broker-trust evaluation (enable transition, actual-only rows)
 * - MQTT editor: localized trust UI and visible reasons for a disabled write
 * - Monitor scheduling: run-start stamps, idle ticks, timer-chain safety
 * - Dashboard example 08: no raw i18n keys such as "a_update"
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { MqttManagement } = require("../lib/mqtt-management");
const { Inventory } = require("../lib/inventory");
const { OperationCoordinator } = require("../lib/operation-coordinator");
const { ACTIONS } = require("../lib/actions");
const { AnomalyDetector } = require("../lib/anomaly");
const { DeviceSettingsResolver } = require("../lib/device-settings");
const { DeviceHistory } = require("../lib/history");
const { ShellyAdminRuntime } = require("../lib/runtime");
const { TemperatureSafety } = require("../lib/safety");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const locale = (lang) => JSON.parse(read(`nodes/locales/${lang}/shelly-admin-config.json`))["shelly-admin-config"].mqtt;

function mqttRuntime(actual, trusted = "[]") {
  const inventory = new Inventory();
  inventory.upsert({ id: "shellyplus-test", ip: "192.0.2.9", generation: 2, name: "Test" });
  return {
    inventory,
    mqttGlobal: JSON.stringify({ host: "broker.example", port: 1883, preset: "standard", syntax: "name" }),
    mqttOverrides: "{}",
    mqttTrustedBrokers: trusted,
    operationCoordinator: new OperationCoordinator(),
    client: {
      async rpc(_ip, method) {
        if (method === "MQTT.GetStatus") return { data: { connected: false } };
        if (method === "Sys.GetConfig") return { data: { device: { name: "Test" } } };
        if (method === "MQTT.GetConfig") return { data: { ...actual } };
        return { data: {} };
      }
    }
  };
}

test("switching MQTT on towards an unchanged but untrusted broker requires approval", async () => {
  // Same server, only enable false -> true. Previously `changes.enable === true`
  // compared a { current, desired } object with true and never matched.
  const runtime = mqttRuntime({ enable: false, server: "broker.example:1883", client_id: "Test", topic_prefix: "shellies/test" });
  const blocked = await new MqttManagement(runtime).preview(["shellyplus-test"]);
  assert.ok(blocked.rows[0].changes.enable, "fixture must contain an enable change");
  assert.equal(Object.prototype.hasOwnProperty.call(blocked.rows[0].changes, "server"), false);
  assert.equal(blocked.canApply, false);
  assert.ok(blocked.blockedReasons.includes("broker-not-trusted"));
  runtime.mqttTrustedBrokers = JSON.stringify(["broker.example:1883"]);
  const allowed = await new MqttManagement(runtime).preview(["shellyplus-test"]);
  assert.equal(allowed.canApply, true);
  assert.deepEqual(allowed.blockedReasons, []);
});

test("read-only queries never report a misleading broker-trust problem", async () => {
  const runtime = mqttRuntime({ enable: true, server: "old.example:1883" });
  const result = await new MqttManagement(runtime).preview(["shellyplus-test"], { readOnly: true });
  assert.equal(result.canApply, false);
  assert.ok(result.blockedReasons.includes("read-only-request"));
});

test("revoking broker trust after preview blocks apply with a precise error code", async () => {
  const runtime = mqttRuntime({ enable: false, server: "old.example:1883" }, JSON.stringify(["broker.example:1883"]));
  const mgr = new MqttManagement(runtime);
  const preview = await mgr.preview(["shellyplus-test"]);
  assert.equal(preview.canApply, true);
  runtime.mqttTrustedBrokers = "[]";
  const result = await mgr.apply({ ids: ["shellyplus-test"], fingerprint: preview.fingerprint, confirm: true, confirmBrokerChange: true });
  assert.equal(result.rows[0].state, "error");
  assert.equal(result.rows[0].code, "ERR_MQTT_BROKER_NOT_TRUSTED");
});

test("MQTT editor text is localized and every disabled-write reason is translated", () => {
  const html = read("nodes/shelly-admin-config.html");
  const en = locale("en-US"); const de = locale("de");
  // No hard-coded bilingual "English / Deutsch" labels in the trust section.
  for (const mixed of ["Trusted Brokers / Freigegebene", "Remove / Entfernen", "No trusted brokers / Keine", "I approve this broker / Ich", "Approve current host:port / Aktuelles", "confirm trust / Broker"]) {
    assert.equal(html.includes(mixed), false, `mixed-language text left in editor: ${mixed}`);
  }
  // Every literal mqttText(node, "key") lookup must exist in both languages.
  const keys = new Set([...html.matchAll(/mqttText\(node, "([^"]+)"\s*[,)]/g)].map((m) => m[1]));
  for (const key of keys) {
    assert.ok(en[key] && de[key], `missing MQTT locale key: ${key}`);
  }
  // Every server blockedReasons code and every client-side reason has text.
  const source = read("lib/mqtt-management.js");
  const codes = new Set([...source.matchAll(/blockedReasons\.push\("([^"]+)"\)/g)].map((m) => m[1]));
  for (const code of [...codes, "not-prepared", "draft-mismatch", "unknown"]) {
    assert.ok(en[`blocked_${code}`] && de[`blocked_${code}`], `missing disabled-write reason: ${code}`);
  }
  assert.ok(html.includes('id="node-config-mqtt-apply-reason"'), "visible reason element missing");
  assert.ok(html.includes('button.prop("disabled", true).attr("title", message)'), "tooltip for disabled write missing");
  assert.equal(html.includes('$("#node-config-mqtt-apply").prop("disabled"'), false, "apply button must only be toggled via mqttApplyState");
});

function monitorRuntime() {
  const runtime = Object.create(ShellyAdminRuntime.prototype);
  runtime.ready = Promise.resolve(); runtime.inventory = new Inventory();
  runtime.inventory.upsert({ id: "dev", ip: "192.0.2.40", reachable: true, health: { reachable: true } });
  runtime.config = { monitorConcurrency: 1, firmwarePolicy: "stable", monitoringEnabled: true, pollIntervalSeconds: 60, offlineDetectionEnabled: true, offlineFailureThreshold: 1, recoveryMinOfflineMinutes: 0, notifyOffline: true, notifyRecovery: true, notifyFirmware: true, notifyTemperature: true, notifyReboot: true, anomaly: { minSamples: 12 }, temperature: {}, history: {} };
  runtime.deviceSettings = new DeviceSettingsResolver(runtime.config, {}, { dev: { deviceClass: "standard", overrides: {} } });
  runtime.probed = 0;
  runtime.client = { probe: async () => { runtime.probed += 1; await new Promise((resolve) => setTimeout(resolve, 20)); return runtime.inventory.get("dev"); }, turnOffOutputs: async () => ({}) };
  runtime.policies = []; runtime.history = new DeviceHistory(); runtime.anomalies = new AnomalyDetector(); runtime.temperatureSafety = new TemperatureSafety();
  runtime.saves = 0; runtime.save = async () => { runtime.saves += 1; return null; };
  runtime.monitorScheduleState = { schema: "shelly-admin.monitor-schedule-state/1", devices: {} };
  return runtime;
}

test("schedule stamp is the run start, so the next regular tick finds the device due", async () => {
  const runtime = monitorRuntime();
  const before = Date.now();
  await runtime.monitor({ scheduled: true });
  const stamp = Date.parse(runtime.monitorScheduleState.devices.dev);
  // Stamp must not include the 20 ms probe duration.
  assert.ok(stamp <= before + 15, `stamp ${stamp - before} ms after run start`);
  // Simulate a tick exactly one interval after that run start, minus timer jitter.
  runtime.monitorScheduleState.devices.dev = new Date(Date.now() - 60000 + 400).toISOString();
  const result = await runtime.monitor({ scheduled: true });
  assert.equal(result.summary.total, 1, "device must be due within the jitter tolerance");
});

test("idle scheduled tick keeps findings and skips persistence", async () => {
  const runtime = monitorRuntime();
  await runtime.monitor({ scheduled: true });
  const savesAfterFirst = runtime.saves;
  const findings = runtime.currentFindings;
  const idle = await runtime.monitor({ scheduled: true });
  assert.equal(idle.summary.total, 0);
  assert.equal(idle.persisted, false);
  assert.equal(runtime.saves, savesAfterFirst, "idle tick must not write state");
  assert.equal(runtime.currentFindings, findings, "idle tick must not replace findings");
  const manual = await runtime.monitor({});
  assert.equal(manual.persisted, true);
  assert.equal(runtime.saves, savesAfterFirst + 1);
});

test("monitor node scheduler: no overlapping chains, no rescheduling after close", async () => {
  const registerMonitor = require("../nodes/shelly-admin-monitor");
  let Constructor = null;
  const RED = {
    nodes: { createNode(node) { node.handlers = {}; node.on = (event, fn) => { node.handlers[event] = fn; }; node.status = () => {}; node.send = () => {}; node.error = () => {}; node.warn = () => {}; }, registerType(_type, ctor) { Constructor = ctor; }, getNode() { return admin; } },
    httpAdmin: { get() {}, post() {} }, auth: { needsPermission: () => (_req, _res, next) => next() }, _: (key) => key
  };
  let calls = 0;
  const admin = { runtime: {
    ready: Promise.resolve(),
    getMinimumPollIntervalSeconds: () => 10,
    monitor: async () => { calls += 1; throw Object.assign(new Error("stop"), { code: "ERR_TEST" }); },
    operationStatus: () => ({}), cancel: () => ({ accepted: true })
  } };
  registerMonitor(RED);
  const node = {};
  const realSetTimeout = global.setTimeout; const realClear = global.clearTimeout;
  const timers = new Map(); let next = 1;
  global.setTimeout = (fn, ms) => { const id = next++; timers.set(id, { fn, ms }); return id; };
  global.clearTimeout = (id) => { timers.delete(id); };
  try {
    Constructor.call(node, { admin: "cfg", intervalSeconds: 60 });
    assert.equal(timers.size, 2, "periodic + initial timer expected");
    // Disable/enable while a tick is pending: exactly one chain must remain.
    await node.handlers.input({ action: "disable" }, () => {}, () => {});
    assert.equal(timers.size, 0);
    await node.handlers.input({ action: "enable" }, () => {}, () => {});
    assert.equal(timers.size, 1);
    const [[id, periodic]] = [...timers];
    assert.equal(periodic.ms, 10000, "effective interval must be evaluated from the runtime");
    timers.delete(id);
    const pending = periodic.fn();
    // Close while the tick awaits the runtime; the chain must not re-arm.
    node.handlers.close(false, () => {});
    await pending;
    assert.equal(timers.size, 0, "closed node re-armed its scheduler");
  } finally {
    global.setTimeout = realSetTimeout; global.clearTimeout = realClear;
  }
  assert.ok(calls <= 1);
});

test("dashboard example 08 translates every maintenance action and run phase", () => {
  const flow = JSON.parse(read("examples/08-dashboard-safe-change-tls.json"));
  const template = flow.find((node) => (node.format || "").includes("actionLabel (action)"));
  assert.ok(template, "Backup & configuration template missing");
  const format = template.format;
  const actions = [...ACTIONS.maintenance, "backup-plan", "backup-create", "tls-plan-all", "tls-prepare-all", "tls-deploy-missing", "tls-redeploy-all",
    "auth-audit", "auth-verify", "auth-set", "auth-set-default", "auth-rotate", "auth-remove"];
  const dictionary = (lang) => {
    const start = format.indexOf(`${lang}: {`, format.indexOf("i18n"));
    return format.slice(start, format.indexOf("\n        }", start));
  };
  for (const lang of ["de", "en"]) {
    const text = dictionary(lang);
    for (const action of actions) {
      assert.ok(text.includes(`'a_${action}':`) || text.includes(`a_${action}:`), `${lang}: missing action label a_${action}`);
    }
    for (const phase of ["updating", "rebooting", "waiting", "completed", "completedWithIssues", "failed"]) {
      assert.ok(text.includes(`'ph_${phase}':`), `${lang}: missing phase label ph_${phase}`);
    }
  }
  assert.ok(format.includes("{{ runStatusText(run) }}"), "run status must not repeat terminal phase");
  assert.ok(format.includes("label (prefix, value)"), "missing readable fallback for unknown keys");
});
