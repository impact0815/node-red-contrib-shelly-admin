"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { CredentialResolver } = require("../lib/credential-resolver");
const { ShellyClient } = require("../lib/shelly-client");
const { ShellyAdminRuntime } = require("../lib/runtime");
const { executeDashboardRequest } = require("../lib/dashboard-request");

const GENERAL_TEST_SECRET = ["general", "fixture"].join("-");
const DEVICE_TEST_SECRET = ["specific", "fixture"].join("-");
const OTHER_TEST_SECRET = ["other", "fixture"].join("-");
const CHANGED_TEST_SECRET = ["updated", "general"].join("-");
const device = { id: "test-device-1", ip: "192.0.2.31", generation: 2 };
const other = { id: "test-device-2", ip: "192.0.2.32", generation: 2 };
function setup({ status = 401, fallbackStatus = 200, saveFails = false, named = false, protocol = "https" } = {}) {
  const secrets = { username: "admin", password: GENERAL_TEST_SECRET, credentialProfiles: JSON.stringify({ room: { password: DEVICE_TEST_SECRET }, inherited: { protocol: "https" } }), deviceAuthOverrides: JSON.stringify(named ? {} : { [device.id]: { username: "admin", password: DEVICE_TEST_SECRET } }) };
  const assignment = named ? { [device.id]: "room" } : {};
  const resolver = new CredentialResolver({ ...secrets, protocol, authOverrides: secrets.deviceAuthOverrides, deviceCredentials: assignment });
  const runtime = Object.create(ShellyAdminRuntime.prototype);
  const saved = [];
  const requests = [];
  runtime.ready = Promise.resolve();
  runtime.node = { id: "config-id-1", credentials: structuredClone(secrets) };
  runtime.authCredentials = runtime.node.credentials;
  runtime.credentialResolver = resolver;
  runtime.inventory = { find: (key) => [device, other].find((d) => d.id === key || d.ip === key) || null };
  runtime.RED = { nodes: { addCredentials: async (id, value) => {
    assert.equal(id, "config-id-1");
    if (saveFails) throw Error("simulated-storage-interruption");
    saved.push(structuredClone(value));
  } } };
  runtime.client = new ShellyClient({ credentialResolver: resolver, deviceLookup: (host) => runtime.inventory.find(host),
    onCredentialFallback: (...args) => runtime.reconcileCredentialFallback(...args),
    request: async (url, opt) => {
      requests.push({ url, username: opt.username, password: opt.password, method: opt.method, tls: opt.rejectUnauthorized });
      const code = opt.password === GENERAL_TEST_SECRET ? fallbackStatus : status;
      if (code !== 200) throw Object.assign(new Error("rejected fixture"), { statusCode: code, code: code === 401 ? "ERR_HTTP" : "ERR_DENIED" });
      return { data: { ok: true }, statusCode: 200 };
    } });
  return { runtime, resolver, requests, saved };
}

