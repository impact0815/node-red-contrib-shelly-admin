"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "nodes/shelly-admin-config.html"), "utf8");
const script = html.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/)[1];
const translations = (lang) => JSON.parse(fs.readFileSync(path.join(root, `nodes/locales/${lang}/shelly-admin-config.json`), "utf8"))["shelly-admin-config"].mqtt;
const sample = (id, actual, connected = true) => ({ id, state: "different", actual, connected, desired: { server: "newbroker:1883", enable: true }, changes: { server: { current: actual.server, desired: "newbroker:1883" } }, origins: { server: "global", enable: "global" } });
function harness(language = "en-US", ids = ["device-a"]) {
  const dict = translations(language);
  const elements = new Map();
  const queries = [];
  class Element {
    constructor(tag) { this.tag = tag; this.items = []; this.classes = []; this.attributes = {}; this.value = ""; this.content = ""; }
    addClass(classes) { this.classes.push(...classes.split(" ")); return this; }
    attr(key, value) { if (arguments.length === 1) return this.attributes[key]; this.attributes[key] = value; return this; }
    prop(key, value) { if (arguments.length === 1) return this.attributes[key]; this.attributes[key] = value; return this; }
    removeAttr(key) { delete this.attributes[key]; return this; }
    val(value) { if (!arguments.length) return this.value; this.value = value; return this; }
    text(value) { if (!arguments.length) return this.content; this.content = String(value); return this; }
    empty() { this.items = []; this.content = ""; return this; }
    appendTo(parent) { parent.items.push(this); return this; }
    prependTo(parent) { parent.items.unshift(this); return this; }
    children() { const parent = this; return { length: parent.items.length, addClass: (c) => { parent.items.forEach((i) => i.addClass(c)); return { attr: (k,v) => { parent.items.forEach((i) => i.attr(k,v)); } }; } }; }
    map() { return { get: () => ids.slice() }; }
  }
  function $(key) {
    if (typeof key !== "string") return key;
    if (key.startsWith("<")) return new Element(key);
    if (!elements.has(key)) elements.set(key, new Element(key));
    return elements.get(key);
  }
  $.ajax = (query) => { queries.push(query); const record = { done: null, fail: null }; query.record = record; return { done(fn) { record.done = fn; return this; }, fail(fn) { record.fail = fn; return this; } }; };
  const RED = { nodes: { registerType() {} }, notify() {}, validators: { number: () => () => true }, _: (key, vars) => {
    const label = dict[key.split("shelly-admin-config.mqtt.")[1]];
    return label || key;
  } };
  const window = {};
  vm.runInNewContext(script, { RED, $, window, console });
  const node = { id: "node-fixture", _mqttPreviewRequestId: 0, _mqttRevision: 0, _mqttEdited: false,
    _mqttPreview: null, _mqttOverrides: {}, _mqttActual: {}, _mqttDevices: ids.map((id) => ({ id, displayName: id === "device-a" ? "Waschmaschine" : "Washer", room: "Utility", floor: "EG" })) };
  const output = () => elements.get("#node-config-mqtt-preview-output");
  function walk(item, out = []) { if (!item) return out; out.push(item); item.items.forEach((child) => walk(child, out)); return out; }
  const all = () => walk(output());
  const visible = () => all().map((i) => i.content).filter(Boolean).join(" | ");
  return { window, queries, node, $, output, all, visible };
}

