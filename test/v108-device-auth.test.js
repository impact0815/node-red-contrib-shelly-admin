"use strict";
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const EventEmitter = require("node:events");
const fs = require("node:fs");
const https = require("node:https");
const path = require("node:path");
const test = require("node:test");
const { ShellyClient } = require("../lib/shelly-client");
const { CredentialResolver } = require("../lib/credential-resolver");
const { runDeviceAuth, REMOVE_ALL_PHRASE } = require("../lib/device-auth-service");
const { ShellyAdminRuntime } = require("../lib/runtime");
const { caCertificatePem, certificatePem, privateKeyPem } = require("./tls-test-material");

function device(gen, index = 1) { return { id: `shellyplus-${index}`, ip: `192.0.2.${index}`, generation: gen }; }
function fixture(devices, { initial = false, protocol = "https", fail = null } = {}) {
  const states = new Map(devices.map((d) => [d.id, initial]));
  const records = [];
  const passwords = new Map();
  const resolver = new CredentialResolver({ username: "admin", password: String("fixture-old"), protocol });
  const client = new ShellyClient({ credentialResolver: resolver, request: async (url, opt) => {
    const u = new URL(url), d = devices.find((x) => x.ip === u.hostname), key = d.id;
    records.push({ path: u.pathname, method: opt.method, protocol: u.protocol, body: opt.body, password: opt.password });
    if (fail === d.id && u.pathname.includes("SetAuth")) throw new Error(`bad secret=${String(opt.password)}`);
    if (u.pathname === "/shelly") return { data: { auth: states.get(key), gen: d.generation }, connection: { protocol: u.protocol.slice(0, -1) } };
    if (u.pathname === "/rpc/Shelly.GetDeviceInfo") return { data: { auth_en: states.get(key), id: key }, connection: { protocol: u.protocol.slice(0, -1) } };
    if (["/rpc/Sys.GetConfig", "/settings"].includes(u.pathname)) {
      if (states.get(key) && opt.password !== passwords.get(key) && !(opt.password === "fixture-old" && passwords.get(key) === undefined)) throw Object.assign(new Error("unauthorized"), { code: "ERR_DENIED" });
      if (states.get(key) && opt.password === "") throw Object.assign(new Error("unauthorized"), { code: "ERR_DENIED" });
      return { data: {} };
    }
    if (u.pathname === "/settings/login") {
      const params = new URLSearchParams(opt.body); states.set(key, params.get("enabled") === "true");
      passwords.set(key, params.get("password") || "");return { data: { enabled: states.get(key) } };
    }
    if (u.pathname === "/rpc/Shelly.SetAuth") {
      const expected = crypto.createHash("sha256").update(`admin:${key}:fixture-new`).digest("hex");
      assert.equal(opt.body.realm, key); assert.equal(opt.body.user, "admin");
      if (opt.body.ha1 !== null) assert.equal(opt.body.ha1, expected);
      states.set(key, opt.body.ha1 !== null); passwords.set(key, opt.body.ha1 === null ? "" : "fixture-new");
      return { data: null };
    }
    throw new Error(`Unexpected route ${u.pathname}`);
  } });
  return { states, records, passwords, client, resolver, inventory: { list: () => devices } };
}
const opts = (f, action, overrides = {}) => ({ ...f, action, selectors: f.inventory.list().map((d) => d.id), password: String("fixture-new"), dryRun: true, ...overrides });

// Exercise the real runtime's existing per-device persistence and the new
// optional final config commit, without replacing the proven auth algorithm.
function syncRuntime(f, addCredentials) {
  const runtime = Object.create(ShellyAdminRuntime.prototype);
  runtime.ready = Promise.resolve();
  runtime.client = f.client;
  runtime.inventory = f.inventory;
  runtime.node = { id: "fixed-config-id", credentials: { username: "admin", password: String("fixture-old"), credentialProfiles: '{"garage":{"password":"other-secret"}}' } };
  runtime.authCredentials = runtime.node.credentials;
  runtime.credentialResolver = f.resolver;
  runtime.RED = { nodes: { addCredentials } };
  runtime.operationCoordinator = { begin: () => "token", end: () => {} };
  return runtime;
}

test("Rotate all: optional config sync only after complete verified secure saves, preserving profiles and IDs", async () => {
  const f = fixture([device(2, 1), device(3, 2), device(4, 3)], { initial: true });
  const writes = [];
  const runtime = syncRuntime(f, (id, credentials) => { writes.push({ id, credentials: structuredClone(credentials) }); });
  const result = await runtime.manageDeviceAuth({ action: "auth-rotate", selectors: [], allowAll: true, dryRun: false, confirm: true, updateConfigPassword: true, password: String("fixture-new") });
  assert.equal(result.summary.updated, 3);
  assert.deepEqual(result.configPasswordSync, { requested: true, state: "updated" });
  assert.equal(writes.length, 4); // three verified device overrides, then one config default
  assert.ok(writes.slice(0, 3).every((write) => write.credentials.password === "fixture-old"));
  assert.equal(writes[3].credentials.password, "fixture-new");
  assert.equal(writes[3].credentials.credentialProfiles, '{"garage":{"password":"other-secret"}}');
  assert.equal(writes[3].id, "fixed-config-id");
  assert.deepEqual(Object.keys(JSON.parse(writes[3].credentials.deviceAuthOverrides)).sort(), f.inventory.list().map((device) => device.id).sort());
  assert.equal(runtime.credentialResolver.defaultProfile.password, "fixture-new");
  assert.doesNotMatch(JSON.stringify(result), /fixture-new|fixture-old|other-secret/);
});

