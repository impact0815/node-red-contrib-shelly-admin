"use strict";

const assert = require("node:assert/strict");
const http = require("node:http");
const test = require("node:test");
const { ShellyClient } = require("../lib/shelly-client");

async function mockServer(responses) {
  const server = http.createServer((request, response) => {
    const body = responses[request.url];
    response.setHeader("content-type", "application/json");
    if (body === undefined) {
      response.statusCode = 404;
      response.end(JSON.stringify({ error: "missing" }));
      return;
    }
    response.end(JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

test("normalizes a Gen2+ device and health data", async (t) => {
  const responses = {
    "/shelly": { id: "shellyplus1pm-aabb", mac: "AABBCCDDEEFF", gen: 2, model: "SNSW-001P16EU", app: "Plus1PM", ver: "1.4.4" },
    "/rpc/Shelly.GetDeviceInfo": { id: "shellyplus1pm-aabb", mac: "AABBCCDDEEFF", gen: 2, model: "SNSW-001P16EU", app: "Plus1PM", ver: "1.4.4" },
    "/rpc/Shelly.GetStatus": {
      sys: { uptime: 1234, ram_size: 262144, ram_free: 131072, available_updates: { stable: { version: "1.5.0" } } },
      "wifi:0": { rssi: -61 },
      "switch:0": { temperature: { tC: 51.5 }, apower: 42.2, voltage: 231.1, current: 0.19, aenergy: { total: 1200 } }
    }
  };
  const server = await mockServer(responses);
  t.after(() => server.close());
  const client = new ShellyClient({ port: server.address().port });
  const device = await client.probe("127.0.0.1");
  assert.equal(device.generation, 2);
  assert.equal(device.type, "switch");
  assert.equal(device.health.temperatureC, 51.5);
  assert.equal(device.health.rssi, -61);
  assert.equal(device.health.powerW, 42.2);
  assert.deepEqual(device.capabilities.switches, [0]);
  assert.equal(device.firmware.available.stable, "1.5.0");
});

test("normalizes a Gen1 device and model code", async (t) => {
  const responses = {
    "/shelly": { type: "SHSW-PM", mac: "112233445566", fw: "20230913" },
    "/settings": { device: { type: "SHSW-PM", mac: "112233445566" }, mode: "relay" },
    "/status": { uptime: 500, ram_total: 50000, ram_free: 25000, wifi_sta: { rssi: -72 }, temperature: 48.2, relays: [{ ison: true }], meters: [{ power: 20, voltage: 230 }], update: { has_update: true, new_version: "v2", old_version: "v1" } }
  };
  const server = await mockServer(responses);
  t.after(() => server.close());
  const client = new ShellyClient({ port: server.address().port });
  const device = await client.probe("127.0.0.1");
  assert.equal(device.generation, 1);
  assert.equal(device.model, "Shelly 1PM");
  assert.equal(device.type, "switch");
  assert.equal(device.health.powerW, 20);
  assert.equal(device.firmware.available.hasUpdate, true);
});

test("passes the configured timeout to a Gen2 firmware check", async () => {
  let observedOptions;
  const client = new ShellyClient({
    request: async (_url, options) => {
      observedOptions = options;
      return { data: { stable: { version: "1.5.0" } } };
    }
  });
  const result = await client.checkForUpdate({ id: "device", ip: "192.0.2.1", generation: 2 }, { timeoutMs: 4321 });
  assert.equal(observedOptions.timeoutMs, 4321);
  assert.equal(result.available.stable, "1.5.0");
});

test("rpcPost sends Shelly RPC parameters as an exact JSON POST body", async () => {
  let observed;
  const client = new ShellyClient({
    request: async (url, options) => {
      observed = { url, options };
      return { data: { len: 4, restart_required: false } };
    }
  });
  const params = { data: "A+\nB", append: false };
  const response = await client.rpcPost("192.0.2.42", "Shelly.PutHTTPServerCert", params, { timeoutMs: 4321 });
  assert.equal(new URL(observed.url).pathname, "/rpc/Shelly.PutHTTPServerCert");
  assert.equal(new URL(observed.url).search, "");
  assert.equal(observed.options.method, "POST");
  assert.deepEqual(observed.options.body, params);
  assert.equal(observed.options.timeoutMs, 4321);
  assert.equal(response.data.len, 4);
});

test("passes 5000 ms unchanged to every Gen1 firmware-check request", async () => {
  const requests = [];
  const client = new ShellyClient({
    request: async (url, options) => {
      requests.push({ path: new URL(url).pathname, timeoutMs: options.timeoutMs });
      return new URL(url).pathname === "/status"
        ? { data: { update: { has_update: false, old_version: "1.0.0" } } }
        : { data: { status: "ok" } };
    }
  });

  await client.checkForUpdate({ id: "device", ip: "192.0.2.2", generation: 1 }, { timeoutMs: 5000 });

  assert.deepEqual(requests, [
    { path: "/ota/check", timeoutMs: 5000 },
    { path: "/status", timeoutMs: 5000 }
  ]);
});

test("automatic protocol mode never downgrades after a TLS verification failure", async () => {
  const urls = [];
  const error = Object.assign(new Error("certificate name mismatch"), { code: "ERR_TLS_CERT_ALTNAME_INVALID" });
  const client = new ShellyClient({
    credentialResolver: { resolve: () => ({ protocol: "auto", tls: { rejectUnauthorized: true }, maxRetries: 0, retryBaseMs: 0 }) },
    request: async (url) => { urls.push(url); throw error; }
  });

  await assert.rejects(() => client.get("192.0.2.44", "/shelly"), { code: "ERR_TLS_CERT_ALTNAME_INVALID" });
  assert.deepEqual(urls.map((url) => new URL(url).protocol), ["https:"]);
});

test("automatic protocol mode records a reachability-only HTTPS downgrade", async () => {
  const urls = [];
  const client = new ShellyClient({
    credentialResolver: { resolve: () => ({ protocol: "auto", tls: { rejectUnauthorized: true }, maxRetries: 0, retryBaseMs: 0 }) },
    request: async (url) => {
      urls.push(url);
      if (new URL(url).protocol === "https:") throw Object.assign(new Error("listener unavailable"), { code: "ECONNREFUSED" });
      return { data: { ok: true } };
    }
  });

  const response = await client.get("192.0.2.45", "/shelly");
  assert.deepEqual(urls.map((url) => new URL(url).protocol), ["https:", "http:"]);
  assert.equal(response.connection.protocol, "http");
  assert.equal(response.connection.downgradedFromHttps, true);
  assert.equal(response.connection.downgradeReason, "ECONNREFUSED");
});
