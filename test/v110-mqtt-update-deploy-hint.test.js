"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "nodes/shelly-admin-config.html"), "utf8");
const script = html.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/)[1];
const dict = (lang) => JSON.parse(fs.readFileSync(path.join(root, `nodes/locales/${lang}/shelly-admin-config.json`), "utf8"))["shelly-admin-config"].mqtt;

function editor(lang) {
  const elements = new Map();
  const tr = dict(lang);
  class Element {
    constructor() { this.value = ""; this.props = {}; this.children = []; this.textValue = ""; this.length = 1; }
    val(value) { if (!arguments.length) return this.value; this.value = value; return this; }
    prop(key, value) { if (arguments.length === 1) return this.props[key]; this.props[key] = value; return this; }
    text(value) { if (!arguments.length) return this.textValue; this.textValue = value; return this; }
    toggle(value) { this.props.visible = value; return this; }
    empty() { this.children.length = 0; return this; }
    append(child) { this.children.push(child); return this; }
    appendTo(target) { target.children.push(this); return this; }
    attr(key, value) { if (arguments.length === 1) return this.props[key]; this.props[key] = value; return this; }
    addClass() { return this; }
    off() { return this; }
    on(_name, fn) { this.handler = fn; return this; }
  }
  const $ = (key) => {
    if (typeof key !== "string") return key;
    if (key.startsWith("<")) return new Element();
    if (!elements.has(key)) elements.set(key, new Element());
    return elements.get(key);
  };
  const RED = {
    nodes: { registerType() {}, eachConfig(fn) { fn({ type: "mqtt-broker", broker: "broker.example", port: "1883" }); } },
    validators: { number: () => () => true },
    _: (key) => tr[key.split(".").at(-1)] || key
  };
  const window = {};
  vm.runInNewContext(script, { $, RED, window, console });
  return { $, ui: window.shellyAdminMqttEditor };
}

test("Update then Deploy guidance is localized beside the broker/server fields", () => {
  const mqtt = html.split('data-panel="mqtt"')[1].split('data-panel="devices"')[0];
  const hint = mqtt.indexOf('id="node-config-mqtt-deploy-hint"');
  const host = mqtt.indexOf('id="node-config-mqtt-host"');
  const port = mqtt.indexOf('id="node-config-mqtt-port"');
  assert.ok(hint > host && hint > port && hint < mqtt.indexOf('id="node-config-mqtt-syntax"'));
  assert.match(mqtt, /data-i18n="shelly-admin-config\.mqtt\.brokerUpdateDeployHelp"/);
  assert.match(mqtt, /id="node-config-mqtt-deploy-hint"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(html, /#node-config-mqtt-deploy-hint:empty\{display:none\}/);
  for (const lang of ["de", "en-US"]) {
    const tr = dict(lang);
    for (const key of ["brokerUpdateDeployHelp", "brokerDraftPending", "brokerDeployPending"]) {
      assert.match(tr[key], /Update/);
      assert.match(tr[key], /Deploy/);
      assert.match(tr[key], lang === "de" ? /Ist-Abfrag|Ist-Werte/ : /Actual-state reads|actual device settings/);
    }
    assert.match(tr.brokerUpdateDeployHelp, /Desired mqtt cannot be written/);
    assert.match(tr.brokerUpdateDeployHelp, lang === "de" ? /Einstellungen auswählen\/ändern/ : /Select\/change settings/);
  }
});

test("broker selection shows pending Update/Deploy hint; fresh unchanged editor hides it, with either locale", () => {
  for (const lang of ["de", "en-US"]) {
    const { ui, $ } = editor(lang);
    const node = { mqttGlobal: "{}", mqttOverrides: "{}", _mqttOverrides: {} };
    ui.loadGlobal(node);
    assert.equal($("#node-config-mqtt-deploy-hint").text(), "");
    ui.brokers(node);
    const broker = $("#node-config-mqtt-broker");
    broker.val(JSON.stringify(["broker.example", "1883"]));
    broker.handler.call(broker);
    assert.equal(node._mqttEdited, true);
    assert.equal($("#node-config-mqtt-deploy-hint").text(), dict(lang).brokerDraftPending);
    assert.notEqual($("#node-config-mqtt-deploy-hint").text(), "");
    ui.saveGlobal(node);
    assert.equal(JSON.parse(node.mqttGlobal).host, "broker.example");
    // Reopening the saved config after Update does not prove Deploy occurred.
    const saved = { mqttGlobal: node.mqttGlobal, mqttOverrides: node.mqttOverrides };
    ui.loadGlobal(saved);
    assert.equal($("#node-config-mqtt-deploy-hint").text(), "");
  }
});

test("runtime mismatch after Update flags possible missing Deploy; actual read remains visible", () => {
  for (const lang of ["de", "en-US"]) {
    const { ui, $ } = editor(lang);
    const node = { mqttGlobal: JSON.stringify({ host: "broker.example", port: 1883 }), mqttOverrides: "{}", _mqttDevices: [], _mqttOverrides: {} };
    ui.loadGlobal(node);
    ui.previewOutput(node, {
      rows: [{ id: "device-a", state: "actual-only", actual: { server: "real:1883" }, connected: false }],
      deployed: { globalBrokerConfigured: false }, desiredError: "ERR_MQTT_SERVER",
      desiredIssue: { reason: "missing-server", field: "host" }
    }, false, "2026-12-13T12:00:00Z");
    assert.equal($("#node-config-mqtt-deploy-hint").text(), dict(lang).brokerDeployPending);
    assert.notEqual($("#node-config-mqtt-deploy-hint").text(), "");
    assert.equal(node._mqttEdited, false, "runtime mismatch must not mark the editor itself dirty");
    const contents = $("#node-config-mqtt-preview-output").children;
    assert.ok(contents.some((e) => e.children.some((child) => child.textValue.includes("device-a"))), "read result is rendered even when desired target is invalid");
    node._mqttEdited = true;
    ui.deployHint(node);
    assert.equal($("#node-config-mqtt-deploy-hint").text(), dict(lang).brokerDraftPending);
  }
});

test("deployed matching broker and unconfigured clean editor do not show pending hints", () => {
  const { ui, $ } = editor("en-US");
  const node = { mqttGlobal: "{}", mqttOverrides: "{}", _mqttDevices: [], _mqttOverrides: {} };
  ui.loadGlobal(node);
  ui.previewOutput(node, { rows: [], deployed: { globalBrokerConfigured: false } }, false, "2026-12-13T12:00:00Z");
  assert.equal($("#node-config-mqtt-deploy-hint").text(), "");
  ui.loadGlobal({ mqttGlobal: JSON.stringify({ host: "broker.example", port: 1883 }) });
  ui.previewOutput(node, { rows: [], deployed: { globalBrokerConfigured: true } }, false, "2026-12-13T12:00:00Z");
  assert.equal($("#node-config-mqtt-deploy-hint").text(), "");
});

test("read is not gated by the MQTT draft and write preview remains gated", () => {
  assert.match(html, /if \(prepareWrite && node\._mqttEdited\) \{ RED\.notify\(mqttText\(node, "saveDeployBeforeWrite"\)/);
  assert.match(html, /if \(!apply && !prepareWrite && node\._mqttPreview\)/);
  assert.match(html, /action: apply \? "apply" : prepareWrite \? "preview" : "read"/);
  assert.doesNotMatch(html, /if \(node\._mqttDeploymentPending\)\s*return/);
});