test("verified 401 fallback persists only the affected device credential, immediately used by control and after restart", async () => {
  const f = setup();
  const first = await f.runtime.client.get(device.ip, "/rpc/Sys.GetConfig"); // discovery address, no ID
  assert.equal(first.connection.credentialSource, "general-config-fallback");
  assert.equal(first.connection.credentialSync, "saved");
  assert.deepEqual(f.requests.map((r) => r.password), [DEVICE_TEST_SECRET, GENERAL_TEST_SECRET]);
  assert.equal(f.requests[0].url, f.requests[1].url);
  assert.equal(f.requests[0].method, f.requests[1].method);
  assert.equal(f.requests.every((r) => r.url.startsWith("https://") && r.tls === true), true);
  assert.equal(f.saved.length, 1);
  assert.equal(JSON.parse(f.saved[0].deviceAuthOverrides)[device.id].password, GENERAL_TEST_SECRET);
  assert.equal(JSON.parse(f.saved[0].credentialProfiles).room.password, DEVICE_TEST_SECRET);
  assert.equal(f.resolver.resolve(device).password, GENERAL_TEST_SECRET);
  assert.equal(f.resolver.resolve(other).password, GENERAL_TEST_SECRET);
  assert.equal(f.resolver.resolve(device.ip).password, GENERAL_TEST_SECRET);
  await executeDashboardRequest(f.runtime, { deviceId: device.id, kind: "switch", channel: 0, on: true });
  await f.runtime.client.get(device.ip, "/rpc/Sys.GetConfig", { device }); // maintenance/monitor
  assert.deepEqual(f.requests.slice(2).map((r) => r.password), [GENERAL_TEST_SECRET, GENERAL_TEST_SECRET]);
  assert.equal(f.saved.length, 1);
  const restarted = new CredentialResolver({ ...f.saved[0], authOverrides: f.saved[0].deviceAuthOverrides, protocol: "https", deviceCredentials: { [device.id]: "room" } });
  assert.equal(restarted.resolve(device).password, GENERAL_TEST_SECRET);
  assert.equal(restarted.resolve(other).password, GENERAL_TEST_SECRET);
  assert.doesNotMatch(JSON.stringify(first.connection), /general-fixture|specific-fixture|room/);
});

test("named profile fallback does not edit the named profile or unrelated device", async () => {
  const f = setup({ named: true });
  await f.runtime.client.rpc(device.ip, "Shelly.GetStatus", {}, { device });
  assert.equal(f.saved.length, 1);
  assert.equal(f.resolver.resolve(device).password, GENERAL_TEST_SECRET);
  assert.equal(f.resolver.resolve(other).password, GENERAL_TEST_SECRET);
  assert.equal(f.resolver.profiles.room.password, DEVICE_TEST_SECRET);
  assert.equal(f.requests.length, 2);
});

test("fallback rejects second 401 once; does not persist, retry or downgrade", async () => {
  const f = setup({ fallbackStatus: 401 });
  await assert.rejects(f.runtime.client.get(device.ip, "/rpc/Shelly.GetStatus"), { statusCode: 401 });
  assert.equal(f.requests.length, 2);
  assert.equal(f.requests.every((r) => r.url.startsWith("https://") && r.tls === true), true);
  assert.equal(f.saved.length, 0);
  assert.equal(f.resolver.resolve(device).password, DEVICE_TEST_SECRET);
});

test("only actual 401 retries; 403, timeouts, TLS errors and synthetic denied never fall back", async () => {
  for (const status of [403, 500]) {
    const f = setup({ status });
    await assert.rejects(f.runtime.client.get(device.ip, "/rpc/Shelly.GetStatus"));
    assert.equal(f.requests.length, 1);
    assert.equal(f.saved.length, 0);
  }
  for (const code of ["ETIMEDOUT", "ERR_TLS_CERT_ALTNAME_INVALID", "ERR_DENIED"]) {
    const f = setup();
    f.runtime.client.request = async (_url, options) => {
      f.requests.push({ password: options.password });
      throw Object.assign(new Error("failure"), { code });
    };
    await assert.rejects(f.runtime.client.get(device.ip, "/rpc/Shelly.GetStatus"), { code });
    assert.equal(f.requests.length, 1);
    assert.equal(f.saved.length, 0);
  }
});

test("failed encrypted storage write leaves all runtime and persistent credentials unchanged", async () => {
  const f = setup({ saveFails: true });
  await assert.rejects(f.runtime.client.get(device.ip, "/rpc/Shelly.GetStatus"), { code: "ERR_AUTH_CREDENTIAL_STORE" });
  assert.equal(f.requests.length, 2);
  assert.equal(f.saved.length, 0);
  assert.equal(f.resolver.resolve(device).password, DEVICE_TEST_SECRET);
  assert.equal(JSON.parse(f.runtime.node.credentials.deviceAuthOverrides)[device.id].password, DEVICE_TEST_SECRET);
});

