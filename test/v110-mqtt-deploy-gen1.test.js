"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { Inventory } = require("../lib/inventory");
const { MqttManagement, supportedGeneration, resolveFleet } = require("../lib/mqtt-management");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "nodes/shelly-admin-config.html"), "utf8");
const script = html.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/)[1];
const locale = (lang) => JSON.parse(fs.readFileSync(path.join(root, `nodes/locales/${lang}/shelly-admin-config.json`), "utf8"))["shelly-admin-config"];
const chest = { id: "fixture-gen4-aabbccddeeff", generation: 4, ip: "192.0.2.14", displayName: "Tiefkühltruhe" };
const gen1 = { id: "shelly1-123", generation: 1, ip: "192.0.2.12" };
const gen1Supported = { id: "aabbccddee11", generation: 1, modelCode: "SHSW-1", ip: "192.0.2.22" };
const unknown = { id: "shelly-unknown", ip: "192.0.2.13" };
const current = { enable: true, server: "192.0.2.11:1883", topic_prefix: "shellies/shelly-kg-TK", client_id: "shelly-kg-TK", enable_control: true, enable_rpc: true, rpc_ntf: false, status_ntf: true };

function editor(lang) {
  const dict = locale(lang);
  const nodes = new Map();
  class Element {
    constructor() { this.value = ""; this.props = {}; this.children = []; this.textValue = ""; this.length = 1; }
    val(value) { if (!arguments.length) return this.value; this.value = value; return this; }
    prop(key, value) { if (arguments.length === 1) return this.props[key]; this.props[key] = value; return this; }
    text(value) { if (!arguments.length) return this.textValue; this.textValue = value; return this; }
    attr(key, value) { if (arguments.length === 1) return this.props[`attr:${key}`]; this.props[`attr:${key}`] = value; return this; }
    removeAttr(key) { delete this.props[`attr:${key}`]; return this; }
    toggle(value) { this.props.visible = value; return this; }
    empty() { this.children.length = 0; return this; }
    append(child) { this.children.push(child); return this; }
    appendTo(target) { target.children.push(this); return this; }
    off() { return this; }
    on(_name, fn) { this.handler = fn; return this; }
  }
  function $(key) { if (typeof key !== "string") return key; if (!nodes.has(key)) nodes.set(key, new Element()); return nodes.get(key); }
  const RED = { nodes: { registerType() {}, eachConfig(fn) { fn({ type: "mqtt-broker", name: "CCUJack", broker: "broker.example", port: "1883", username: "test-only" }); } }, validators: { number: () => () => true }, _: (key) => {
    const names = key.split("."); return names.slice(1).reduce((s, name) => s && s[name], dict) || key;
  } };
  const window = {};
  vm.runInNewContext(script, { $, RED, window, console });
  return { ui: window.shellyAdminMqttEditor, $, nodes };
}
function fixture() {
  const inventory = new Inventory();
  for (const device of [gen1, chest, unknown]) inventory.upsert(device);
  const calls = [];
  const runtime = { inventory, mqttGlobal: "{}", mqttOverrides: "{}", client: {
    async rpc(ip, method) { calls.push([ip, method]); return { data: method === "MQTT.GetConfig" ? { ...current, password: "fixture" } : { connected: true } }; },
    async rpcPost() { throw Error("No write allowed in read test"); }
  }};
  return { inventory, runtime, calls, manager: new MqttManagement(runtime) };
}

