"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { Inventory } = require("../lib/inventory");
const { OperationCoordinator } = require("../lib/operation-coordinator");
const { hostPort, normalizeSlug, resolveFleet, visibleConfig, MqttManagement } = require("../lib/mqtt-management");

const config = { host: "broker.example", port: 1883, base: "shellies", syntax: "name", preset: "standard" };
const devices = [
  { id: "testunit-a1b2c3", name: "Küche Licht", ip: "203.0.113.2", generation: 2 },
  { id: "testunit-d4e5f6", name: "Küche Licht", ip: "203.0.113.3", generation: 3 },
  { id: "oldunit-abcdef", name: "Alt", ip: "203.0.113.4", generation: 1 }
];
function setup(options = {}) {
  const inventory = new Inventory();
  for (const d of devices) inventory.upsert(d);
  const current = Object.create(null);
  const calls = [];
  const client = {
    async rpc(host, method) {
      calls.push([host, method]);
      if (options.failRead === host && method === "MQTT.GetConfig") throw Object.assign(new Error("failed"), { code: "ERR_CONNECTION" });
      if (method === "MQTT.GetConfig") return { data: { ...(current[host] || {}), user: "private", ssl_ca: "ca.pem", password: "secret" } };
      if (method === "MQTT.GetStatus") return { data: { connected: options.connected !== false } };
      throw Error(method);
    },
    async rpcPost(host, method, args) {
      calls.push([host, method, args]);
      assert.equal(method, "MQTT.SetConfig");
      assert.ok(!Object.keys(args.config).some((name) => ["user", "password", "ssl_ca"].includes(name)));
      Object.assign(current[host] ||= {}, args.config);
      return { data: { restart_required: options.restartRequired === true } };
    },
    async reboot(device) { calls.push([device.ip, "Shelly.Reboot"]); }
  };
  const runtime = { inventory, mqttGlobal: JSON.stringify(config), mqttOverrides: "{}", mqttTrustedBrokers: JSON.stringify(["broker.example:1883"]), client, operationCoordinator: new OperationCoordinator() };
  return { manager: new MqttManagement(runtime), runtime, client, current, calls };
}

test("prefix normalization, uniqueness, stable IDs and per-field override origins", () => {
  assert.equal(normalizeSlug("Küche Groß / Tür"), "kueche-gross-tuer");
  const rows = resolveFleet(devices, config, { "testunit-a1b2c3": { status_ntf: false } });
  assert.equal(rows[0].desired.topic_prefix, "shellies/kueche-licht-testunit-a1b2c3");
  assert.equal(rows[1].desired.topic_prefix, "shellies/kueche-licht-testunit-d4e5f6");
  assert.equal(rows[0].origins.topic_prefix, "automatic-unique");
  assert.equal(rows[0].origins.status_ntf, "device");
  assert.equal(rows[1].origins.status_ntf, "global");
  assert.equal(rows[0].desired.client_id, rows[0].id);
  const renamed = resolveFleet([{ ...devices[0], name: "Other" }], config, {});
  assert.equal(renamed[0].desired.client_id, devices[0].id);
  assert.equal(renamed[0].desired.topic_prefix, "shellies/other");
});

test("post-write read is explicitly read-only and never creates a write token", async () => {
  const { manager } = setup();
  const ids = [devices[0].id];
  const before = await manager.preview(ids);
  assert.ok(before.fingerprint);
  const after = await manager.preview(ids, { readOnly: true });
  assert.equal(after.fingerprint, null);
  assert.equal(after.canApply, false);
  assert.equal(after.rows[0].desired.server, "broker.example:1883");
  await assert.rejects(manager.apply({ ids, fingerprint: before.fingerprint, confirm: true, confirmBrokerChange: true }), { code: "ERR_MQTT_STALE" });
});

test("invalid host, reserved prefix, unsupported credential override, collisions fail closed", () => {
  assert.throws(() => hostPort("http://broker", 1883), { code: "ERR_MQTT_SERVER" });
  assert.throws(() => hostPort("user@broker", 1883), { code: "ERR_MQTT_SERVER" });
  assert.throws(() => hostPort("broker", 0), { code: "ERR_MQTT_PORT" });
  assert.throws(() => resolveFleet(devices, config, { [devices[0].id]: { password: "secret" } }), { code: "ERR_MQTT_FIELD" });
  assert.throws(() => resolveFleet(devices, config, { [devices[0].id]: { topic_prefix: "$SYS" } }), { code: "ERR_MQTT_PREFIX" });
  assert.throws(() => resolveFleet(devices, config, { [devices[0].id]: { topic_prefix: "same" }, [devices[1].id]: { topic_prefix: "same" } }), { code: "ERR_MQTT_COLLISION" });
  assert.deepEqual(Object.keys(visibleConfig({ user: "secret", password: "secret", ssl_ca: "ca.pem", enable: true })), ["enable"]);
});

