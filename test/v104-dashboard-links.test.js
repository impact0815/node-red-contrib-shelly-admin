"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function loadDeviceWebUrl() {
  const flow = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "examples", "08-dashboard-safe-change-tls.json"), "utf8"));
  const fleet = flow.find((node) => node.id === "ccbc75521418607a");
  assert.ok(fleet && fleet.type === "ui-template");
  assert.match(fleet.format, /:href="deviceWebUrl\(detail\)"/);
  const startMarker = "    deviceWebUrl (d) {";
  const endMarker = "\n    },\n    tlsState (d) {";
  const start = fleet.format.indexOf(startMarker);
  const end = fleet.format.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, "deviceWebUrl method must be present");
  const body = fleet.format.slice(start + startMarker.length, end);
  return new Function("d", body);
}

function urlFor(device, info, state) {
  const method = loadDeviceWebUrl();
  return method.call({
    tlsInfo: () => info || null,
    tlsState: () => state || null
  }, device);
}

test("1.0.4 Dashboard uses a verified DNS-SAN host for HTTPS", () => {
  assert.equal(urlFor(
    { id: "device-1", ip: "192.0.2.10", hostname: "plug.devices.example" },
    {},
    { verified: true, dnsSans: ["plug.devices.example"] }
  ), "https://plug.devices.example");
});

test("1.0.4 Dashboard supports one-label wildcard DNS SANs", () => {
  assert.equal(urlFor(
    { id: "device-1", ip: "192.0.2.10", hostname: "plug.devices.example" },
    {},
    { verified: true, dnsSans: ["*.devices.example"] }
  ), "https://plug.devices.example");
  assert.equal(urlFor(
    { id: "device-1", ip: "192.0.2.10", hostname: "deep.plug.devices.example" },
    {},
    { verified: true, dnsSans: ["*.devices.example"] }
  ), "http://192.0.2.10");
});

test("1.0.4 Dashboard uses HTTPS on the inventory IP only with matching IP-SAN evidence", () => {
  assert.equal(urlFor(
    { id: "device-1", ip: "192.0.2.10" },
    {},
    { verified: true, ipSans: ["192.0.2.10"], ipSanMatched: true }
  ), "https://192.0.2.10");
});

test("a current failed TLS state overrides an older successful outcome", () => {
  assert.equal(urlFor(
    { id: "device-1", ip: "192.0.2.10", hostname: "plug.devices.example" },
    { tlsOutcome: { outcome: "updated" }, tlsPlan: { desired: { dnsName: "plug.devices.example", dnsSans: ["plug.devices.example"] } } },
    { verified: false, dnsSans: ["plug.devices.example"] }
  ), "http://192.0.2.10");
});

test("a verified result without a certificate-valid host falls back to HTTP", () => {
  assert.equal(urlFor(
    { id: "device-1", ip: "192.0.2.10", hostname: "wrong.example" },
    {},
    { verified: true, dnsSans: ["plug.devices.example"] }
  ), "https://plug.devices.example");
  assert.equal(urlFor(
    { id: "device-1", ip: "192.0.2.10", hostname: "wrong.example" },
    {},
    { verified: true, dnsSans: ["*.devices.example"] }
  ), "http://192.0.2.10");
});

test("unchecked devices use the inventory IP over HTTP", () => {
  assert.equal(urlFor({ id: "device-1", ip: "192.0.2.10" }, null, null), "http://192.0.2.10");
});
