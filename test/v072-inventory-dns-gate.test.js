"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {
  TlsCertificateService,
  inventoryNameDnsLabel
} = require("../lib/tls-certificate-service");

function canary(overrides = {}) {
  return {
    id: "shelly1pmminig3-34b7dac7defc",
    name: "Shelly-1OG-Flur",
    hostname: "shelly1pmminig3-34b7dac7defc",
    ip: "192.168.4.26",
    generation: 3,
    reachable: true,
    model: "S3SW-001P8EU",
    application: "Plus1PMMiniG3",
    firmware: { current: "1.6.2" },
    capabilities: { methods: ["Shelly.PutHTTPServerCert", "Shelly.PutHTTPServerKey"] },
    ...overrides
  };
}

function planningService(resolveDns, overrides = {}) {
  let issues = 0;
  const service = new TlsCertificateService({
    client: overrides.client || {},
    backupService: {
      async capability() { return { supported: true, restoreSupported: true, reason: null }; },
      freshness() { return { state: "fresh", fresh: true, ageDays: 1, latest: { id: "backup-1", capturedAt: "2026-11-29T12:00:00.000Z", sha256: "a".repeat(64) } }; }
    },
    brokerClient: {
      async health() { return { status: "ok" }; },
      async issueCertificate() { issues += 1; throw new Error("certificate issuance must not be reached"); }
    },
    resolveDns,
    options: { enabled: true, dnsSuffix: "schulte.local", includeIpSan: true, requireFreshBackup: true }
  });
  service.capability = async () => ({ supported: true, reason: null, requiredMethods: [], missingMethods: [], methods: [] });
  service.brokerHealth = async () => ({ ok: true, status: "ok" });
  service.loadCaCertificate = async () => ({ ok: true, pem: "TEST CA" });
  service.inspectHttps = async () => ({ status: "missing", verified: false, error: { code: "ECONNREFUSED", message: "not configured" } });
  service.issueCount = () => issues;
  return service;
}

test("0.7.2 derives the Canary DNS SAN from the inventory name and keeps the current IP SAN", () => {
  const device = canary();
  const service = planningService(async () => [{ address: device.ip, family: 4 }]);
  const desired = service.desiredCertificate(device, { inventoryDevices: [device] });
  assert.equal(desired.dnsName, "shelly-1og-flur.schulte.local");
  assert.deepEqual(desired.dnsSans, ["shelly-1og-flur.schulte.local"]);
  assert.deepEqual(desired.ipSans, ["192.168.4.26"]);
  assert.equal(desired.dnsNameSource, "inventory-name");
  assert.equal(desired.dnsNameFallback, false);
  assert.equal(device.id, "shelly1pmminig3-34b7dac7defc");
});

test("inventory names are safely normalized to deterministic DNS labels", () => {
  assert.equal(inventoryNameDnsLabel("  Shelly Küche / 1. OG  "), "shelly-kuche-1-og");
  assert.equal(inventoryNameDnsLabel("Straße & Æther"), "strasse-aether");
  assert.equal(inventoryNameDnsLabel("---"), null);
  const long = inventoryNameDnsLabel("Shelly " + "very-long-room-name-".repeat(8));
  assert.match(long, /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])$/);
  assert.equal(long.length <= 63, true);
  assert.equal(long, inventoryNameDnsLabel("Shelly " + "very-long-room-name-".repeat(8)));
});

test("empty or unusable inventory names use the documented stable device-id fallback", () => {
  const service = planningService(async () => []);
  for (const name of ["", "   ", "🔌💡"]) {
    const desired = service.desiredCertificate(canary({ name }), { inventoryDevices: [canary({ name })] });
    assert.equal(desired.dnsName, "shelly-shelly1pmminig3-34b7dac7defc.schulte.local");
    assert.equal(desired.dnsNameSource, "device-id-fallback");
    assert.equal(desired.dnsNameFallback, true);
    assert.match(desired.dnsNameFallbackReason, /^inventory-name-(?:empty|invalid)$/);
  }
});

