"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { canonicalTarget, parseTrustedBrokers, isTrustedBroker } = require("../lib/mqtt-broker-trust");
const { MqttManagement } = require("../lib/mqtt-management");
const { Inventory } = require("../lib/inventory");
const { OperationCoordinator } = require("../lib/operation-coordinator");

test("no broker trusted by default; exact host and port only", () => {
  assert.deepEqual(parseTrustedBrokers("[]"), []);
  assert.equal(isTrustedBroker("broker.example:1883", "[]"), false);
  assert.equal(isTrustedBroker("broker.example:1883", '["broker.example:1883"]'), true);
  assert.equal(isTrustedBroker("broker.example:8883", '["broker.example:1883"]'), false);
  assert.equal(isTrustedBroker("203.0.113.10:1883", '["broker.example:1883"]'), false);
  assert.equal(canonicalTarget("https://broker.example:1883"), null);
  assert.deepEqual(parseTrustedBrokers('["BROKER.EXAMPLE:1883","broker.example:1883","bad/path:1"]'), ["broker.example:1883"]);
});
test("read remains available, write token denied until explicit broker approval", async () => {
  const inventory = new Inventory();
  inventory.upsert({ id: "shellyplus-test", ip: "192.0.2.9", generation: 2, name: "Test" });
  const runtime = {
    inventory, mqttGlobal: JSON.stringify({ host: "broker.example", port: 1883, preset: "standard", syntax: "name" }),
    mqttOverrides: "{}", mqttTrustedBrokers: "[]", operationCoordinator: new OperationCoordinator(),
    client: { async rpc(_ip, method) { return { data: method === "MQTT.GetStatus" ? { connected: false } : { enable: false, server: "old.example:1883" } }; } }
  };
  const mgr = new MqttManagement(runtime);
  const blocked = await mgr.preview(["shellyplus-test"]);
  assert.equal(blocked.canApply, false);
  assert.equal(blocked.fingerprint, null);
  assert.equal(blocked.brokerTrustRequired, true);
  assert.equal(blocked.rows[0].actual.server, "old.example:1883");
  runtime.mqttTrustedBrokers = '["broker.example:1883"]';
  const allowed = await mgr.preview(["shellyplus-test"]);
  assert.equal(allowed.canApply, true);
  assert.ok(allowed.fingerprint);
  runtime.mqttTrustedBrokers = "[]";
  // Trust revoked after the preview: the apply-time re-check must refuse the write.
  const applied = await mgr.apply({ ids: ["shellyplus-test"], fingerprint: allowed.fingerprint, confirm: true, confirmBrokerChange: true });
  assert.equal(applied.rows[0].code, "ERR_MQTT_BROKER_NOT_TRUSTED");
});
