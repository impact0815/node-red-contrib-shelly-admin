"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { registerEditorActionRoute } = require("../lib/actions");

function harness() {
  const routes = [];
  const secrets = [];
  const RED = {
    httpAdmin: { post: (path, _permission, handler) => routes.push({ path, handler }) },
    auth: { needsPermission: () => (_req, _res, next) => next() },
    nodes: { getNode: (id) => id === "maintenance" ? {
      handleEditorSecurityAction: (options, password) => {
        secrets.push({ options, password });
        return { accepted: true, action: options.action, state: "started" };
      }
    } : null }
  };
  registerEditorActionRoute(RED);
  const handler = routes.find((route) => route.path === "/shelly-admin/nodes/:id/security").handler;
  const call = async (body, overrides = {}) => {
    const response = { code: 200, headers: {},
      set(key, value) { this.headers[key] = value; return this; },
      status(code) { this.code = code; return this; },
      json(data) { this.body = data; return this; } };
    const request = { secure: true, protocol: "https", params: { id: "maintenance" },
      headers: { host: "node-red.example", origin: "https://node-red.example", "x-requested-with": "XMLHttpRequest", "sec-fetch-site": "same-origin" }, body,
      ...overrides };
    await handler(request, response);
    return response;
  };
  return { call, secrets };
}

test("one-time candidate requires HTTPS, same-origin authenticated editor request and never appears in result", async () => {
  const f = harness();
  const password = ["P@ssphrase", "unique", "2026!"].join("-");
  const request = { action: "auth-rotate", ...{ password }, devices: ["shelly-test"], dryRun: true };
  const accepted = await f.call(request);
  assert.equal(accepted.code, 202);
  assert.deepEqual(accepted.headers, { "Cache-Control": "no-store" });
  assert.equal(f.secrets[0].password, password);
  assert.equal(f.secrets[0].options.password, undefined);
  assert.doesNotMatch(JSON.stringify(accepted.body), /P@ssphrase/);
  const invalid = [
    await f.call(request, { secure: false }),
    await f.call(request, { headers: { host: "node-red.example", origin: "https://evil.example", "x-requested-with": "XMLHttpRequest" } }),
    await f.call(request, { headers: { host: "node-red.example", origin: "https://node-red.example" } }),
    await f.call({ ...request, credentials: { password } }),
    await f.call({ action: "auth-audit", password, devices: ["shelly-test"] }),
    await f.call({ action: "auth-rotate", devices: ["shelly-test"] }),
    await f.call({ ...request, password: password.repeat(10) })
  ];
  assert.ok(invalid.every((response) => [400, 403].includes(response.code)));
  assert.ok(invalid.every((response) => !JSON.stringify(response.body).includes(password)));
  assert.equal(f.secrets.length, 1);
});