test("partial authentication success updates only successful devices", async () => {
  const f = setup();
  // Force the second device's individually assigned credential to be wrong too.
  f.resolver.authOverrides[other.id] = { username: "admin", password: OTHER_TEST_SECRET };
  f.runtime.authCredentials.deviceAuthOverrides = JSON.stringify(f.resolver.authOverrides);
  f.runtime.client.request = async (url, opt) => {
    f.requests.push({ url, password: opt.password });
    const fail = new URL(url).hostname === other.ip;
    if (fail || opt.password !== GENERAL_TEST_SECRET) throw Object.assign(new Error("401"), { statusCode: 401 });
    return { data: {}, statusCode: 200 };
  };
  const outcome = await Promise.allSettled([
    f.runtime.client.get(device.ip, "/rpc/Shelly.GetStatus"),
    f.runtime.client.get(other.ip, "/rpc/Shelly.GetStatus")
  ]);
  assert.deepEqual(outcome.map((r) => r.status), ["fulfilled", "rejected"]);
  assert.equal(f.saved.length, 1);
  assert.equal(f.resolver.resolve(device).password, GENERAL_TEST_SECRET);
  assert.equal(f.resolver.resolve(other).password, OTHER_TEST_SECRET);
});

test("explicit authOverride for rotate and verify never tries general config", async () => {
  const f = setup();
  await assert.rejects(f.runtime.client.get(device.ip, "/rpc/Sys.GetConfig", { device, authOverride: { username: "admin", password: OTHER_TEST_SECRET } }), { statusCode: 401 });
  assert.equal(f.requests.length, 1);
  assert.equal(f.saved.length, 0);
});

test("device-auth dry-run/write probes explicitly disable automatic credential fallback", async () => {
  const f = setup();
  await assert.rejects(f.runtime.client.get(device.ip, "/rpc/Shelly.GetDeviceInfo", { device, disableCredentialFallback: true }), { statusCode: 401 });
  assert.equal(f.requests.length, 1);
  assert.equal(f.saved.length, 0);
});

test("inherited named profile refreshes with general password only after secure commit", async () => {
  const f = setup({ named: true });
  assert.equal(f.resolver.profiles.inherited.password, GENERAL_TEST_SECRET);
  await f.runtime.saveAuthCredentials((old) => ({ ...old, password: CHANGED_TEST_SECRET }));
  assert.equal(f.resolver.defaultProfile.password, CHANGED_TEST_SECRET);
  assert.equal(f.resolver.profiles.inherited.password, CHANGED_TEST_SECRET);
  assert.equal(f.resolver.profiles.room.password, DEVICE_TEST_SECRET);
});

test("no credential fallback for same password or empty general password", async () => {
  for (const password of [DEVICE_TEST_SECRET, ""]) {
    const f = setup();
    f.resolver.setDefaultPassword(password);
    f.runtime.authCredentials.password = password;
    await assert.rejects(f.runtime.client.get(device.ip, "/rpc/Shelly.GetStatus"), { statusCode: 401 });
    assert.equal(f.requests.length, 1);
    assert.equal(f.saved.length, 0);
  }
});

test("serialized concurrent fallback saves preserve per-device changes without overwriting siblings", async () => {
  const f = setup();
  f.resolver.authOverrides[other.id] = { username: "admin", password: DEVICE_TEST_SECRET };
  f.runtime.authCredentials.deviceAuthOverrides = JSON.stringify(f.resolver.authOverrides);
  await Promise.all([
    f.runtime.client.get(device.ip, "/rpc/Sys.GetConfig"),
    f.runtime.client.get(other.ip, "/rpc/Sys.GetConfig")
  ]);
  assert.equal(f.saved.length, 2);
  assert.equal(f.resolver.resolve(device).password, GENERAL_TEST_SECRET);
  assert.equal(f.resolver.resolve(other).password, GENERAL_TEST_SECRET);
  assert.equal(Object.keys(JSON.parse(f.runtime.authCredentials.deviceAuthOverrides)).length, 2);
});
