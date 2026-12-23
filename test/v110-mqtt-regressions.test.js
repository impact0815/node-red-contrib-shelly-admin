"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { Inventory } = require("../lib/inventory");
const { MqttManagement } = require("../lib/mqtt-management");
const root = path.join(__dirname, "..");
const configHtml = fs.readFileSync(path.join(root, "nodes/shelly-admin-config.html"), "utf8");
const maintenanceHtml = fs.readFileSync(path.join(root, "nodes/shelly-admin-maintenance.html"), "utf8");
const locale = (name, component) => JSON.parse(fs.readFileSync(path.join(root, `nodes/locales/${name}/${component}.json`), "utf8"))[component];
const device = { id: "shellyplus-test", ip: "192.0.2.14", generation: 2, name: "Test" };
const profile = { host: "broker.example", port: 1883, syntax: "name", base: "shellies", preset: "standard", source: "node-red" };
function manager(raw) {
  const inventory = new Inventory(); inventory.upsert(device);
  const methods = [];
  const runtime = { inventory, mqttGlobal: JSON.stringify(raw), mqttOverrides: "{}", mqttTrustedBrokers: JSON.stringify(["broker.example:1883"]), client: {
    async rpc(_ip, method) { methods.push(method); return { data: method === "MQTT.GetStatus" ? { connected: false } : { enable: true, server: "old-broker:1883", topic_prefix: "old/topic", user: "redacted", password: "secret" } }; },
    async rpcPost() { throw Error("write must never execute during preview"); }
  } };
  return { instance: new MqttManagement(runtime), methods };
}
test("actual-state read is independent of incomplete or invalid desired MQTT settings", async () => {
  for (const raw of [{}, { host: "", port: 1883 }, { ...profile, host: "https://invalid.example" }]) {
    const { instance, methods } = manager(raw);
    const result = await instance.preview([device.id]);
    assert.equal(result.rows[0].state, "actual-only");
    assert.equal(result.rows[0].actual.server, "old-broker:1883");
    assert.equal(result.rows[0].connected, false);
    assert.equal(result.desiredError, "ERR_MQTT_SERVER");
    assert.equal(result.desiredIssue.field, "host");
    assert.equal(result.desiredIssue.reason, raw.host && raw.host.startsWith("https:") ? "invalid-host" : "missing-server");
    assert.equal(result.desiredIssue.scope, "global");
    assert.equal(result.canApply, false);
    assert.equal(result.fingerprint, null);
    assert.deepEqual(methods.sort(), ["MQTT.GetConfig", "MQTT.GetStatus", "Shelly.GetDeviceInfo", "Sys.GetConfig"]);
    assert.doesNotMatch(JSON.stringify(result), /secret|redacted/);
    await assert.rejects(instance.apply({ ids: [device.id], fingerprint: null, confirm: true }), { code: "ERR_MQTT_STALE" });
  }
});
test("Node-RED broker template hostname and port produce a real write-capable preview after deployment", async () => {
  const { instance, methods } = manager(profile);
  const result = await instance.preview([device.id]);
  assert.equal(result.rows[0].desired.server, "broker.example:1883");
  assert.equal(result.rows[0].origins.server, "node-red/global");
  assert.equal(result.canApply, true);
  assert.equal(result.fingerprint.length, 64);
  assert.ok(Date.parse(result.timestamp) > 0);
  assert.equal(result.expiresInSeconds, 300);
  assert.deepEqual(methods.sort(), ["MQTT.GetConfig", "MQTT.GetStatus", "Shelly.GetDeviceInfo", "Sys.GetConfig"]);
});
test("read-only preview never writes even with a valid target, and preserves comparison if broker status fails", async () => {
  const { instance, methods } = manager(profile);
  const result = await instance.preview([device.id], { readOnly: true });
  assert.equal(result.canApply, false);
  assert.equal(result.fingerprint, null);
  assert.equal(result.rows[0].actual.server, "old-broker:1883");
  assert.equal(result.rows[0].changes.server.desired, "broker.example:1883");
  assert.deepEqual(methods.sort(), ["MQTT.GetConfig", "MQTT.GetStatus", "Shelly.GetDeviceInfo", "Sys.GetConfig"]);
});
test("HTTP transport and saved Message API credential appear only under Security tab", () => {
  const settings = maintenanceHtml.split('id="node-input-maintenance-panel-settings"')[1].split('id="node-input-maintenance-panel-status"')[0];
  const security = maintenanceHtml.split('id="node-input-maintenance-panel-security"')[1].split('</section>')[0];
  for (const id of ["node-input-security-http", "node-input-security-http-fallback", "node-input-allowAll", "node-input-dryRun", "node-input-failFast"]) {
    assert.doesNotMatch(settings, new RegExp(`id="${id}"`));
    assert.match(security, new RegExp(`id="${id}"`));
  }
  assert.doesNotMatch(settings, /id="node-input-authPassword"/);
  assert.doesNotMatch(maintenanceHtml, /id="node-input-authAllowHttp"|id="node-input-authHttpFallback"/);
  assert.match(security, /id="node-input-authPassword"/);
  assert.equal((maintenanceHtml.match(/id="node-input-authPassword"/g) || []).length, 1);
  for (const lang of ["en-US", "de"]) {
    const messages = locale(lang, "shelly-admin-maintenance").security;
    assert.ok(messages.messageCredentialHeading);
    assert.match(messages.messageCredentialSeparation, /msg.action/);
  }
  const source = fs.readFileSync(path.join(root, "nodes/shelly-admin-maintenance.js"), "utf8");
  assert.match(source, /authPassword:\s*\{\s*type:\s*"password"/);
  assert.match(source, /credentials\.authPassword/);
});
test("MQTT static/runtime keys have matching en-US/de locales and no hard-coded German copy", () => {
  const en = locale("en-US", "shelly-admin-config").mqtt;
  const de = locale("de", "shelly-admin-config").mqtt;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(de).sort());
  const section = configHtml.split('data-panel="mqtt"')[1].split('data-panel="devices"')[0];
  for (const key of [...configHtml.matchAll(/data-i18n="shelly-admin-config\.mqtt\.([^\"]+)"/g)].map((m) => m[1])) {
    assert.ok(en[key] && de[key], key);
  }
  for (const code of [...configHtml.matchAll(/mqttText\(node,\s*"([^\"]+)"/g)].map((m) => m[1])) {
    if (["field_", "origin_", "state_"].includes(code)) continue;
    assert.ok(en[code] && de[code], code);
  }
  assert.ok(en.heading.includes("global"));
  assert.ok(de.heading.includes("global"));
  for (const german of ["Gerätespezifische", "Inventar aktualisieren", "Ist-Zustand lesen", "Einfache Schaltbefehle", "Fehlgeschlagen", "Vorlage", "Abweichung"]) assert.ok(!section.includes(german), german);
  assert.ok(en.lastRead.includes("query"));
  assert.ok(de.lastRead.includes("Abfrage"));
  assert.match(configHtml, /mqttPreviewOutput\(node, data, apply, requestedAt\)/);
  assert.match(configHtml, /data\.timestamp \|\| requestedAt/);
  assert.match(configHtml, /!node\._mqttPreview/);
});
test("maintenance detail/status labels resolve through corresponding locale and all are complete", () => {
  const en = locale("en-US", "shelly-admin-maintenance");
  const de = locale("de", "shelly-admin-maintenance");
  for (const key of [...maintenanceHtml.matchAll(/label\(node,\s*"(devices\.tls[^\"]+|statusView\.completed)"/g)].map((m) => m[1])) {
    const parts = key.split(".");
    const get = (doc) => parts.reduce((value, part) => value && value[part], doc);
    assert.ok(get(en) && get(de), key);
    assert.notEqual(get(en), get(de), key);
  }
  assert.equal(en.devices.tlsStatus, "HTTPS certificate state");
  assert.equal(de.devices.tlsStatus, "HTTPS-Zertifikatsstatus");
  assert.equal(en.statusView.completed, "Completed");
  assert.equal(de.statusView.completed, "Abgeschlossen");
  const source = maintenanceHtml.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/)[1];
  for (const lang of ["en-US", "de"]) {
    const messages = locale(lang, "shelly-admin-maintenance");
    const RED = { settings: { lang }, nodes: { registerType() {} }, validators: { number() { return () => true; } }, _: (key) => key.split(".").slice(1).reduce((value, part) => value && value[part], messages) || key };
    const context = { RED, window: {}, console, $() { return {}; } };
    vm.runInNewContext(source, context);
    assert.equal(typeof context.window.shellyAdminMaintenanceEditor.renderStatus, "function");
    assert.ok(RED._("shelly-admin-maintenance.devices.tlsSans") === (lang === "en-US" ? "Certificate SANs" : "Zertifikat-SANs"));
  }
});

test("MQTT room and floor inventory selection and filters preserve identity and empty locations", () => {
  const code = configHtml.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/)[1];
  const context = { console, window: {}, RED: { nodes: { registerType() {} }, validators: { number() { return () => true; } } } };
  vm.runInNewContext(code, context);
  const ui = context.window.shellyAdminMqttEditor;
  assert.ok(ui && ui.filteredDevices && ui.deviceLabel);
  const devices = [
    { id: "same-a", displayName: "Light", room: "Kitchen", floor: "EG" },
    { id: "same-b", displayName: "Light", room: "Workshop", floor: "KG" },
    { id: "same-c", name: "Sensor", floor: "EG", room: "" }
  ];
  assert.deepEqual(Array.from(ui.filteredDevices(devices, "EG", ""), (item) => item.id), ["same-a", "same-c"]);
  assert.deepEqual(Array.from(ui.filteredDevices(devices, "EG", "__unassigned__"), (item) => item.id), ["same-c"]);
  assert.deepEqual(Array.from(ui.filteredDevices(devices, "KG", "Kitchen"), (item) => item.id), []);
  assert.equal(ui.filteredDevices(devices, "", "").length, 3);
  for (const lang of ["en-US", "de"]) {
    const messages = locale(lang, "shelly-admin-config").mqtt;
    const node = { _: (key) => key.split(".").slice(2).reduce((value, part) => value && value[part], { mqtt: messages }) || key };
    const name = ui.deviceLabel(node, devices[0]);
    assert.match(name, /same-a/);
    assert.match(name, /EG/);
    assert.match(name, /Kitchen/);
    for (const key of ["floor", "room", "filterFloor", "filterRoom", "all", "unassigned", "clearFilters", "visibleCount", "filterSelectionHelp", "previewSelection", "desiredInvalid", "connectionUnknown", "state_status-unavailable", "selectionChanged", "saveDeployBeforeWrite"]) assert.ok(messages[key], `${lang}: ${key}`);
  }
  for (const id of ["node-config-mqtt-filter-floor", "node-config-mqtt-filter-room", "node-config-mqtt-filters-reset", "node-config-mqtt-visible-count"]) assert.match(configHtml, new RegExp(`id="${id}"`));
  assert.match(configHtml, /checked\.has\(entry\.id\)/);
  assert.match(configHtml, /mqttInvalidatePreview\(node\)/);
  assert.match(configHtml, /requestId !== node\._mqttDeviceRequestId/);
  assert.match(configHtml, /revision !== \(node\._mqttRevision \|\| 0\)/);
  assert.match(configHtml, /requestId !== node\._mqttPreviewRequestId/);
  assert.match(configHtml, /!node\._mqttEdited && data\.canApply/);
  assert.match(configHtml, /inherit\.on\("change\.mqtt", function \(\) \{\s*node\._mqttEdited = true/);
});

test("invalid desired configuration does not create an actual read error for multiple selected devices", async () => {
  const inventory = new Inventory();
  const ids = ["device-a", "device-b"];
  ids.forEach((id, n) => inventory.upsert({ id, generation: 2, ip: `192.0.2.${20 + n}` }));
  const calls = [];
  const runtime = { inventory, mqttGlobal: JSON.stringify({ host: "" }), mqttOverrides: "{}", mqttTrustedBrokers: JSON.stringify(["broker.example:1883"]), client: {
    async rpc(ip, method) { calls.push([ip, method]); return { data: method === "MQTT.GetConfig" ? { server: "real:1883", enable: true, password: "secret" } : { connected: true } }; },
    async rpcPost() { throw Error("write forbidden"); }
  } };
  const control = new MqttManagement(runtime);
  const result = await control.preview(ids);
  assert.equal(result.desiredError, "ERR_MQTT_SERVER");
  assert.equal(result.desiredIssue.reason, "missing-server");
  assert.equal(result.canApply, false);
  assert.equal(result.fingerprint, null);
  assert.equal(result.rows.length, 2);
  for (const row of result.rows) {
    assert.equal(row.state, "actual-only");
    assert.equal(row.error, undefined);
    assert.equal(row.desiredError, undefined);
    assert.equal(row.actual.server, "real:1883");
    assert.equal(row.connected, true);
  }
  assert.equal(calls.length, 8);
  assert.ok(calls.every(([, method]) => ["MQTT.GetConfig", "MQTT.GetStatus", "Sys.GetConfig", "Shelly.GetDeviceInfo"].includes(method)));
  assert.doesNotMatch(JSON.stringify(result), /secret/);
  await assert.rejects(control.apply({ ids, confirm: true, fingerprint: null }), { code: "ERR_MQTT_STALE" });
});

test("readable config with unavailable MQTT status is not reported as a broker failure or write eligible", async () => {
  const inventory = new Inventory(); inventory.upsert(device);
  const methods = [];
  const runtime = { inventory, mqttGlobal: JSON.stringify(profile), mqttOverrides: "{}", mqttTrustedBrokers: JSON.stringify(["broker.example:1883"]), client: {
    async rpc(_ip, method) {
      methods.push(method);
      if (method === "MQTT.GetStatus") throw Object.assign(new Error("timeout"), { code: "ERR_TIMEOUT" });
      return { data: { server: "broker:1883", enable: true, user: "private" } };
    }, async rpcPost() { throw Error("must never write"); }
  } };
  const control = new MqttManagement(runtime);
  const result = await control.preview([device.id]);
  assert.equal(result.rows[0].state, "status-unavailable");
  assert.equal(result.rows[0].error, "ERR_TIMEOUT");
  assert.equal(result.rows[0].actual.server, "broker:1883");
  assert.equal(result.rows[0].desired.server, "broker.example:1883");
  assert.equal(result.rows[0].changes.server.current, "broker:1883");
  assert.equal(result.rows[0].connected, null);
  assert.equal(result.canApply, false);
  assert.equal(result.fingerprint, null);
  assert.deepEqual(methods, ["MQTT.GetConfig", "MQTT.GetStatus", "Sys.GetConfig", "Shelly.GetDeviceInfo"]);
  assert.doesNotMatch(JSON.stringify(result), /private/);
  await assert.rejects(control.apply({ ids: [device.id], confirm: true, fingerprint: null }), { code: "ERR_MQTT_STALE" });
});


test("a new read revokes any previous write authorization even when desired settings become invalid", async () => {
  const { instance } = manager(profile);
  const first = await instance.preview([device.id]);
  assert.equal(first.canApply, true);
  instance.runtime.mqttGlobal = JSON.stringify({ host: "" });
  const second = await instance.preview([device.id]);
  assert.equal(second.canApply, false);
  await assert.rejects(instance.apply({ ids: [device.id], fingerprint: first.fingerprint, confirm: true }), { code: "ERR_MQTT_STALE" });
});