test("Read immediately shows loading under buttons, then real values, comparison, localized success, and broker status", () => {
  for (const lang of ["de", "en-US"]) {
    const ui = harness(lang);
    ui.window.shellyAdminMqttEditor.preview(ui.node, false);
    assert.match(ui.visible(), new RegExp(lang === "de" ? "Lese MQTT-Konfiguration" : "Reading MQTT configuration"));
    assert.ok(ui.all().some((el) => el.classes.includes("fa-spin")));
    assert.match(ui.queries[0].url, /\/mqtt\/read$/);
    assert.doesNotMatch(JSON.stringify(ui.queries[0]), /apply|SetConfig|password/i);
    ui.queries[0].record.done({ timestamp: "2026-12-13T14:35:00Z", canApply: false, rows: [sample("device-a", { server: "oldbroker:1883", enable: false }, false)] });
    const text = ui.visible();
    assert.match(text, new RegExp(lang === "de" ? "erfolgreich gelesen" : "read successfully"));
    assert.match(text, /Waschmaschine/);
    assert.match(text, /oldbroker:1883/);
    assert.match(text, /newbroker:1883/);
    assert.match(text, new RegExp(lang === "de" ? "Nein" : "No"));
    assert.match(text, new RegExp(lang === "de" ? "Broker nicht verbunden" : "Broker not connected"));
    assert.match(text, new RegExp(lang === "de" ? "Abweichung" : "Different"));
    assert.ok(!ui.all().some((el) => el.classes.includes("fa-spin")), "loading ends with response");
    assert.equal(ui.output().attributes["data-state"], "success");
    assert.equal(ui.queries.length, 1, "read makes no follow-up write calls");
  }
});

test("mixed fleet response shows success/error counts, per-device error details and actual values", () => {
  const ui = harness("en-US", ["device-a", "device-b", "device-c"]);
  ui.window.shellyAdminMqttEditor.preview(ui.node, false);
  ui.queries[0].record.done({ timestamp: "2026-12-13T14:36:00Z", canApply: false, rows: [
    sample("device-a", { server: "real:1883", enable: true }, true),
    { id: "device-b", state: "read-error", error: "ERR_CONNECTION" },
    { id: "device-c", state: "unsupported", reason: "Gen2+ MQTT RPC only" }
  ] });
  assert.equal(ui.output().attributes["data-state"], "warning");
  assert.match(ui.visible(), /1 successful · 2 failed/);
  assert.match(ui.visible(), /real:1883/);
  assert.match(ui.visible(), /Device MQTT configuration could not be read/);
  assert.match(ui.visible(), /ERR_CONNECTION/);
  assert.ok(ui.all().filter((el) => el.tag === "<details>").length >= 2);
});

test("unknown broker connection keeps actual configuration and drift visible but flags partial result", () => {
  const ui = harness("de");
  ui.window.shellyAdminMqttEditor.preview(ui.node, false);
  ui.queries[0].record.done({ timestamp: "2026-12-13T14:38:00Z", canApply: false, rows: [{
    ...sample("device-a", { server: "real:1883", enable: true }, null),
    state: "status-unavailable", error: "ERR_MQTT_STATUS"
  }] });
  assert.equal(ui.output().attributes["data-state"], "warning");
  assert.match(ui.visible(), /real:1883/);
  assert.match(ui.visible(), /newbroker:1883/);
  assert.match(ui.visible(), /Brokerstatus unbekannt/);
  assert.match(ui.visible(), /ERR_MQTT_STATUS/);
  assert.equal(ui.$("#node-config-mqtt-apply").attributes.disabled, true);
});

test("failed AJAX request becomes visible error banner and collapsible HTTP/code details", () => {
  const ui = harness("de");
  ui.window.shellyAdminMqttEditor.preview(ui.node, false);
  ui.queries[0].record.fail({ status: 503, responseJSON: { error: { code: "ERR_MQTT_READ" } } });
  assert.equal(ui.output().attributes["data-state"], "error");
  assert.match(ui.visible(), /MQTT-Konfiguration konnte nicht gelesen werden/);
  assert.match(ui.visible(), /Technische Details anzeigen/);
  assert.match(ui.visible(), /ERR_MQTT_READ/);
  assert.match(ui.visible(), /503/);
  assert.equal(ui.$("#node-config-mqtt-apply").attributes.disabled, true);
});

