"use strict";

const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { executeDashboardRequest } = require("../lib/dashboard-request");
const { HttpError, decodeJsonResponse, digestHeader, selectChallenge } = require("../lib/http-client");
const { ShellyClient } = require("../lib/shelly-client");

async function authenticatedServer(responses, options = {}) {
  const requests = [];
  const server = http.createServer((request, response) => {
    requests.push({ url: request.url, authorization: request.headers.authorization || null });
    const accepted = typeof options.acceptAuthorization === "function"
      ? options.acceptAuthorization(request.headers.authorization || "")
      : Boolean(request.headers.authorization);
    if (!accepted) {
      response.statusCode = 401;
      response.setHeader("www-authenticate", options.challenge || 'Digest realm="shelly", nonce="abc123", qop="auth", algorithm=MD5');
      response.setHeader("content-type", "text/plain");
      response.end("Authentication required");
      return;
    }
    const body = responses[request.url];
    if (body === undefined) {
      response.statusCode = 404;
      response.end("missing");
      return;
    }
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, requests };
}

function runtimeFor(port) {
  return {
    ready: Promise.resolve(),
    inventory: { find() { return null; } },
    client: new ShellyClient({ username: "admin", password: "secret", port })
  };
}

test("a non-JSON 401 is classified before JSON decoding", () => {
  assert.throws(
    () => decodeJsonResponse(new URL("http://192.0.2.10/status"), { statusCode: 401, text: "Authentication required", headers: {}, latencyMs: 1 }),
    (error) => error instanceof HttpError && error.statusCode === 401 && error.code === "ERR_HTTP" && error.responseBody === "Authentication required"
  );
});

test("Gen1 dashboard status and switch requests reuse authenticated ShellyClient transport", async (t) => {
  const fixture = await authenticatedServer({
    "/status": { relays: [{ ison: true }], meters: [{ power: 12.3 }] },
    "/relay/0?turn=off": { ison: false }
  });
  t.after(() => fixture.server.close());
  const runtime = runtimeFor(fixture.server.address().port);
  const device = { id: "gen1", ip: "127.0.0.1", generation: 1 };
  const status = await executeDashboardRequest(runtime, { kind: "status", deviceId: device.id, device });
  const switched = await executeDashboardRequest(runtime, { kind: "switch", deviceId: device.id, device, channel: 0, on: false });
  assert.equal(status.payload.relays[0].ison, true);
  assert.equal(switched.payload.ison, false);
  assert.ok(fixture.requests.filter((item) => item.url === "/status").some((item) => /^Digest /.test(item.authorization || "")));
  assert.ok(fixture.requests.filter((item) => item.url === "/relay/0?turn=off").some((item) => /^Digest /.test(item.authorization || "")));
});

test("Gen2+ dashboard status, config and switch requests reuse authenticated ShellyClient transport", async (t) => {
  const fixture = await authenticatedServer({
    "/rpc/Shelly.GetStatus": { "switch:0": { output: true, apower: 7.4 } },
    "/rpc/Shelly.GetConfig": { "switch:0": { name: "Desk" } },
    "/rpc/Switch.Set?id=0&on=false": { was_on: true }
  });
  t.after(() => fixture.server.close());
  const runtime = runtimeFor(fixture.server.address().port);
  const device = { id: "gen2", ip: "127.0.0.1", generation: 2 };
  const status = await executeDashboardRequest(runtime, { kind: "status", deviceId: device.id, device });
  const config = await executeDashboardRequest(runtime, { kind: "config", deviceId: device.id, device });
  const switched = await executeDashboardRequest(runtime, { kind: "switch", deviceId: device.id, device, channel: 0, on: false });
  assert.equal(status.payload["switch:0"].output, true);
  assert.equal(config.payload["switch:0"].name, "Desk");
  assert.equal(switched.payload.was_on, true);
  for (const url of ["/rpc/Shelly.GetStatus", "/rpc/Shelly.GetConfig", "/rpc/Switch.Set?id=0&on=false"]) {
    assert.ok(fixture.requests.filter((item) => item.url === url).some((item) => /^Digest /.test(item.authorization || "")), url);
  }
});

test('Basic realm="Shelly" is handled case-insensitively for authenticated Gen1 and Gen2+ status', async (t) => {
  const expected = Buffer.from("admin:secret").toString("base64");
  const fixture = await authenticatedServer({
    "/status": { relays: [{ ison: true }] },
    "/rpc/Shelly.GetStatus": { "switch:0": { output: true, apower: 6.2 } }
  }, {
    challenge: 'bAsIc realm="Shelly"',
    acceptAuthorization(value) { return value === `Basic ${expected}`; }
  });
  t.after(() => fixture.server.close());
  const runtime = runtimeFor(fixture.server.address().port);
  const gen1 = await executeDashboardRequest(runtime, {
    kind: "status", deviceId: "gen1-basic", device: { id: "gen1-basic", ip: "127.0.0.1", generation: 1 }
  });
  const gen2 = await executeDashboardRequest(runtime, {
    kind: "status", deviceId: "gen2-basic", device: { id: "gen2-basic", ip: "127.0.0.1", generation: 2 }
  });
  assert.equal(gen1.payload.relays[0].ison, true);
  assert.equal(gen2.payload["switch:0"].output, true);
  assert.ok(fixture.requests.some((item) => /^Basic /.test(item.authorization || "")));
  assert.equal(fixture.requests.some((item) => /^Digest /.test(item.authorization || "")), false);
});

test("multiple WWW-Authenticate challenges select a supported safe scheme", async (t) => {
  const expected = Buffer.from("admin:secret").toString("base64");
  const fixture = await authenticatedServer({ "/status": { relays: [{ ison: false }] } }, {
    challenge: ['Bearer realm="cloud"', 'Basic realm="Shelly"'],
    acceptAuthorization(value) { return value === `Basic ${expected}`; }
  });
  t.after(() => fixture.server.close());
  const runtime = runtimeFor(fixture.server.address().port);
  const result = await executeDashboardRequest(runtime, {
    kind: "status", deviceId: "multi", device: { id: "multi", ip: "127.0.0.1", generation: 1 }
  });
  assert.equal(result.payload.relays[0].ison, false);
  assert.ok(fixture.requests.some((item) => /^Basic /.test(item.authorization || "")));
});

test("a valid Basic challenge remains usable beside a malformed Digest challenge", () => {
  const challenge = selectChallenge('Digest realm="Shelly", Basic realm="Shelly"');
  assert.equal(challenge.scheme, "basic");
  assert.equal(challenge.params.realm, "Shelly");
});

test("malformed Digest and unknown authentication challenges fail clearly without credential disclosure", () => {
  assert.throws(
    () => selectChallenge('Digest realm="Shelly"'),
    (error) => error.code === "ERR_MALFORMED_AUTH_CHALLENGE"
      && error.statusCode === 401
      && !/secret|authorization/i.test(error.message)
  );
  assert.throws(
    () => selectChallenge('Bearer token="sensitive-challenge-value"'),
    (error) => error.code === "ERR_UNSUPPORTED_AUTH_SCHEME"
      && /Bearer/.test(error.message)
      && !/sensitive-challenge-value|secret|authorization/i.test(error.message)
  );
});

test("Digest authorization rejects non-Digest challenges before parsing", () => {
  assert.throws(
    () => digestHeader({ scheme: "basic", params: { realm: "Shelly" } }, "GET", new URL("http://192.0.2.10/status"), "admin", "secret"),
    (error) => error.code === "ERR_AUTH_SCHEME_MISMATCH" && !/secret|YWRtaW46c2VjcmV0/i.test(error.message)
  );
});

test("supplied dashboards use the authenticated request node and retain success error clearing", () => {
  for (const file of ["06-fleet-dashboard-flowfuse.json", "08-dashboard-safe-change-tls.json"]) {
    const flow = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "examples", file), "utf8"));
    const request = flow.find((node) => node.id === "4cc67f7659a165c4");
    const poll = flow.find((node) => node.name === "Schaltzustand abfragen");
    const accept = flow.find((node) => node.name === "Schaltzustand übernehmen");
    assert.equal(request.type, "shelly-admin-request");
    assert.match(request.name, /authentifiziert/);
    assert.match(poll.func, /ip: d\.ip/);
    assert.match(accept.func, /dev\.channelsError = null/);
  }
});