test("Gen1 remains visible for supported access or unsupported-model notice; unknown generation is excluded in both locales", () => {
  for (const lang of ["de", "en-US"]) {
    const { ui, $ } = editor(lang);
    const mixed = Array.from(ui.inventoryEligibility({ _: (k, values) => k.endsWith("gen1UnsupportedModels") ? locale(lang).mqtt.gen1UnsupportedModels.replace("{count}", values.count) : k.endsWith("unknownGenerationExcluded") ? locale(lang).mqtt.unknownGenerationExcluded.replace("{count}", values.count) : k }, [gen1, chest, unknown]));
    assert.deepEqual(mixed.map((d) => d.id), [gen1.id, chest.id]);
    assert.equal($("#node-config-mqtt-gen1-note").props.visible, true);
    assert.match($("#node-config-mqtt-gen1-note").text(), /1/);
    assert.match($("#node-config-mqtt-gen1-note").text(), lang === "de" ? /Gen1-Gerät/ : /Gen1 device/);
    assert.equal($("#node-config-mqtt-unknown-note").props.visible, true);
    const clean = Array.from(ui.inventoryEligibility({ _: () => "" }, [chest]));
    assert.equal(clean.length, 1);
    assert.equal($("#node-config-mqtt-gen1-note").props.visible, false);
    assert.equal($("#node-config-mqtt-gen1-note").text(), "");
    assert.equal($("#node-config-mqtt-unknown-note").props.visible, false);
    assert.equal($("#node-config-mqtt-unknown-note").text(), "");
    assert.equal(locale(lang).tab.mqtt, lang === "de" ? "MQTT-Einstellungen" : "MQTT Settings");
  }
  assert.match(html, /data-i18n="shelly-admin-config.tab.mqtt"/);
  assert.doesNotMatch(html, /MQTT 1\.0\.10/);
});

test("generation eligibility is explicit and fails closed for missing, malformed and Gen1", () => {
  assert.equal(supportedGeneration(gen1), false);
  assert.equal(supportedGeneration(unknown), false);
  assert.equal(supportedGeneration({ generation: "Gen2" }), false);
  assert.equal(supportedGeneration({ generation: "" }), false);
  assert.equal(supportedGeneration({ generation: 5 }), false);
  for (const gen of [2, 3, 4, "2", "3", "4"]) assert.equal(supportedGeneration({ generation: gen }), true);
  assert.equal(supportedGeneration({ generation: 1 }), false);
});

test("backend rejects unknown generation before RPC; unsupported Gen1 model yields read-only evidence; rechecks generation on Apply", async () => {
  const { manager, inventory, calls } = fixture();
  for (const id of [unknown.id]) {
    await assert.rejects(manager.preview([id], { readOnly: true }), { code: "ERR_MQTT_UNSUPPORTED_GENERATION" });
    await assert.rejects(manager.preview([chest.id, id]), { code: "ERR_MQTT_UNSUPPORTED_GENERATION" });
  }
  const unsupported = await manager.preview([gen1.id], { readOnly: true });
  assert.equal(unsupported.rows[0].state, "unsupported");
  assert.equal(unsupported.canApply, false);
  assert.equal(calls.length, 0);
  manager.runtime.mqttGlobal = JSON.stringify({ host: "broker.example", port: 1883 });
  const plan = await manager.preview([chest.id]);
  assert.equal(plan.canApply, false); // destination still requires broker approval
  assert.equal(plan.rows[0].cautions.includes("broker-alias-unverified"), true);
  // Resolve the actual broker explicitly in the fixture to verify the separate generation guard.
  manager.runtime.mqttGlobal = JSON.stringify({ host: "192.0.2.11", port: 1883 });
  const verifiedPlan = await manager.preview([chest.id]);
  assert.equal(verifiedPlan.canApply, true);
  await assert.rejects(manager.apply({ ids: [gen1.id], fingerprint: verifiedPlan.fingerprint, confirm: true, confirmBrokerChange: true }), { code: "ERR_MQTT_STALE" });
  assert.equal(calls.filter(([, name]) => name === "MQTT.SetConfig").length, 0);
  inventory.upsert({ ...chest, generation: 1 });
  const { OperationCoordinator } = require("../lib/operation-coordinator");
  manager.runtime.operationCoordinator = new OperationCoordinator();
  const switched = await manager.apply({ ids: [chest.id], fingerprint: verifiedPlan.fingerprint, confirm: true, confirmBrokerChange: true });
  assert.equal(switched.rows[0].code, "ERR_MQTT_TARGET_CHANGED");
});

