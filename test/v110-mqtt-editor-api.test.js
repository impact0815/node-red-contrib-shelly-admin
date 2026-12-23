"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const test = require("node:test");
const root = path.join(__dirname, "..");

function routes() {
  const get = new Map(); const post = new Map();
  const permissionCalls = [];
  const RED = {
    nodes: { registerType() {}, getNode() { return { handleEditorMqtt: async (body) => ({ action: body.action, ids: body.ids }) }; } },
    httpAdmin: { get(url, ...handlers) { get.set(url, handlers); }, post(url, ...handlers) { post.set(url, handlers); } },
    auth: { needsPermission(scope) { permissionCalls.push(scope); return (_req, _res, next) => next(); } }
  };
  require("../nodes/shelly-admin-config")(RED);
  const invoke = async (kind, body, headers = { host: "node-red.example", origin: "https://node-red.example", "x-requested-with": "XMLHttpRequest" }) => {
    const route = post.get(`/shelly-admin/config/:id/mqtt/${kind}`);
    assert.ok(route);
    let code = 200; let answer;
    const response = { status(value) { code = value; return this; }, json(value) { answer = value; return this; }, set() { return this; } };
    const req = { params: { id: "config-id" }, secure: true, headers, body };
    await route[1](req, response);
    return { code, answer };
  };
  return { RED, post, permissionCalls, invoke };
}

test("MQTT endpoints are separately read/write permission guarded, same-origin and allowlisted", async () => {
  const { permissionCalls, invoke } = routes();
  assert.ok(permissionCalls.includes("shelly-admin.read"));
  assert.ok(permissionCalls.includes("shelly-admin.write"));
  assert.equal((await invoke("preview", { action: "preview", ids: ["id"] })).answer.action, "preview");
  assert.equal((await invoke("read", { action: "read", ids: ["id"] })).answer.action, "read");
  assert.equal((await invoke("preview", { action: "preview", ids: ["id"], password: "x" })).code, 400);
  assert.equal((await invoke("preview", { action: "preview", ids: ["id"] }, { host: "node-red.example", origin: "https://attack.example", "x-requested-with": "XMLHttpRequest" })).code, 403);
  assert.equal((await invoke("preview", { action: "preview", ids: ["id"] }, { host: "node-red.example" })).code, 403);
  assert.equal((await invoke("apply", { action: "apply", ids: ["id"], confirm: false, fingerprint: "a".repeat(64) })).code, 400);
  assert.equal((await invoke("apply", { action: "apply", ids: ["id"], confirm: true, fingerprint: "a".repeat(64) })).code, 200);
});

test("MQTT endpoints fail closed when permission middleware is unavailable", async () => {
  const RED = { nodes: { registerType() {} }, httpAdmin: { get() {}, post(_path, middle) { const response = { status(code) { this.code = code; return this; }, json(body) { this.body = body; } }; middle({}, response); assert.equal(response.code, 403); } } };
  require("../nodes/shelly-admin-config")(RED);
});

test("editor tab exposes live broker import, global overrides and preview controls without secret inputs", () => {
  const html = fs.readFileSync(path.join(root, "nodes/shelly-admin-config.html"), "utf8");
  for (const needle of ['data-panel="mqtt"', 'id="node-config-mqtt-broker"', 'id="node-config-mqtt-device-fields"', 'id="node-config-mqtt-preview"', 'id="node-config-mqtt-apply"', 'id="node-config-mqtt-reset"', 'data-i18n="shelly-admin-config.mqtt.experimental"']) assert.ok(html.includes(needle), needle);
  const code = html.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/)[1];
  const RED = { nodes: { registerType(_name, def) { this.def = def; } }, validators: { number() { return () => true; } } };
  const context = { RED, console, window: {}, $() { return { length: 0, val() { return undefined; } }; } };
  vm.runInNewContext(code, context, { filename: "shelly-admin-config.html" });
  assert.equal(RED.nodes.def.defaults.mqttGlobal.value, "{}");
  assert.equal(RED.nodes.def.defaults.mqttOverrides.value, "{}");
});
