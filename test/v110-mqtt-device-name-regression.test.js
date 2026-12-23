"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const { Inventory } = require("../lib/inventory");
const { MqttManagement, nameFor, prefixFor, resolveFleet, sameNamedPrefix, possiblySameBroker } = require("../lib/mqtt-management");
const global = { host: "broker.example", port: 1883, base: "shellies", syntax: "name" };
const id = "98cdac1f5399";
const shelly = { id, name: "BKW", displayName: "EG-BKW", ip: "192.0.2.98", generation: 2 };
function runtime(device = shelly, actual = {}, liveName = "Shelly-EG-BKW") {
  const inventory = new Inventory(); inventory.upsert(device);
  const calls = [];
  const current = { enable: true, server: "192.0.2.11:1883", topic_prefix: "shellies/Shelly-EG-BKW", client_id: "Shelly-EG-BKW", enable_control: true, enable_rpc: true, rpc_ntf: false, status_ntf: true, ...actual };
  const client = {
    rpc: async (_ip, method) => { calls.push(method);
      if (method === "MQTT.GetConfig") return { data: current };
      if (method === "MQTT.GetStatus") return { data: { connected: true } };
      if (method === "Sys.GetConfig") return { data: { device: { name: liveName } } };
      if (method === "Shelly.GetDeviceInfo") return { data: { name: liveName } };
      throw Error(method);
    },
    rpcPost: async () => { throw Error("unexpected mutation"); }
  };
  const manager = new MqttManagement({ inventory, mqttGlobal: JSON.stringify(global), mqttOverrides: "{}", client });
  return { manager, calls, current };
}
test("Device Name uses configured Shelly name ahead of inventory/display and never mangles an existing matching topic or client ID", async () => {
  const { manager, current, calls } = runtime();
  const response = await manager.preview([id], { readOnly: true });
  const row = response.rows[0];
  assert.equal(row.nameResolution.source, "configuredName");
  assert.equal(row.nameResolution.slug, "shelly-eg-bkw");
  assert.equal(row.configuredName, "Shelly-EG-BKW");
  assert.equal(row.desired.topic_prefix, current.topic_prefix);
  assert.equal(row.desired.client_id, current.client_id);
  assert.equal(row.origins.topic_prefix, "existing");
  assert.equal(row.origins.client_id, "existing");
  assert.equal(Object.keys(row.changes).join(","), "server");
  assert.deepEqual(row.cautions, ["broker-alias-unverified"]);
  assert.equal(response.canApply, false);
  assert.equal(response.fingerprint, null);
  assert.deepEqual(calls, ["MQTT.GetConfig", "MQTT.GetStatus", "Sys.GetConfig"]);
});
test("live name wins even with another BKW in inventory; real names with collisions get stable suffixes", async () => {
  const d1 = { ...shelly, configuredName: "Shelly-EG-BKW" };
  const d2 = { id: "34ab9536aa0d", name: "BKW", generation: 2 };
  const resolved = resolveFleet([d1, d2], global, {});
  assert.equal(resolved[0].desired.topic_prefix, "shellies/shelly-eg-bkw");
  assert.equal(resolved[1].desired.topic_prefix, "shellies/bkw");
  const duplicates = resolveFleet([d1, { ...d2, configuredName: "Shelly-EG-BKW" }], global, {});
  assert.ok(duplicates.every((row) => row.origins.topic_prefix === "automatic-unique"));
  assert.ok(duplicates.every((row) => row.desired.topic_prefix.endsWith(row.id)));
});
test("precedence, Unicode, overrides, ID-only fallback and Gen1 topic semantics", () => {
  assert.equal(nameFor({ id, name: "Gerät Küche", displayName: "Kurzname", hostname: "Shelly-abc" }).slug, "geraet-kueche");
  assert.equal(nameFor({ id, displayName: "EG BKW" }).slug, "eg-bkw");
  assert.equal(nameFor({ id, name: " " }).fallback, true);
  assert.equal(prefixFor({ id, name: " " }, global), `shellies/${id}`);
  assert.equal(nameFor({ id, name: "BKW" }).slug, "bkw");
  const over = resolveFleet([shelly], global, { [id]: { topic_prefix: "custom/fixed", client_id: "custom-client" } })[0];
  assert.equal(over.desired.topic_prefix, "custom/fixed");
  assert.equal(over.desired.client_id, "custom-client");
  const legacy = resolveFleet([{ id, generation: 1, name: "Shelly-EG-BKW" }], global, {})[0];
  assert.deepEqual(Object.keys(legacy.desired).sort(), ["client_id", "enable", "server"]);
  assert.equal(sameNamedPrefix("shellies/Shelly-EG-BKW", "shellies/shelly-eg-bkw"), true);
  assert.equal(sameNamedPrefix("another/shelly-eg-bkw", "shellies/shelly-eg-bkw"), false);
  assert.equal(possiblySameBroker("192.0.2.11:1883", "broker.example:1883"), true);
  assert.equal(possiblySameBroker("192.0.2.11:1883", "broker.example:1884"), false);
});
test("Gen1 keeps existing mqtt_id and reads /settings.name without ever writing a Gen2 prefix", async () => {
  const legacy = { id: "aabbccddee11", name: "", generation: 1, modelCode: "SHSW-1", ip: "192.0.2.22" };
  const inventory = new Inventory(); inventory.upsert(legacy); const paths = [];
  const client = { get: async (_ip, p) => { paths.push(p); return { data: p === "/shelly" ? { gen: 1, type: "SHSW-1", mac: "AABBCCDDEE11" } : p === "/settings" ? { name: "Küche Licht", mqtt: { enable: true, server: "broker.example:1883", id: "shelly-original" } } : { mqtt: { connected: true } } }; } };
  const manager = new MqttManagement({ inventory, mqttGlobal: JSON.stringify({ ...global, host: "broker.example" }), mqttOverrides: "{}", client });
  const row = (await manager.preview([legacy.id], { readOnly: true })).rows[0];
  assert.equal(row.nameResolution.slug, "kueche-licht");
  assert.equal(row.desired.client_id, "shelly-original");
  assert.equal(row.origins.client_id, "existing");
  assert.equal(row.desired.topic_prefix, undefined);
  assert.deepEqual(paths, ["/shelly", "/settings", "/status"]);
});
test("missing live and inventory names expose technical fallback warning and revoke Apply", async () => {
  const { manager } = runtime({ ...shelly, name: null, displayName: null, hostname: null }, { topic_prefix: "shellies/unrelated", client_id: id }, null);
  const response = await manager.preview([id]);
  assert.equal(response.rows[0].nameResolution.fallback, true);
  assert.equal(response.rows[0].desired.topic_prefix, `shellies/${id}`);
  assert.ok(response.rows[0].cautions.includes("name-id-fallback"));
  assert.equal(response.canApply, false);
});
test("editor draft stays aligned with runtime configured name and existing IDs after preview read", () => {
  const html = fs.readFileSync(path.join(__dirname, "../nodes/shelly-admin-config.html"), "utf8");
  const script = html.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/)[1];
  const values = { "#node-config-mqtt-host": "broker.example", "#node-config-mqtt-port": 1883, "#node-config-mqtt-base": "shellies", "#node-config-mqtt-syntax": "name" };
  const $ = (key) => ({ val: () => values[key], prop: () => true });
  const window = {};
  vm.runInNewContext(script, { RED: { nodes: { registerType() {} }, validators: { number: () => () => true } }, $, window, console });
  const ui = window.shellyAdminMqttEditor;
  const device = { ...shelly, configuredName: "Shelly-EG-BKW" };
  const node = { _mqttDevices: [device], _mqttOverrides: { [id]: {} }, _mqttActual: { [id]: { origins: { client_id: "existing", topic_prefix: "existing" }, desired: { client_id: "Shelly-EG-BKW" }, actual: { topic_prefix: "shellies/Shelly-EG-BKW" } } } };
  assert.equal(ui.draftPrefix(node, device), "shellies/shelly-eg-bkw");
  assert.equal(ui.draftValue(node, device, "topic_prefix").value, "shellies/Shelly-EG-BKW");
  assert.equal(ui.draftValue(node, device, "client_id").value, "Shelly-EG-BKW");
});