test("live broker template / editor save / deploy / runtime / override chain retains valid MQTT target", async () => {
  const { ui, $ } = editor("en-US");
  const node = { mqttGlobal: "{}", mqttOverrides: "{}", _mqttOverrides: { [chest.id]: {} } };
  ui.loadGlobal(node);
  ui.brokers(node);
  const options = $("#node-config-mqtt-broker");
  assert.ok(options.children.some((option) => option.value === JSON.stringify(["broker.example", "1883"])));
  options.val(JSON.stringify(["broker.example", "1883"]));
  options.handler.call(options);
  assert.equal($("#node-config-mqtt-host").val(), "broker.example");
  assert.equal($("#node-config-mqtt-port").val(), "1883");
  // Ordinary Node-RED property serialization gets the explicit oneditsave JSON.
  ui.saveGlobal(node);
  const serialized = JSON.parse(node.mqttGlobal);
  assert.equal(serialized.host, "broker.example");
  assert.equal(serialized.port, 1883);
  assert.equal(serialized.source, "node-red");
  assert.equal(serialized.values.enable, true);
  assert.equal($("#node-config-input-mqttGlobal").val(), node.mqttGlobal);
  const { runtime, manager } = fixture();
  runtime.mqttGlobal = node.mqttGlobal; runtime.mqttOverrides = node.mqttOverrides;
  const result = await manager.preview([chest.id], { readOnly: true });
  assert.equal(result.desiredError, null);
  assert.equal(result.deployed.globalBrokerConfigured, true);
  assert.equal(result.rows[0].desired.server, "broker.example:1883");
  assert.equal(result.rows[0].origins.server, "node-red/global");
  assert.deepEqual(result.rows[0].actual, current);
  assert.equal(result.rows[0].connected, true);
  assert.equal(result.canApply, false);
  runtime.mqttOverrides = JSON.stringify({ [chest.id]: { server: "override.local:1884" } });
  const overridden = await manager.preview([chest.id], { readOnly: true });
  assert.equal(overridden.rows[0].desired.server, "override.local:1884");
  assert.equal(overridden.rows[0].origins.server, "device");
});

test("undeployed broker draft never invalidates actual read; the deployed target remains distinct", async () => {
  const { runtime, manager, calls } = fixture();
  const first = await manager.preview([chest.id], { readOnly: true });
  assert.equal(first.desiredError, "ERR_MQTT_SERVER");
  assert.equal(first.desiredIssue.reason, "missing-server");
  assert.equal(first.deployed.globalBrokerConfigured, false);
  assert.deepEqual(first.rows[0].actual, current);
  assert.equal(first.rows[0].state, "actual-only");
  assert.equal(first.canApply, false);
  assert.deepEqual(calls.map(([, method]) => method), ["MQTT.GetConfig", "MQTT.GetStatus", "Sys.GetConfig", "Shelly.GetDeviceInfo"]);
  // Inventory-provided metadata is not a source of broker configuration.
  assert.equal(resolveFleet([chest], { host: "broker.example", port: 1883 }, {})[0].desired.server, "broker.example:1883");
});

test("confirmed Gen1 uses authenticated HTTP /settings reads only; Gen2 only RPC; unsupported model stays visible", async () => {
  const inventory = new Inventory();
  for (const device of [gen1Supported, chest, { ...gen1, modelCode: "SHMOS-01" }]) inventory.upsert(device);
  const calls = [];
  const client = {
    async get(ip, url) {
      calls.push([ip, url]);
      if (url === "/shelly") return { data: { gen: 1, type: "SHSW-1", mac: "AABBCCDDEE11" } };
      if (url === "/settings") return { data: { mqtt: { enable: true, server: "old-broker:1883", id: "aabbccddee11", user: "secret", pass: "private" } } };
      if (url === "/status") return { data: { mqtt: { connected: true } } };
      throw Error("unexpected Gen1 path " + url);
    },
    async rpc(ip, method) { calls.push([ip, method]); return { data: method === "MQTT.GetStatus" ? { connected: true } : current }; },
    async rpcPost() { throw Error("read must not write"); }
  };
  const manager = new MqttManagement({ inventory, mqttGlobal: JSON.stringify({ host: "broker.example", port: 1883 }), mqttOverrides: "{}", client });
  const result = await manager.preview([gen1Supported.id, chest.id, gen1.id], { readOnly: true });
  assert.equal(result.canApply, false);
  assert.equal(result.rows[0].actual.server, "old-broker:1883");
  assert.equal(result.rows[0].actual.user, undefined);
  assert.deepEqual(Object.keys(result.rows[0].desired).sort(), ["client_id", "enable", "server"]);
  assert.equal(result.rows[0].connected, true);
  assert.equal(result.rows[1].actual.server, current.server);
  assert.equal(result.rows[2].reason, "ERR_MQTT_GEN1_MODEL_UNSUPPORTED");
  assert.ok(calls.filter(([ip]) => ip === gen1Supported.ip).every(([, method]) => ["/shelly", "/settings", "/status"].includes(method)));
  assert.ok(calls.filter(([ip]) => ip === chest.ip).every(([, method]) => ["MQTT.GetConfig", "MQTT.GetStatus", "Sys.GetConfig", "Shelly.GetDeviceInfo"].includes(method)));
  assert.equal(calls.some(([ip]) => ip === gen1.ip), false);
  assert.doesNotMatch(JSON.stringify(result), /secret|private/);
});