test("colliding normalized inventory names fall back to distinct stable device-id labels", () => {
  const first = canary({ id: "shelly-aabbcc", name: "Hall Light" });
  const second = canary({ id: "shelly-ddeeff", name: "Hall--Light" });
  const inventoryDevices = [first, second];
  const service = planningService(async () => []);
  const firstDesired = service.desiredCertificate(first, { inventoryDevices });
  const secondDesired = service.desiredCertificate(second, { inventoryDevices });
  assert.equal(firstDesired.dnsName, "shelly-shelly-aabbcc.schulte.local");
  assert.equal(secondDesired.dnsName, "shelly-shelly-ddeeff.schulte.local");
  assert.notEqual(firstDesired.dnsName, secondDesired.dnsName);
  assert.equal(firstDesired.dnsNameFallbackReason, "inventory-name-collision");
  assert.deepEqual(firstDesired.collisionDeviceIds, ["shelly-ddeeff"]);
});

test("a matching DNS lookup makes the Canary plan eligible", async () => {
  const device = canary();
  const service = planningService(async (hostname) => {
    assert.equal(hostname, "shelly-1og-flur.schulte.local");
    return [{ address: "192.168.4.26", family: 4 }];
  });
  const plan = await service.plan(device, { inventoryDevices: [device] });
  assert.equal(plan.eligible, true);
  assert.deepEqual(plan.reasons, []);
  assert.deepEqual(plan.dnsGate.resolvedAddresses, ["192.168.4.26"]);
  assert.equal(plan.dnsGate.inventoryIp, "192.168.4.26");
  assert.equal(plan.dnsGate.matched, true);
  assert.equal(plan.dnsGate.status, "matched");
});

test("an unresolved DNS SAN makes the plan ineligible and blocks deployment", async () => {
  const device = canary();
  const service = planningService(async () => {
    throw Object.assign(new Error("not found"), { code: "ENOTFOUND" });
  });
  const plan = await service.plan(device, { inventoryDevices: [device] });
  assert.equal(plan.eligible, false);
  assert.equal(plan.dnsGate.reason, "dns-unresolved");
  assert.equal(plan.dnsGate.matched, false);
  assert.ok(plan.reasons.includes("dns-unresolved"));
  await assert.rejects(
    service.deploy(device, { inventoryDevices: [device] }),
    (error) => error.code === "ERR_TLS_DNS_GATE" && error.details.dnsGate.reason === "dns-unresolved"
  );
  assert.equal(service.issueCount(), 0);
});

test("a DNS address that differs from the current inventory IP blocks deployment", async () => {
  const device = canary();
  let probes = 0;
  const service = planningService(async () => [{ address: "192.168.4.99", family: 4 }], {
    client: { async probe() { probes += 1; return device; } }
  });
  const plan = await service.plan(device, { inventoryDevices: [device] });
  assert.equal(plan.eligible, false);
  assert.equal(plan.dnsGate.status, "mismatch");
  assert.equal(plan.dnsGate.reason, "dns-inventory-ip-mismatch");
  assert.deepEqual(plan.dnsGate.resolvedAddresses, ["192.168.4.99"]);
  await assert.rejects(service.deploy(device, { inventoryDevices: [device] }), { code: "ERR_TLS_DNS_GATE" });
  assert.equal(probes, 0);
  assert.equal(service.issueCount(), 0);
});

test("the technical Shelly device id is still used for pre-deployment identity verification", async () => {
  const device = canary();
  const service = planningService(async () => [{ address: device.ip, family: 4 }], {
    client: {
      async probe() { return { ...device, id: "different-device-id" }; }
    }
  });
  await assert.rejects(
    service.deploy(device, { inventoryDevices: [device] }),
    (error) => error.code === "ERR_DEVICE_IDENTITY" && /shelly1pmminig3-34b7dac7defc/.test(error.message)
  );
  assert.equal(service.issueCount(), 0);
});

test("the existing dashboard flow preserves its IDs and displays the DNS safety gate", () => {
  const flow = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "examples", "08-dashboard-safe-change-tls.json"), "utf8"));
  const model = flow.find((node) => node.id === "bab53ec5bc81ddf9");
  const view = flow.find((node) => node.id === "b5a9c1e7d3f20468");
  assert.ok(model && /response\.dnsGate/.test(model.func));
  assert.ok(view && /tlsPlan\.dnsGate/.test(view.format));
  assert.match(view.format, /DNS-Auflösung → Inventory-IP/);
  assert.match(view.format, /DNS resolution → inventory IP/);
});
