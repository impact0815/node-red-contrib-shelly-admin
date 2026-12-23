"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = (name) => fs.readFileSync(path.join(root, "nodes", name), "utf8");
const maintenance = read("shelly-admin-maintenance.html");
const config = read("shelly-admin-config.html");
const locale = (lang, part) => JSON.parse(fs.readFileSync(path.join(root, "nodes/locales", lang, `${part}.json`), "utf8"))[part];
function section(html, name, dataAttr, tag = "section") {
  const start = html.indexOf(`data-${dataAttr}="${name}"`);
  assert.ok(start > 0, name);
  return html.slice(start, html.indexOf(`</${tag}>`, start));
}

test("every general Maintenance field matches explicit safe allowlist", () => {
  const settings = section(maintenance, "settings", "shelly-maintenance-panel");
  const ids = [...settings.matchAll(/\bid="(node-input-[^"]+)"/g)].map((m) => m[1]);
  const allow = ["name", "admin", "action", "deviceSelectors", "deviceClass", "class-check", "class-update", "class-reboot", "firmwarePolicy", "deviceTimeoutSeconds", "runTimeoutSeconds", "staggerSeconds", "waitBeforeValidationSeconds", "validationTimeoutSeconds", "conditionType", "conditionValue", "scheduleHours", "scheduleMode", "automaticUpdates", "manual-start", "manual-cancel"];
  assert.deepEqual(ids.slice().sort(), allow.map((id) => "node-input-" + id).sort());
  assert.doesNotMatch(settings, /security|password|auth-|dry.?run|allowAll|failFast|http|https|tls|credential/i);
  const security = section(maintenance, "security", "shelly-maintenance-panel");
  for (const id of ["allowAll", "dryRun", "failFast", "authPassword", "security-new-password", "security-password-confirm", "security-http", "security-http-fallback", "security-config-password"]) {
    assert.equal((maintenance.match(new RegExp(`id="node-input-${id}"`, "g")) || []).length, 1, id);
    assert.ok(security.includes(`id="node-input-${id}"`), id);
  }
  assert.deepEqual([...settings.matchAll(/id="node-input-action"[^>]*><select/g)], []);
  const action = settings.match(/<select id="node-input-action">([^<]*(?:<option[^>]*><\/option>)*)<\/select>/)[1];
  assert.deepEqual([...action.matchAll(/value="([^"]+)"/g)].map((m) => m[1]), ["check", "update", "reboot"]);
  assert.match(maintenance, /_shellyLegacyAuthAction/);
  assert.match(maintenance, /this\.action = this\._shellyLegacyAuthAction/);
});

test("Config Security tab owns credential/TLS/PKI controls and general is free of them", () => {
  const general = config.split('data-panel="general"')[1].split('data-panel="security"')[0];
  const security = config.split('data-panel="security"')[1].split('data-panel="mqtt"')[0];
  const fields = ["username", "password", "credentialProfiles", "deviceCredentials", "protocol", "tlsRejectUnauthorized", "tlsCa", "tlsFingerprint256", "tlsAutomationEnabled", "pkiSocketPath", "pkiCaPath", "pkiRequireFreshBackup"];
  for (const key of fields) {
    assert.ok(security.includes(`id="node-config-input-${key}"`), key);
    assert.ok(!general.includes(`id="node-config-input-${key}"`), key);
    assert.equal((config.match(new RegExp(`id="node-config-input-${key}"`, "g")) || []).length, 1);
  }
  for (const lang of ["de", "en-US"]) {
    assert.ok(locale(lang, "shelly-admin-config").tab.security);
    assert.ok(locale(lang, "shelly-admin-config").group.connectionSecurity);
    assert.ok(locale(lang, "shelly-admin-maintenance").security.savedSafeguardsHelp);
  }
});

function configEditor(values) {
  const sources = [];
  const valueOf = (key) => values[key];
  const jQuery = (key) => ({ val(value) { if (arguments.length) { values[key] = value; return this; } return valueOf(key); }, prop(name) { if (name === "checked") return values[key] === true; return false; } });
  const script = config.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/)[1];
  const RED = { nodes: { registerType() {} }, validators: { number: () => () => true }, _: (key) => key };
  const context = { RED, $: jQuery, window: {}, console };
  vm.runInNewContext(script, context);
  return context.window.shellyAdminMqttEditor;
}