test("Rotate all partial failure retains old general password and old credential for failing device", async () => {
  const f = fixture([device(2, 1), device(2, 2)], { initial: true, fail: "shellyplus-2" });
  const writes = [];
  const runtime = syncRuntime(f, (_id, credentials) => { writes.push(structuredClone(credentials)); });
  const result = await runtime.manageDeviceAuth({ action: "auth-rotate", selectors: [], allowAll: true, dryRun: false, confirm: true, updateConfigPassword: true, password: String("fixture-new") });
  assert.equal(result.summary.updated, 1);
  assert.equal(result.summary.failed, 1);
  assert.equal(result.configPasswordSync.state, "withheld");
  assert.equal(result.state, "completed-with-issues");
  assert.equal(writes.length, 1);
  assert.equal(runtime.authCredentials.password, "fixture-old");
  assert.equal(runtime.credentialResolver.defaultProfile.password, "fixture-old");
  assert.equal(JSON.parse(runtime.authCredentials.deviceAuthOverrides)["shellyplus-1"].password, "fixture-new");
  assert.equal(JSON.parse(runtime.authCredentials.deviceAuthOverrides)["shellyplus-2"], undefined);
  assert.doesNotMatch(JSON.stringify(result), /fixture-new|fixture-old/);
});

test("Config sync defaults off and is withheld for dry run, skip, subset and failed secure final commit", async () => {
  const all = { action: "auth-rotate", selectors: [], allowAll: true, password: String("fixture-new"), confirm: true };
  for (const settings of [{}, { dryRun: true, updateConfigPassword: true }]) {
    const f = fixture([device(2)], { initial: true });
    const writes = [];
    const runtime = syncRuntime(f, (_id, credentials) => { writes.push(structuredClone(credentials)); });
    const result = await runtime.manageDeviceAuth({ ...all, dryRun: false, ...settings });
    assert.equal(result.configPasswordSync.state, settings.updateConfigPassword ? "dry-run" : "not-requested");
    assert.equal(writes.length, settings.dryRun ? 0 : 1);
    assert.equal(runtime.authCredentials.password, "fixture-old");
  }
  for (const improper of [{ action: "auth-set" }, { selectors: ["shellyplus-1"] }, { allowAll: false }]) {
    const f = fixture([device(2)], { initial: true });
    const runtime = syncRuntime(f, () => { throw new Error("must not save"); });
    await assert.rejects(() => runtime.manageDeviceAuth({ ...all, dryRun: false, updateConfigPassword: true, ...improper }), { code: "ERR_AUTH_CONFIG_SCOPE" });
    assert.equal(f.records.length, 0);
  }
  const f = fixture([device(2, 1), device(2, 2)], { initial: true });
  const runtime = syncRuntime(f, (_id, credentials) => { if (credentials.password === "fixture-new") throw new Error("secret-not-output"); });
  const failure = await runtime.manageDeviceAuth({ ...all, dryRun: false, updateConfigPassword: true });
  assert.equal(failure.summary.updated, 2);
  assert.equal(failure.configPasswordSync.state, "failed");
  assert.equal(failure.state, "completed-with-issues");
  assert.equal(runtime.authCredentials.password, "fixture-old");
  assert.doesNotMatch(JSON.stringify(failure), /fixture-new|secret-not-output/);
  const skipped = fixture([device(2, 1), device(2, 2)], { initial: true });
  skipped.states.set("shellyplus-2", false);
  const skipRuntime = syncRuntime(skipped, () => {});
  const skipResult = await skipRuntime.manageDeviceAuth({ ...all, dryRun: false, updateConfigPassword: true });
  assert.equal(skipResult.configPasswordSync.state, "withheld");
  assert.equal(skipRuntime.authCredentials.password, "fixture-old");
  // If saving an already-rotated device's override fails, never commit the
  // shared config password even though hardware now uses the new password.
  const storage = fixture([device(2)], { initial: true });
  const storageRuntime = syncRuntime(storage, () => { throw new Error("simulated encrypted-store interruption"); });
  const storageResult = await storageRuntime.manageDeviceAuth({ ...all, dryRun: false, updateConfigPassword: true });
  assert.equal(storageResult.results[0].outcome, "verified-credential-save-failed");
  assert.equal(storageResult.configPasswordSync.state, "withheld");
  assert.equal(storageRuntime.authCredentials.password, "fixture-old");
});

test("audit across Gen1/2/3/4 returns booleans without credentials", async () => {
  const ds = [1, 2, 3, 4].map((n) => device(n, n)); const f = fixture(ds);
  const result = await runDeviceAuth(opts(f, "auth-audit"));
  assert.equal(result.summary.audited, 4); assert.equal(result.results.every((r) => r.before === "disabled"), true);
  assert.doesNotMatch(JSON.stringify(result), /fixture-old|fixture-new|ha1/);
});

