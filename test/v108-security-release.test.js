"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { CredentialResolver } = require("../lib/credential-resolver");
const { ShellyClient } = require("../lib/shelly-client");
const { deviceFrom, executeDashboardRequest, dashboardRequestError } = require("../lib/dashboard-request");

const fixtureSecret = ["super", "secret", "fixture"].join("-");
const privateProfile = ["private", "room", "fixture"].join("-");
const saved = { id: "shelly-trusted", ip: "192.0.2.10", generation: 2 };
const other = { id: "shelly-other", ip: "192.0.2.20", generation: 2 };

function fixture() {
  const resolver = new CredentialResolver({
    password: ["default", "fixture"].join("-"),
    protocol: "https",
    credentialProfiles: { [privateProfile]: { password: fixtureSecret } },
    deviceCredentials: { [saved.id]: privateProfile }
  });
  const attempts = [];
  const inventory = { find: (key) => [saved, other].find((item) => item.id === key || item.ip === key) || null };
  const client = new ShellyClient({ credentialResolver: resolver, deviceLookup: inventory.find,
    request: async (url, options) => {
      attempts.push({ url, password: options.password });
      return { data: { ok: true }, statusCode: 200 };
    } });
  return { runtime: { ready: Promise.resolve(), inventory, client, credentialResolver: resolver }, attempts };
}

test("unverified destination cannot reuse a known device's credential through message ID", async () => {
  const { runtime, attempts } = fixture();
  await assert.rejects(executeDashboardRequest(runtime, {
    deviceId: saved.id, ip: "192.0.2.99", device: { id: saved.id, ip: "192.0.2.99" }
  }), { code: "ERR_DEVICE_IDENTITY" });
  assert.equal(attempts.length, 0);

  await runtime.client.get("192.0.2.99", "/rpc/Shelly.GetStatus", { device: saved });
  assert.equal(attempts[0].password, "default-fixture");
  assert.equal(attempts[0].url, "https://192.0.2.99/rpc/Shelly.GetStatus");
});

test("a user-provided device identity never overrides inventory identity or its generation", async () => {
  const { runtime, attempts } = fixture();
  await executeDashboardRequest(runtime, { deviceId: saved.id, ip: saved.ip, device: { ip: saved.ip, generation: 1 } });
  assert.equal(attempts[0].password, fixtureSecret);
  assert.match(attempts[0].url, /\/rpc\/Shelly\.GetStatus$/);
  assert.equal(deviceFrom(runtime, { deviceId: saved.id }).id, saved.id);
  await assert.rejects(executeDashboardRequest(runtime, { deviceId: saved.id, device: { id: other.id, ip: saved.ip } }), { code: "ERR_DEVICE_IDENTITY" });
  await assert.rejects(executeDashboardRequest(runtime, { deviceId: "fake-id", ip: saved.ip }), { code: "ERR_DEVICE_IDENTITY" });
});

test("public credential views and network metadata never expose profile identifiers", async () => {
  const { runtime } = fixture();
  const summary = runtime.credentialResolver.publicSummary();
  assert.equal(summary.profileCount, 1);
  assert.equal(Object.hasOwn(summary, "profiles"), false);
  const result = await executeDashboardRequest(runtime, { deviceId: saved.id, kind: "status" });
  assert.equal(result.shellyConnection.credentialSource, "configured-profile");
  for (const value of [summary, result.shellyConnection]) {
    assert.doesNotMatch(JSON.stringify(value), /private-room-fixture|super-secret-fixture/);
    assert.equal(Object.hasOwn(value, "credentialRef"), false);
  }
});

test("successful and failed dashboard requests drop untrusted inputs, HTTP echo and error details", async () => {
  const { runtime } = fixture();
  const msg = { _msgid: "abcdef123", deviceId: saved.id, kind: "status", password: fixtureSecret, payload: { password: fixtureSecret }, topic: fixtureSecret };
  const result = await executeDashboardRequest(runtime, msg);
  assert.equal(result._msgid, "abcdef123");
  assert.equal(result.deviceId, saved.id);
  assert.equal(result.payload.ok, true);
  assert.equal(Object.hasOwn(result, "password"), false);
  assert.equal(Object.hasOwn(result, "topic"), false);
  const response = dashboardRequestError(msg, Object.assign(new Error(fixtureSecret), {
    statusCode: 401, responseBody: { password: fixtureSecret }, details: { password: fixtureSecret }
  }));
  assert.equal(response.statusCode, 401);
  assert.equal(response.payload, null);
  assert.equal(response.error.message, "Authentication failed.");
  assert.doesNotMatch(JSON.stringify(response), /super-secret-fixture/);
});