test("preview is read-only; apply requires the same fresh single-use preview and explicit consent", async () => {
  const { manager, calls, current } = setup();
  const ids = [devices[0].id, devices[1].id];
  const preview = await manager.preview(ids);
  assert.equal(preview.rows[0].state, "different");
  assert.deepEqual(preview.rows[0].origins.topic_prefix, "automatic-unique");
  assert.ok(!JSON.stringify(preview).includes("secret"));
  assert.ok(calls.every(([, method]) => ["MQTT.GetConfig", "MQTT.GetStatus", "Sys.GetConfig", "Shelly.GetDeviceInfo"].includes(method)));
  await assert.rejects(manager.apply({ ids, fingerprint: preview.fingerprint }), { code: "ERR_MQTT_CONFIRM" });
  await assert.rejects(manager.apply({ ids: ids.slice().reverse(), fingerprint: preview.fingerprint, confirm: true, confirmBrokerChange: true }), { code: "ERR_MQTT_STALE" });
  const applied = await manager.apply({ ids, fingerprint: preview.fingerprint, confirm: true, confirmBrokerChange: true });
  assert.equal(applied.rows[0].state, "verified");
  assert.equal(applied.rows[1].state, "verified");
  assert.equal(current[devices[0].ip].client_id, devices[0].id);
  assert.ok(!calls.some(([, method]) => method === "Shelly.Reboot"));
  await assert.rejects(manager.apply({ ids, fingerprint: preview.fingerprint, confirm: true, confirmBrokerChange: true }), { code: "ERR_MQTT_STALE" });
  const again = await manager.preview([devices[0].id]);
  assert.equal(again.rows[0].state, "synchronized");
});

test("restart requirement is pending without approval; approved restart rechecks and verifies broker", async () => {
  const { manager, calls } = setup({ restartRequired: true, connected: false });
  const ids = [devices[0].id];
  const first = await manager.preview(ids);
  assert.equal((await manager.apply({ ids, fingerprint: first.fingerprint, confirm: true, confirmBrokerChange: true })).rows[0].state, "restart-required");
  assert.ok(!calls.some(([, method]) => method === "Shelly.Reboot"));
  const next = await manager.preview(ids);
  // SetConfig persisted the target config in the simulated device; there is no pending mutation now.
  assert.equal(next.rows[0].state, "broker-disconnected");
  assert.equal(next.rows[0].connected, false);
});

test("stale actual config blocks writes, read errors do not mutate, coordinator blocks overlap", async () => {
  const { manager, current, calls, runtime } = setup();
  const ids = [devices[0].id];
  const preview = await manager.preview(ids);
  current[devices[0].ip] = { enable: false };
  const changed = await manager.apply({ ids, fingerprint: preview.fingerprint, confirm: true, confirmBrokerChange: true });
  assert.equal(changed.rows[0].state, "error");
  assert.equal(changed.rows[0].code, "ERR_MQTT_STALE");
  assert.ok(!calls.some(([, method]) => method === "MQTT.SetConfig"));
  const plan = await manager.preview(ids);
  const lock = runtime.operationCoordinator.begin("maintenance", { action: "reboot" });
  await assert.rejects(manager.apply({ ids, fingerprint: plan.fingerprint, confirm: true, confirmBrokerChange: true }), { code: "ERR_BUSY" });
  runtime.operationCoordinator.end("maintenance", lock);
  const broken = setup({ failRead: devices[0].ip });
  const unavailable = await broken.manager.preview(ids);
  assert.equal(unavailable.rows[0].state, "read-error");
  assert.equal(unavailable.canApply, false);
  await assert.rejects(broken.manager.apply({ ids, fingerprint: unavailable.fingerprint, confirm: true, confirmBrokerChange: true }), { code: "ERR_MQTT_STALE" });
});

test("approved restart is performed once and actual configuration + broker are checked", async () => {
  const { manager, calls, current } = setup({ restartRequired: true });
  manager.wait = async () => {};
  const ids = [devices[0].id];
  const preview = await manager.preview(ids);
  const result = await manager.apply({ ids, fingerprint: preview.fingerprint, confirm: true, confirmBrokerChange: true, confirmReboot: true });
  assert.equal(result.rows[0].state, "verified");
  assert.equal(calls.filter(([, method]) => method === "Shelly.Reboot").length, 1);
  assert.equal(calls.filter(([, method]) => method === "MQTT.SetConfig").length, 1);
  assert.equal(current[devices[0].ip].server, "broker.example:1883");
});

test("unsupported Gen1, same prefix overrides, enable-without-broker and monitoring profile", async () => {
  const s = setup();
  s.runtime.mqttGlobal = JSON.stringify({ ...config, preset: "monitoring" });
  const mixed = await s.manager.preview([devices[0].id, devices[2].id]);
  assert.equal(mixed.rows[1].state, "unsupported");
  assert.equal(mixed.rows[1].reason, "ERR_MQTT_GEN1_MODEL_UNSUPPORTED");
  let result = await s.manager.preview([devices[0].id]);
  assert.equal(result.rows[0].desired.enable_control, false);
  assert.equal(result.rows[0].desired.enable_rpc, false);
  assert.equal(result.rows[0].desired.status_ntf, true);
  assert.throws(() => resolveFleet(devices, { ...config, host: "" }, {}), { code: "ERR_MQTT_SERVER" });
  assert.throws(() => resolveFleet(devices, config, { [devices[0].id]: { client_id: devices[1].id } }), { code: "ERR_MQTT_COLLISION" });
});