test("dry-run default does not mutate, and default-password mode skips already protected", async () => {
  const f = fixture([device(2)]);
  const result = await runDeviceAuth(opts(f, "auth-set-default"));
  assert.equal(result.summary.planned, 1); assert.equal(f.records.some((r) => r.method === "POST"), false);
  f.states.set(device(2).id, true);
  const protectedRun = await runDeviceAuth(opts(f, "auth-set-default"));
  assert.equal(protectedRun.summary.skipped, 1);
});

test("mixed protected and unprotected selections only affect eligible devices", async () => {
  const ds = [device(2, 1), device(2, 2)];
  const f = fixture(ds);
  f.states.set(ds[1].id, true);
  for (const [action, expected] of [
    ["auth-set", ["planned", "skipped-already-protected"]],
    ["auth-set-default", ["planned", "skipped-already-protected"]],
    ["auth-rotate", ["skipped-not-protected", "planned"]]
  ]) {
    const result = await runDeviceAuth(opts(f, action));
    assert.deepEqual(result.results.map((r) => r.outcome), expected);
    assert.equal(result.summary.planned, 1);
    assert.equal(result.summary.skipped, 1);
    assert.equal(f.records.filter((row) => row.method === "POST").length, 0);
  }
});

test("confirmed Gen1 set uses POST body not URL and verifies, then writes secure credential", async () => {
  const f = fixture([device(1)]); let saved;
  const result = await runDeviceAuth(opts(f, "auth-set", { dryRun: false, confirm: true, persist: async (d, c) => { saved = [d.id, c]; } }));
  assert.equal(result.summary.updated, 1); assert.equal(result.results[0].credentialSaved, true);
  assert.deepEqual(saved, [device(1).id, { username: "admin", password: String("fixture-new") }]);
  assert.ok(f.records.some((r) => r.path === "/settings/login" && r.method === "POST" && /password=fixture-new/.test(r.body)));
  assert.equal(f.records.every((r) => !String(r.path).includes("fixture-new")), true);
  assert.doesNotMatch(JSON.stringify(result), /fixture-new/);
});

test("Gen2-Gen4 rotation verifies new credential; operations are sequential", async () => {
  const f = fixture([device(2, 2), device(3, 3), device(4, 4)], { initial: true });const saved = [];
  const result = await runDeviceAuth(opts(f, "auth-rotate", { dryRun: false, confirm: true, persist: async (d) => saved.push(d.id) }));
  assert.equal(result.summary.updated, 3); assert.equal(saved.length, 3);
  assert.equal(f.records.filter((r) => r.path === "/rpc/Shelly.SetAuth").length, 3);
});

test("Gen1/Gen2/Gen4 rotate over certificate-verified HTTPS: dry run plans, live updates without HTTP", async () => {
  for (const generation of [1, 2, 4]) {
    const d = device(generation, generation);
    const f = fixture([d], { initial: true, protocol: "https" });
    const plan = await runDeviceAuth(opts(f, "auth-rotate"));
    assert.equal(plan.state, "completed");
    assert.equal(plan.summary.planned, 1);
    assert.equal(plan.summary.failed, 0);
    assert.equal(f.records.some((r) => r.method === "POST"), false);
    const saved = [];
    const live = await runDeviceAuth(opts(f, "auth-rotate", { dryRun: false, confirm: true, persist: async (device, creds) => saved.push([device.id, creds.password]) }));
    assert.equal(live.summary.updated, 1);
    assert.equal(live.summary.verified, 1);
    assert.equal(live.summary.failed, 0);
    assert.equal(live.results[0].credentialSaved, true);
    assert.deepEqual(saved, [[d.id, "fixture-new"]]);
    assert.ok(f.records.every((r) => r.protocol === "https:"));
  }
});

test("auto profile may use a verified HTTPS discovery pin for Gen1/Gen2/Gen4, never downgrade", async () => {
  for (const generation of [1, 2, 4]) {
    const d = device(generation, generation);
    d.metadata = { transport: { protocol: "https", port: 8443, tlsVerified: true, downgradedFromHttps: false } };
    const f = fixture([d], { initial: true, protocol: "auto" });
    const planned = await runDeviceAuth(opts(f, "auth-rotate"));
    assert.equal(planned.summary.planned, 1);
    const live = await runDeviceAuth(opts(f, "auth-rotate", { dryRun: false, confirm: true, persist: async () => {} }));
    assert.equal(live.summary.updated, 1);
    assert.equal(live.summary.failed, 0);
    assert.ok(f.records.length > 0);
    assert.ok(f.records.every((r) => r.protocol === "https:"));
  }
});

test("auto without verified HTTPS discovery evidence or with disabled TLS rejects all generations", async () => {
  for (const generation of [1, 2, 4]) for (const transport of [
    undefined,
    { protocol: "http", port: 80, tlsVerified: false },
    { protocol: "https", port: 443, tlsVerified: false },
    { protocol: "https", port: 443, tlsVerified: true, downgradedFromHttps: true }
  ]) {
    const d = device(generation, generation);
    if (transport) d.metadata = { transport };
    const f = fixture([d], { initial: true, protocol: "auto" });
    const result = await runDeviceAuth(opts(f, "auth-rotate", { dryRun: false, confirm: true, allowHttp: true, persist: async () => {} }));
    assert.equal(result.results[0].error.code, "ERR_AUTH_TRANSPORT");
    assert.equal(f.records.length, 0);
  }
  const d = device(4);
  d.metadata = { transport: { protocol: "https", port: 443, tlsVerified: true } };
  const f = fixture([d], { initial: true, protocol: "auto" });
  f.resolver.defaultProfile.tls.rejectUnauthorized = false;
  const result = await runDeviceAuth(opts(f, "auth-rotate", { dryRun: false, confirm: true, persist: async () => {} }));
  assert.equal(result.results[0].error.code, "ERR_AUTH_TLS");
  assert.equal(f.records.length, 0);
});