test("repeated read marks prior state stale while new request is pending; out-of-order response is ignored", () => {
  const ui = harness();
  ui.window.shellyAdminMqttEditor.preview(ui.node, false);
  ui.queries[0].record.done({ rows: [sample("device-a", { server: "old:1883", enable: true })], canApply: false });
  ui.window.shellyAdminMqttEditor.preview(ui.node, false);
  assert.match(ui.visible(), /Previous result — outdated/);
  assert.ok(ui.all().some((el) => el.classes.includes("shelly-mqtt-stale")));
  ui.window.shellyAdminMqttEditor.preview(ui.node, false);
  ui.queries[1].record.done({ rows: [sample("device-a", { server: "wrong:1883", enable: true })], canApply: false });
  assert.doesNotMatch(ui.visible(), /wrong:1883/);
  ui.queries[2].record.done({ rows: [sample("device-a", { server: "fresh:1883", enable: true })], canApply: false });
  assert.match(ui.visible(), /fresh:1883/);
  assert.doesNotMatch(ui.visible(), /outdated|wrong:1883/);
});

test("result region is directly after buttons with localized live status and Security-style card", () => {
  const start = html.indexOf('id="node-config-mqtt-preview"');
  const apply = html.indexOf('id="node-config-mqtt-apply"', start);
  const region = html.indexOf('id="node-config-mqtt-preview-output"', apply);
  const tips = html.indexOf('data-i18n="shelly-admin-config.mqtt.rebootHelp"', apply);
  assert.ok(start < apply && apply < region && region < tips);
  assert.match(html, /id="node-config-mqtt-preview-output"[^>]*aria-live="polite"/);
  assert.match(html, /shelly-view-state-" \+ state/);
  assert.match(html, /shelly-mqtt-banner\.shelly-view-state-error/);
  assert.deepEqual(Object.keys(translations("de")).sort(), Object.keys(translations("en-US")).sort());
  for (const name of ["reading", "readSuccess", "readPartial", "readFailed", "stale", "readSummaryValue", "technicalDetails", "resultsHeading"]) {
    assert.notEqual(translations("de")[name], translations("en-US")[name]);
  }
});

test("actual values for all MQTT fields come before the independent desired-target warning, including missing fields", () => {
  for (const lang of ["de", "en-US"]) {
    const ui = harness(lang);
    ui.window.shellyAdminMqttEditor.preview(ui.node, false);
    ui.queries[0].record.done({ timestamp: "2026-12-13T16:17:05Z", canApply: false,
      desiredError: "ERR_MQTT_SERVER", desiredIssue: { field: "host", reason: "missing-server", scope: "global", deviceId: "device-a" }, rows: [
        { id: "device-a", state: "actual-only", connected: true,
          actual: { enable: true, server: "real-broker:1883", topic_prefix: "actual/freezer", client_id: "actual-freezer-id", enable_control: false, enable_rpc: true, rpc_ntf: false } }
      ] });
    const flat = ui.visible();
    for (const value of ["Waschmaschine", "real-broker:1883", "actual/freezer", "actual-freezer-id", "ERR_MQTT_SERVER"]) assert.match(flat, new RegExp(value));
    const t = translations(lang);
    for (const field of ["enable", "server", "topic_prefix", "client_id", "enable_control", "enable_rpc", "rpc_ntf", "status_ntf"]) assert.ok(flat.includes(t["field_" + field]), `${lang}: ${field}`);
    assert.match(flat, new RegExp(t.unavailable.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.ok(flat.indexOf("real-broker:1883") < flat.indexOf(t.desiredProblem), "read values must precede write-only warning");
    assert.ok(flat.includes(t.errorMissingServer));
    assert.equal(ui.$("#node-config-mqtt-apply").attributes.disabled, true);
    const sections = ui.all().filter((el) => el.tag === "<section>" && el.classes.includes("shelly-mqtt-result"));
    assert.equal(sections.length, 1, "readout is in main result region immediately after success");
    const data = sections[0].items.find((el) => el.tag === "<dl>");
    assert.equal(data.items.filter((el) => el.tag === "<dt>").length, 8);
    assert.equal(data.items.filter((el) => el.tag === "<dd>").length, 8);
  }
  assert.match(html, /shelly-mqtt-preview-output\{max-height:none;overflow:visible/);
});