test("MQTT draft resolves all booleans, selected template host, automatic prefix and localized values", () => {
  const id = "fixture-chest-id";
  const device = { id, displayName: "Tiefkühltruhe", floor: "KG" };
  const node = { _mqttOverrides: { [id]: {} }, _mqttDevices: [device], _mqttBrokerSelected: true };
  const values = { "#node-config-mqtt-host": "broker.example", "#node-config-mqtt-port": 1883, "#node-config-mqtt-base": "shellies", "#node-config-mqtt-syntax": "name", "#node-config-mqtt-enable": true, "#node-config-mqtt-enable_control": false, "#node-config-mqtt-enable_rpc": true, "#node-config-mqtt-rpc_ntf": false, "#node-config-mqtt-status_ntf": true };
  const ui = configEditor(values);
  for (const key of ["enable", "enable_control", "enable_rpc", "rpc_ntf", "status_ntf"]) {
    const actual = ui.draftValue(node, device, key);
    assert.equal(typeof actual.value, "boolean", key);
    assert.equal(actual.origin, "global");
    assert.ok(["Yes", "No"].includes(ui.displayValue({ _: (key) => ({ "shelly-admin-config.mqtt.yes": "Yes", "shelly-admin-config.mqtt.no": "No" })[key] }, actual.value)));
  }
  assert.equal(ui.draftValue(node, device, "server").value, "broker.example:1883");
  assert.equal(ui.draftValue(node, device, "server").origin, "node-red/global");
  assert.equal(ui.draftValue(node, device, "topic_prefix").value, "shellies/tiefkuehltruhe");
  assert.equal(ui.draftValue(node, device, "client_id").value, id);
  node._mqttOverrides[id] = { enable_rpc: false, topic_prefix: "custom/chest" };
  assert.equal(ui.draftValue(node, device, "enable_rpc").value, false);
  assert.equal(ui.draftValue(node, device, "enable_rpc").origin, "device");
  assert.equal(ui.draftValue(node, device, "topic_prefix").value, "custom/chest");
  assert.equal(ui.draftValue(node, device, "topic_prefix").origin, "device");
  for (const lang of ["de", "en-US"]) for (const key of ["postWriteRead", "postReadUnavailable", "verification", "pendingRestart", "brokerConnection", "yes", "no"]) assert.ok(locale(lang, "shelly-admin-config").mqtt[key], `${lang}: ${key}`);
});

test("every Apply success performs a new server RPC preview/read and never auto-enables write", () => {
  assert.match(config, /if \(!apply\) \{[\s\S]*?mqttPreviewOutput\(node, data, false, requestedAt\);[\s\S]*?return;[\s\S]*?\/mqtt\/read/);
  assert.match(config, /data: JSON\.stringify\(\{ action: "read", ids: ids \}\)/);
  assert.match(config, /data\.postRead = observed/);
  assert.match(config, /node\._mqttActual = Object\.fromEntries/);
  // Apply is always re-disabled through mqttApplyState (visible reason + tooltip).
  assert.match(config, /node\._mqttPreview = null;\s*mqttApplyState\(node\);/);
  assert.match(config, /mqttPreviewOutput\(node, data, true, requestedAt\)/);
  for (const needle of ["postWriteRead", "verification", "pendingRestart", "brokerConnection", "postReadUnavailable"]) assert.match(config, new RegExp(`mqttText\\(node, "${needle}"\\)`));
});

test("running Apply triggers a second authenticated read of identical IDs and shows post-write result", () => {
  const script = config.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/)[1];
  const ids = ["fixture-chest-id"];
  const api = [];
  const props = new Map();
  function field(key) {
    return {
      val(value) { if (arguments.length) { props.set(key + ":val", value); return this; } return props.get(key + ":val"); },
      prop(name, value) { if (arguments.length === 2) { props.set(key + ":" + name, value); return this; } return props.get(key + ":" + name); },
      attr() { return this; },
      addClass() { return this; },
      appendTo() { return this; },
      prependTo() { return this; },
      children() { return { addClass() { return this; }, attr() { return this; }, length: 0 }; },
      empty() { return this; },
      text() { return this; },
      map() { return { get: () => ids }; }
    };
  }
  const $ = (key) => field(key);
  const RED = { nodes: { registerType() {} }, notify() {}, validators: { number: () => () => true }, _: (name) => name };
  $.ajax = (options) => {
    api.push({ url: options.url, body: JSON.parse(options.data), cache: options.cache, headers: options.headers });
    const response = options.url.endsWith("/apply") ? {
      timestamp: "2026-12-13T12:00:00Z", rows: [{ id: ids[0], state: "verified", connected: false }]
    } : {
      timestamp: "2026-12-13T12:00:01Z", canApply: true,
      rows: [{ id: ids[0], state: "broker-disconnected", actual: { server: "broker.example:1883", enable: true }, connected: false }]
    };
    return { done(callback) { callback(response); return this; }, fail() { return this; } };
  };
  const context = { $, RED, console, window: { confirm: () => true } };
  vm.runInNewContext(script, context);
  const node = { id: "config-example", _mqttPreviewRequestId: 0, _mqttRevision: 0, _mqttEdited: false,
    _mqttPreview: { fingerprint: "a".repeat(64), ids }, _mqttDevices: [], _mqttOverrides: {} };
  context.window.shellyAdminMqttEditor.preview(node, true);
  assert.equal(api.length, 2, "apply and immediate new preview");
  assert.match(api[0].url, /\/mqtt\/apply$/);
  assert.match(api[1].url, /\/mqtt\/read$/);
  assert.deepEqual(Array.from(api[1].body.ids), ids);
  assert.equal(api[1].body.action, "read");
  assert.equal(api[1].headers["X-Requested-With"], "XMLHttpRequest");
  assert.equal(api[1].cache, false);
  assert.equal(node._mqttActual[ids[0]].actual.server, "broker.example:1883");
  assert.equal(node._mqttActual[ids[0]].connected, false);
  assert.equal(node._mqttPreview, null);
  assert.equal(props.get("#node-config-mqtt-apply:disabled"), true);
});