test("opt-in HTTPS-unavailable fallback pins HTTP consistently for dry runs and live Gen1/Gen2/Gen4", async () => {
  for (const generation of [1, 2, 4]) {
    const d = device(generation, generation);
    d.metadata = { transport: { protocol: "http", port: 8080, tlsVerified: false, downgradedFromHttps: true } };
    const f = fixture([d], { initial: true, protocol: "auto" });
    const normalRequest = f.client.request;
    f.client.request = async (url, options) => {
      if (url.startsWith("https:")) {
        f.records.push({ protocol: "https:", path: new URL(url).pathname, method: options.method });
        throw Object.assign(new Error("HTTPS listener is closed"), { code: "ECONNREFUSED" });
      }
      return normalRequest(url, options);
    };
    const plan = await runDeviceAuth(opts(f, "auth-rotate", { fallbackToHttp: true }));
    assert.equal(plan.summary.planned, 1);
    assert.equal(plan.results[0].transport, "http");
    assert.equal(plan.results[0].httpFallback, true);
    assert.ok(f.records.some((r) => r.protocol === "https:"));
    assert.ok(f.records.some((r) => r.protocol === "http:"));
    assert.equal(f.records.filter((r) => r.method === "POST").length, 0);
    f.records.length = 0;
    const live = await runDeviceAuth(opts(f, "auth-rotate", { dryRun: false, confirm: true, fallbackToHttp: true, persist: async () => {} }));
    assert.equal(live.summary.updated, 1);
    assert.equal(live.summary.verified, 1);
    assert.equal(live.results[0].httpFallback, true);
    assert.equal(f.records.filter((r) => r.protocol === "https:").length, 1);
    assert.ok(f.records.filter((r) => r.method === "POST").every((r) => r.protocol === "http:"));
    assert.equal(f.records.find((r) => r.method === "POST").path, generation === 1 ? "/settings/login" : "/rpc/Shelly.SetAuth");
    assert.doesNotMatch(JSON.stringify(live), /fixture-old|fixture-new|ha1/);
  }
});

test("HTTP fallback is off by default and cannot bypass certificate or authentication errors", async () => {
  const failureCodes = ["ERR_TLS_FINGERPRINT", "CERT_HAS_EXPIRED", "ERR_TLS_CERT_ALTNAME_INVALID", "ERR_DENIED", "ERR_ABORTED", "ERR_RESPONSE_LIMIT"];
  for (const code of failureCodes) {
    const d = device(2);
    const f = fixture([d], { initial: true, protocol: "auto" });
    const httpsRequests = [];
    f.client.request = async (url) => {
      httpsRequests.push(url);
      throw Object.assign(new Error("redacted failure"), { code, statusCode: code === "ERR_DENIED" ? 401 : undefined });
    };
    const result = await runDeviceAuth(opts(f, "auth-rotate", { fallbackToHttp: true, dryRun: false, confirm: true, persist: async () => {} }));
    assert.equal(result.summary.failed, 1, code);
    assert.equal(httpsRequests.length, 1, code);
    assert.ok(httpsRequests[0].startsWith("https:"), code);
  }
  const f = fixture([device(1)], { protocol: "auto" });
  const disabled = await runDeviceAuth(opts(f, "auth-audit"));
  assert.equal(disabled.results[0].error.code, "ERR_AUTH_TRANSPORT");
  assert.equal(f.records.length, 0);
});

test("HTTPS success remains HTTPS even if fallback switch is enabled", async () => {
  const d = device(4);
  const f = fixture([d], { initial: true, protocol: "auto" });
  const result = await runDeviceAuth(opts(f, "auth-rotate", { fallbackToHttp: true }));
  assert.equal(result.summary.planned, 1);
  assert.equal(result.results[0].transport, "https");
  assert.equal(result.results[0].httpFallback, false);
  assert.ok(f.records.every((row) => row.protocol === "https:"));
});

test("opted-in fallback retries a previously HTTPS-verified discovery endpoint before using HTTP", async () => {
  const d = device(2);
  d.metadata = { transport: { protocol: "https", tlsVerified: true, downgradedFromHttps: false, port: 8443 } };
  const f = fixture([d], { initial: true, protocol: "auto" });
  const original = f.client.request;
  const attempts = [];
  f.client.request = (url, options) => {
    attempts.push(url);
    if (url.startsWith("https:")) throw Object.assign(new Error("closed"), { code: "ECONNREFUSED" });
    return original(url, options);
  };
  const result = await runDeviceAuth(opts(f, "auth-rotate", { fallbackToHttp: true }));
  assert.equal(result.summary.planned, 1);
  assert.equal(result.results[0].httpFallback, true);
  assert.ok(attempts[0].startsWith("https://192.0.2.1:8443/"));
  assert.ok(attempts[1].startsWith("http://192.0.2.1/"));
});