test("Gen1 mutation is only approved after fresh matching identity and configuration, never writes Gen2 fields", async () => {
  const { OperationCoordinator } = require("../lib/operation-coordinator");
  const inventory = new Inventory(); inventory.upsert(gen1Supported);
  const calls = [];
  const mqtt = { enable: false, server: "old-broker:1883", id: gen1Supported.id };
  const client = {
    async get(_ip, url) {
      calls.push(url);
      if (url === "/shelly") return { data: { gen: 1, type: "SHSW-1", mac: "AABBCCDDEE11" } };
      if (url === "/settings") return { data: { mqtt: { ...mqtt, pass: "test-only" } } };
      if (url === "/status") return { data: { mqtt: { connected: true } } };
      if (url.startsWith("/settings?")) {
        const query = new URLSearchParams(url.split("?")[1]);
        assert.deepEqual(Array.from(query.keys()).sort(), ["mqtt_enable", "mqtt_server"].sort());
        mqtt.enable = query.get("mqtt_enable") === "true";
        mqtt.server = query.get("mqtt_server");
        return { data: { mqtt: { ...mqtt } } };
      }
      throw Error("unexpected url " + url);
    },
    async rpc() { throw Error("Gen2 RPC forbidden on Gen1"); },
    async rpcPost() { throw Error("Gen2 SetConfig forbidden on Gen1"); }
  };
  const manager = new MqttManagement({ inventory, mqttGlobal: JSON.stringify({ host: "broker.example", port: 1883 }), mqttOverrides: "{}", mqttTrustedBrokers: JSON.stringify(["broker.example:1883"]), client, operationCoordinator: new OperationCoordinator() });
  const ids = [gen1Supported.id];
  const read = await manager.preview(ids, { readOnly: true });
  assert.equal(read.canApply, false);
  await assert.rejects(manager.apply({ ids, fingerprint: read.fingerprint, confirm: true, confirmBrokerChange: true }), { code: "ERR_MQTT_STALE" });
  const preview = await manager.preview(ids);
  assert.equal(preview.canApply, true);
  assert.deepEqual(Object.keys(preview.rows[0].changes).sort(), ["enable", "server"]);
  const applied = await manager.apply({ ids, fingerprint: preview.fingerprint, confirm: true, confirmBrokerChange: true });
  assert.equal(applied.rows[0].state, "verified");
  assert.equal(mqtt.server, "broker.example:1883");
  assert.equal(mqtt.enable, true);
  assert.equal(calls.some((url) => url.startsWith("/rpc/")), false);
  assert.equal(calls.filter((url) => url.startsWith("/settings?")).length, 1);
});

test("Gen1 mismatched device identity blocks reads and writes, and unsupported fields cannot be encoded", async () => {
  const { gen1Query } = require("../lib/mqtt-management");
  assert.throws(() => gen1Query({ enable_rpc: true }), { code: "ERR_MQTT_GEN1_FIELD" });
  assert.throws(() => gen1Query({ password: "fixture" }), { code: "ERR_MQTT_GEN1_FIELD" });
  const inventory = new Inventory(); inventory.upsert(gen1Supported);
  const client = { async get() { return { data: { gen: 1, type: "SHSW-1", mac: "DEADBEEF1234" } }; }, async rpc() { throw Error("Gen1 must never invoke RPC"); } };
  const manager = new MqttManagement({ inventory, mqttGlobal: "{}", mqttOverrides: "{}", client });
  const result = await manager.preview([gen1Supported.id]);
  assert.equal(result.rows[0].state, "read-error");
  assert.equal(result.rows[0].error, "ERR_MQTT_TARGET_CHANGED");
  assert.equal(result.canApply, false);
});
