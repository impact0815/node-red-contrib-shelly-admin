"use strict";

const assert = require("node:assert/strict");
const http = require("node:http");
const https = require("node:https");
const test = require("node:test");
const tls = require("node:tls");
const { rawRequest } = require("../lib/http-client");
const { caCertificatePem, certificatePem, fingerprintSha256, privateKeyPem } = require("./tls-test-material");

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve(server.address().port);
    });
  });
}

function close(server) {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

function jsonResponse(_request, response) {
  response.setHeader("content-type", "application/json");
  response.end('{"ok":true}');
}

test("Node.js 24 regression: HTTP requests do not receive an undefined TLS identity callback", async (t) => {
  const server = http.createServer(jsonResponse);
  const port = await listen(server);
  t.after(() => close(server));

  const response = await rawRequest(`http://127.0.0.1:${port}/shelly`);
  assert.equal(response.statusCode, 200);
  assert.equal(response.text, '{"ok":true}');
});

test("Node.js 24 regression: verified HTTPS keeps CA, hostname, custom identity and fingerprint checks", async (t) => {
  const server = https.createServer({ cert: certificatePem, key: privateKeyPem }, jsonResponse);
  const port = await listen(server);
  t.after(() => close(server));
  let checkedHost = null;

  const response = await rawRequest(`https://127.0.0.1:${port}/shelly`, {
    ca: caCertificatePem,
    checkServerIdentity(host, certificate) {
      checkedHost = host;
      return tls.checkServerIdentity(host, certificate);
    },
    fingerprint256: fingerprintSha256,
    serverName: "tls-canary.home.arpa"
  });

  assert.equal(response.statusCode, 200);
  assert.equal(checkedHost, "tls-canary.home.arpa");
});

test("HTTPS still uses Node.js default certificate identity verification when no callback is supplied", async (t) => {
  const server = https.createServer({ cert: certificatePem, key: privateKeyPem }, jsonResponse);
  const port = await listen(server);
  t.after(() => close(server));

  await assert.rejects(
    () => rawRequest(`https://127.0.0.1:${port}/shelly`, {
      ca: caCertificatePem,
      serverName: "wrong.example"
    }),
    { code: "ERR_TLS_CERT_ALTNAME_INVALID" }
  );
});

test("HTTPS fingerprint pinning still rejects a mismatched certificate", async (t) => {
  const server = https.createServer({ cert: certificatePem, key: privateKeyPem }, jsonResponse);
  const port = await listen(server);
  t.after(() => close(server));

  await assert.rejects(
    () => rawRequest(`https://127.0.0.1:${port}/shelly`, {
      ca: caCertificatePem,
      fingerprint256: "00".repeat(32),
      serverName: "tls-canary.home.arpa"
    }),
    { code: "ERR_TLS_FINGERPRINT" }
  );
});