test("credential profiles and per-device assignment resolve HTTPS port and TLS trust consistently", () => {
  const resolver = new CredentialResolver({
    username: "admin", password: String("base-secret"), protocol: "http", port: 80,
    tls: { rejectUnauthorized: true, ca: "test-ca" },
    credentialProfiles: { secure: { protocol: "https", username: "admin", password: String("profile-secret") } },
    deviceCredentials: { "shellyplus-2": "secure", "shellyplus-4": { protocol: "https" } }
  });
  for (const id of ["shellyplus-2", "shellyplus-4"]) {
    const resolved = resolver.resolve({ id });
    assert.equal(resolved.protocol, "https");
    assert.equal(resolved.port, 443);
    assert.equal(resolved.tls.rejectUnauthorized, true);
    assert.equal(resolved.tls.ca, "test-ca");
  }
  assert.equal(resolver.resolve({ id: "shellyplus-2" }).password, "profile-secret");
});

test("Gen4 auto discovery pin performs real certificate-verified HTTPS dry-run/live; no HTTP fallback", async (t) => {
  const id = "tls-canary-device";
  let protectedState = true;
  let oldAccepted = true;
  const paths = [];
  const server = https.createServer({ key: privateKeyPem, cert: certificatePem }, (req, res) => {
    paths.push(`${req.method} ${req.url}`);
    res.setHeader("content-type", "application/json");
    if (req.url === "/rpc/Shelly.GetDeviceInfo") return res.end(JSON.stringify({ id, auth_en: protectedState }));
    if (req.url === "/rpc/Sys.GetConfig") {
      if (!req.headers.authorization) { res.statusCode = 401; res.setHeader("www-authenticate", 'Basic realm="shelly"'); return res.end('{}'); }
      const credential = Buffer.from(req.headers.authorization.replace(/^Basic /, ""), "base64").toString();
      if (!(["admin:fixture-new", ...(oldAccepted ? ["admin:fixture-old"] : [])].includes(credential))) {
        res.statusCode = 401; return res.end('{}');
      }
      return res.end('{}');
    }
    if (req.url === "/rpc/Shelly.SetAuth" && req.method === "POST") {
      let body = "";
      req.on("data", (chunk) => { body += chunk; });
      return req.on("end", () => {
        assert.equal(JSON.parse(body).ha1, crypto.createHash("sha256").update(`admin:${id}:fixture-new`).digest("hex"));
        protectedState = true; oldAccepted = false; res.end('{}');
      });
    }
    res.statusCode = 404; res.end('{}');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const port = server.address().port;
  const d = { id, ip: "127.0.0.1", generation: 4, metadata: { transport: { protocol: "https", tlsVerified: true, port } } };
  const resolver = new CredentialResolver({ username: "admin", password: String("fixture-old"), protocol: "auto", tls: { ca: caCertificatePem, serverName: "tls-canary.home.arpa", rejectUnauthorized: true } });
  const client = new ShellyClient({ credentialResolver: resolver });
  const inventory = { list: () => [d] };
  const dry = await runDeviceAuth({ client, inventory, action: "auth-rotate", selectors: [id], password: String("fixture-new") });
  assert.equal(dry.summary.planned, 1);
  assert.ok(paths.every((route) => route.startsWith("GET ")));
  const live = await runDeviceAuth({ client, inventory, action: "auth-rotate", selectors: [id], password: String("fixture-new"), dryRun: false, confirm: true, persist: async () => {} });
  assert.equal(live.summary.updated, 1);
  assert.equal(live.summary.failed, 0);
  assert.equal(paths.filter((route) => route === "POST /rpc/Shelly.SetAuth").length, 1);
  resolver.defaultProfile.tls.ca = null;
  const untrusted = await runDeviceAuth({ client, inventory, action: "auth-audit", selectors: [id] });
  assert.equal(untrusted.summary.failed, 1);
  assert.equal(untrusted.summary.audited, 0);
});

test("remove requires two confirmations, and exact phrase when selecting all", async () => {
  const f = fixture([device(2)], { initial: true });
  const all = opts(f, "auth-remove", { selectors: [], allowAll: true, dryRun: false, confirm: true, persist: async () => {} });
  await assert.rejects(() => runDeviceAuth(all), { code: "ERR_AUTH_REMOVE_CONFIRMATION" });
  await assert.rejects(() => runDeviceAuth({ ...all, confirmRemove: true }), { code: "ERR_AUTH_REMOVE_ALL_CONFIRMATION" });
  const result = await runDeviceAuth({ ...all, confirmRemove: true, confirmAllRemove: REMOVE_ALL_PHRASE });
  assert.equal(result.summary.updated, 1); assert.equal(result.results[0].after, "disabled");
});

test("refuses ambiguous transport, cleartext without consent, and disabled TLS checks", async () => {
  for (const protocol of ["http", "auto"]) {
    const f = fixture([device(2)], { protocol });
    const result = await runDeviceAuth(opts(f, "auth-set", { dryRun: false, confirm: true, persist: async () => {} }));
    assert.equal(result.summary.failed, 1); assert.equal(f.records.some((r) => r.method === "POST"), false);
  }
  const f = fixture([device(2)], { protocol: "http" });
  const allowed = await runDeviceAuth(opts(f, "auth-set", { dryRun: false, confirm: true, allowHttp: true, persist: async () => {} }));
  assert.equal(allowed.summary.updated, 1);
});

test("partial failure is isolated; unexpected exception text and secrets never surface", async () => {
  const f = fixture([device(2, 1), device(2, 2)], { fail: device(2, 1).id });
  const result = await runDeviceAuth(opts(f, "auth-set", { dryRun: false, confirm: true, persist: async () => {} }));
  assert.equal(result.summary.failed, 1); assert.equal(result.summary.updated, 1);
  assert.doesNotMatch(JSON.stringify(result), /fixture-old|fixture-new|bad secret/);
});

test("credential store failure never claims successful mutation", async () => {
  const f = fixture([device(2)]);
  const result = await runDeviceAuth(opts(f, "auth-set", { dryRun: false, confirm: true, persist: async () => { throw new Error("fixture-new must not leak"); } }));
  assert.equal(result.summary.failed, 1); assert.equal(result.results[0].outcome, "verified-credential-save-failed");
  assert.doesNotMatch(JSON.stringify(result), /fixture-new/);
});

test("invalid targets and mutation without confirmation fail before device requests", async () => {
  const f = fixture([device(1)]);
  await assert.rejects(() => runDeviceAuth(opts(f, "auth-set", { selectors: ["unknown"] })), { code: "ERR_AUTH_SELECTION" });
  await assert.rejects(() => runDeviceAuth(opts(f, "auth-set", { dryRun: false })), { code: "ERR_AUTH_CONFIRMATION" });
  assert.equal(f.records.length, 0);
});

test("Verify Authentication checks enabled and disabled access without any writes", async () => {
  for (const initial of [false, true]) {
    const f = fixture([device(2)], { initial });
    const result = await runDeviceAuth(opts(f, "auth-verify", { dryRun: false }));
    assert.equal(result.summary.verified, 1);
    assert.equal(result.results[0].verified, true);
    assert.equal(f.records.filter((row) => row.method === "POST").length, 0);
    assert.doesNotMatch(JSON.stringify(result), /fixture-old|fixture-new|ha1/);
  }
});

test("audits, verify and dry runs refuse auto transport before sending credentials", async () => {
  for (const action of ["auth-audit", "auth-verify", "auth-set"]) {
    const f = fixture([device(2)], { protocol: "auto" });
    const result = await runDeviceAuth(opts(f, action));
    assert.equal(result.summary.failed, 1);
    assert.equal(f.records.length, 0);
    assert.equal(result.results[0].error.code, "ERR_AUTH_TRANSPORT");
  }
});

test("password policy and selectors reject unsafe inputs before requests", async () => {
  const f = fixture([device(2)]);
  for (const [password, code] of [["short", "ERR_AUTH_PASSWORD_LENGTH"], ["line\nfeed", "ERR_AUTH_PASSWORD_ENCODING"], ["", "ERR_AUTH_PASSWORD_REQUIRED"]]) {
    await assert.rejects(() => runDeviceAuth(opts(f, "auth-set", { dryRun: false, confirm: true, persist: async () => {}, password })), { code });
  }
  for (const selectors of ["shellyplus-1", [1], ["shellyplus-1", "shellyplus-1"]]) {
    await assert.rejects(() => runDeviceAuth(opts(f, "auth-audit", { selectors })), { code: "ERR_AUTH_SELECTION" });
  }
  assert.equal(f.records.length, 0);
});

test("Security editor and message input share runtime, confirmations and redacted output", async () => {
  const captured = [];
  const runtime = {
    ready: Promise.resolve(),
    async manageDeviceAuth(options) {
      captured.push(options);
      if (options.dryRun === false && !["auth-audit", "auth-verify"].includes(options.action) && options.confirm !== true) {
        throw Object.assign(new Error("secret-not-for-output"), { code: "ERR_AUTH_CONFIRMATION" });
      }
      const last = { device: { id: "shellyplus-1" }, outcome: "planned" };
      options.onProgress({ schema: "shelly-admin.device-auth-progress/1", action: options.action, processed: 1, total: 1, last });
      return { schema: "shelly-admin.device-auth/1", action: options.action, state: "completed", summary: { selected: 1, processed: 1, failed: 0 }, results: [last] };
    },
    getMaintenanceStatus() { return { schema: "shelly-admin.maintenance-view/1/status" }; }
  };
  const events = new EventEmitter();
  let Constructor;
  const nodeById = new Map();
  const RED = { nodes: {
    createNode(node, config) {
      node.id = config.id; node.credentials = { authPassword: "fixture-new" };
      node.send = (value) => { (node.outputs || (node.outputs = [])).push(value); };
      node.status = () => {}; node.error = () => {};
      node.on = events.on.bind(events); node.emit = events.emit.bind(events);
      nodeById.set(node.id, node);
    }, getNode(id) { return id === "admin" ? { runtime } : nodeById.get(id); },
    registerType(_name, ctr) { Constructor = ctr; }
  } };
  require("../nodes/shelly-admin-maintenance")(RED);
  const node = new Constructor({ id: "maintenance-auth", admin: "admin", action: "auth-audit", dryRun: true, scheduleHours: 0 });
  const input = (msg) => new Promise((resolve, reject) => events.emit("input", msg, null, (error) => error ? reject(error) : resolve()));
  for (const action of ["auth-audit", "auth-set", "auth-set-default", "auth-rotate", "auth-remove", "auth-verify"]) {
    await input({ action, devices: ["shellyplus-1"], payload: "must-not-echo" });
    assert.equal(captured.at(-1).action, action);
    assert.equal(captured.at(-1).dryRun, true);
  }
  await input({ action: "auth-rotate", devices: ["shellyplus-1"], dryRun: false });
  assert.equal(node.outputs.at(-1)[2].payload.errors[0].code, "ERR_AUTH_CONFIRMATION");
  await input({ action: "auth-audit", devices: ["shellyplus-1"], fallbackToHttp: true });
  assert.equal(captured.at(-1).fallbackToHttp, true);
  assert.equal(captured.at(-1).allowHttp, false);
  await input({ action: "auth-set", devices: ["shellyplus-1"], password: String("inline-secret"), dryRun: false, confirm: true });
  assert.equal(node.outputs.at(-1)[2].payload.errors[0].code, "ERR_AUTH_INLINE_SECRET");
  // Confirmation values must never be supplied via the message API either.
  for (const name of ["confirmPassword", "newPassword", "passwordConfirmation", "authPassword"]) {
    await input({ action: "auth-set", devices: ["shellyplus-1"], [name]: "inline-secret", dryRun: true });
    assert.equal(node.outputs.at(-1)[2].payload.errors[0].code, "ERR_AUTH_INLINE_SECRET");
  }
  await input({ action: "auth-set", devices: ["shellyplus-1"], payload: { confirmPassword: "inline-secret" } });
  assert.equal(node.outputs.at(-1)[2].payload.errors[0].code, "ERR_AUTH_INLINE_SECRET");
  await input({ action: "auth-rotate", devices: ["shellyplus-1"], dryRun: false, confirm: true });
  assert.equal(captured.at(-1).password, "fixture-new");
  assert.equal(captured.at(-1).updateConfigPassword, false);
  await input({ action: "auth-rotate", devices: [], allowAll: true, dryRun: false, confirm: true, updateConfigPassword: true });
  assert.equal(captured.at(-1).updateConfigPassword, true);
  assert.equal(captured.at(-1).allowAll, true);
  await input({ action: "auth-audit", devices: ["shellyplus-1"], updateConfigPassword: "true" });
  assert.equal(captured.at(-1).updateConfigPassword, false);
  node.handleEditorAction({ action: "auth-set", devices: ["shellyplus-1"], dryRun: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(captured.at(-1).action, "auth-set");
  assert.equal(node.handleEditorAuthStatus().latestResult.action, "auth-set");
  assert.doesNotMatch(JSON.stringify(node.outputs), /fixture-new|inline-secret|must-not-echo|secret-not-for-output/);
  const html = fs.readFileSync(path.join(__dirname, "..", "nodes", "shelly-admin-maintenance.html"), "utf8");
  for (const value of ["security", "shelly-admin-maintenance.security.overview", "shelly-admin-maintenance.security.passwordManagement", "shelly-admin-maintenance.security.execution", "auth-verify"]) assert.ok(html.includes(value));
});
test("password quality policy rejects weak, non-ASCII or malformed credentials before any probes (even dry run)", async () => {
  const f = fixture([device(2)]);
  for (const action of ["auth-set", "auth-set-default", "auth-rotate"]) {
    for (const [password, code] of [["password1234", "ERR_AUTH_PASSWORD_WEAK"], ["über1234ABC!", "ERR_AUTH_PASSWORD_ENCODING"], ["tiny", "ERR_AUTH_PASSWORD_LENGTH"]]) {
      await assert.rejects(() => runDeviceAuth(opts(f, action, { password })), { code });
    }
  }
  assert.equal(f.records.length, 0);
});
test("live rotation with verified unchanged credential skips safely without writes or secret output", async () => {
  const f = fixture([device(2)], { initial: true });
  const existingSecret = ["VeryGood", "Random!2026"].join("");
  f.resolver.defaultProfile.password = existingSecret;
  f.passwords.set(device(2).id, existingSecret);
  const result = await runDeviceAuth(opts(f, "auth-rotate", { password: existingSecret, dryRun: false, confirm: true, persist: async () => {} }));
  assert.equal(result.summary.failed, 0);
  assert.equal(result.summary.skipped, 1);
  assert.equal(result.results[0].outcome, "skipped-unchanged");
  assert.deepEqual(result.results[0].notices, ["AUTH_PASSWORD_UNCHANGED"]);
  assert.equal(result.results[0].error, undefined);
  assert.equal(f.records.filter((row) => row.method === "POST").length, 0);
  assert.doesNotMatch(JSON.stringify(result), /VeryGoodRandom!2026/);
});
test("dry-run of unchanged protected credential reports skip rather than a password reuse error", async () => {
  const f = fixture([device(2)], { initial: true });
  const existingSecret = "UniqueRandom2026!";
  f.resolver.defaultProfile.password = existingSecret;
  f.passwords.set(device(2).id, existingSecret);
  const result = await runDeviceAuth(opts(f, "auth-rotate", { password: existingSecret, dryRun: true }));
  assert.equal(result.summary.failed, 0);
  assert.equal(result.summary.skipped, 1);
  assert.equal(result.results[0].outcome, "skipped-unchanged");
  assert.equal(result.results[0].after, "enabled");
  assert.equal(result.results[0].error, undefined);
  assert.equal(f.records.some((row) => row.method === "POST"), false);
  assert.doesNotMatch(JSON.stringify(result), /UniqueRandom2026!/);
});

test("config equality is a warning, not a reuse error: device-specific credential wins for dry run and live", async () => {
  const f = fixture([device(2)], { initial: true });
  f.resolver.defaultProfile.password = String("fixture-new");
  f.resolver.profiles.garage = { ...f.resolver.defaultProfile, password: String("fixture-old") };
  f.resolver.assignments[device(2).id] = "garage";
  for (const dryRun of [true, false]) {
    const result = await runDeviceAuth(opts(f, "auth-rotate", { dryRun, confirm: !dryRun, persist: async () => {} }));
    assert.equal(result.summary.failed, 0);
    assert.equal(result.results[0].outcome, dryRun ? "planned" : "updated");
    assert.deepEqual(result.results[0].notices, ["AUTH_PASSWORD_CONFIG_MATCH"]);
    assert.doesNotMatch(JSON.stringify(result), /fixture-new|fixture-old|garage|ha1/);
    if (!dryRun) assert.equal(f.records.filter((row) => row.path === "/rpc/Shelly.SetAuth").length, 1);
  }
});

test("unknown or outdated actual device credential never produces a false reused result", async () => {
  for (const dryRun of [true, false]) {
    const f = fixture([device(2)], { initial: true });
    const reusedCandidate = "ValidCandidate2026!";
    f.resolver.defaultProfile.password = reusedCandidate;
    // The stored password appears identical, but hardware accepts another one.
    f.passwords.set(device(2).id, "DeviceActuallyUsesAnother2026!");
    const result = await runDeviceAuth(opts(f, "auth-rotate", { password: reusedCandidate, dryRun, confirm: !dryRun, persist: async () => {} }));
    assert.equal(result.summary.failed, 1);
    assert.equal(result.results[0].error.code, "ERR_AUTH_CURRENT_CREDENTIAL");
    assert.deepEqual(result.results[0].notices, ["AUTH_CURRENT_PASSWORD_UNKNOWN"]);
    assert.notEqual(result.results[0].outcome, "skipped-unchanged");
    assert.equal(f.records.filter((row) => row.method === "POST").length, 0);
    assert.doesNotMatch(JSON.stringify(result), /ValidCandidate2026|DeviceActuallyUsesAnother|fixture-old/);
  }
});

test("a protected device rejecting credentials during initial inspection is not labeled reused", async () => {
  const f = fixture([device(2)], { initial: true });
  f.client.request = async () => { throw Object.assign(new Error("auth denied"), { statusCode: 401 }); };
  const result = await runDeviceAuth(opts(f, "auth-rotate", { password: String("VeryLongCandidate!2026") }));
  assert.equal(result.results[0].error.code, "ERR_AUTH_CURRENT_CREDENTIAL");
  assert.deepEqual(result.results[0].notices, ["AUTH_CURRENT_PASSWORD_UNKNOWN"]);
  assert.notEqual(result.results[0].outcome, "skipped-unchanged");
  assert.doesNotMatch(JSON.stringify(result), /VeryLongCandidate!2026|auth denied/);
});

test("distinct per-device overrides override the general password; no cross-device false skip", async () => {
  const devices = [device(2, 1), device(2, 2)];
  const f = fixture(devices, { initial: true });
  f.resolver.defaultProfile.password = String("fixture-new");
  f.resolver.authOverrides[devices[0].id] = { username: "admin", password: String("fixture-new") };
  f.resolver.authOverrides[devices[1].id] = { username: "admin", password: String("fixture-old") };
  f.passwords.set(devices[0].id, "fixture-new");
  const result = await runDeviceAuth(opts(f, "auth-rotate"));
  assert.deepEqual(result.results.map((row) => row.outcome), ["skipped-unchanged", "planned"]);
  assert.deepEqual(result.results[1].notices, ["AUTH_PASSWORD_CONFIG_MATCH"]);
  assert.equal(result.summary.failed, 0);
  assert.equal(result.summary.skipped, 1);
  assert.equal(result.summary.planned, 1);
  assert.equal(f.records.filter((row) => row.method === "POST").length, 0);
});

test("Rotate all config password is withheld on a verified no-op even if the other device updates", async () => {
  const devices = [device(2, 1), device(2, 2)];
  const f = fixture(devices, { initial: true });
  f.resolver.authOverrides[devices[0].id] = { username: "admin", password: String("fixture-new") };
  f.passwords.set(devices[0].id, "fixture-new");
  const writes = [];
  const runtime = syncRuntime(f, (_id, credentials) => { writes.push(structuredClone(credentials)); });
  const result = await runtime.manageDeviceAuth({ action: "auth-rotate", selectors: [], allowAll: true, password: String("fixture-new"), dryRun: false, confirm: true, updateConfigPassword: true });
  assert.deepEqual(result.results.map((row) => row.outcome), ["skipped-unchanged", "updated"]);
  assert.equal(result.summary.failed, 0);
  assert.equal(result.configPasswordSync.state, "withheld");
  assert.equal(runtime.authCredentials.password, "fixture-old");
  assert.equal(writes.length, 1);
  assert.doesNotMatch(JSON.stringify(result), /fixture-new|fixture-old/);
});
