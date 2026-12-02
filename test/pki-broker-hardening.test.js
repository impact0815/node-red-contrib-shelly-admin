"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..", "tools", "easyrsa");

test("PKI broker exposes optional peer-UID and SAN-scope fail-closed controls", () => {
  const broker = fs.readFileSync(path.join(root, "shelly-pki-broker.py"), "utf8");
  const example = fs.readFileSync(path.join(root, "host.env.example"), "utf8");
  const installer = fs.readFileSync(path.join(root, "install-host-service.sh"), "utf8");

  for (const name of [
    "SHELLY_PKI_ALLOWED_UIDS",
    "SHELLY_PKI_ALLOWED_DNS_SUFFIXES",
    "SHELLY_PKI_ALLOWED_IP_NETWORKS"
  ]) {
    assert.match(broker, new RegExp(name));
    assert.match(example, new RegExp(`^${name}=`, "m"));
    assert.match(installer, new RegExp(`^${name}=`, "m"));
  }
  assert.match(broker, /SO_PEERCRED/);
  assert.match(broker, /peer UID is not authorized/);
  assert.match(broker, /outside SHELLY_PKI_ALLOWED_DNS_SUFFIXES/);
  assert.match(broker, /outside SHELLY_PKI_ALLOWED_IP_NETWORKS/);
});