test("a successful authenticated status response replaces cached channels and clears the old auth error", () => {
  const flowJson = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "examples", "08-dashboard-safe-change-tls.json"), "utf8"));
  const accept = flowJson.find((node) => node.name === "Schaltzustand übernehmen");
  const model = {
    devices: {
      gen2: {
        id: "gen2",
        name: "Synthetic plug",
        channels: [{ id: 0, output: false, power: 0 }],
        channelsAt: "2026-11-30T10:00:00.000Z",
        channelsError: "Gerät verlangt Anmeldung (Passwort)"
      }
    }
  };
  const stores = new Map([["file:shellyDash", model]]);
  const flow = {
    get(key, store) { return stores.get(`${store || "memory"}:${key}`); },
    set(key, value, store) { stores.set(`${store || "memory"}:${key}`, value); }
  };
  const node = { status() {} };
  const run = new Function("msg", "flow", "node", accept.func);
  run({
    deviceId: "gen2",
    gen: 2,
    kind: "status",
    statusCode: 200,
    payload: { "switch:0": { output: true, apower: 8.6, voltage: 230, current: 0.04, aenergy: { total: 123 } } }
  }, flow, node);
  const updated = stores.get("file:shellyDash").devices.gen2;
  assert.equal(updated.channelsError, null);
  assert.equal(updated.channels[0].output, true);
  assert.equal(updated.channels[0].power, 8.6);
  assert.ok(Date.parse(updated.channelsAt) > Date.parse("2026-11-30T10:00:00.000Z"));
});
