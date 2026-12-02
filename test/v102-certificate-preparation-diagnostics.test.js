"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { ShellyAdminRuntime } = require("../lib/runtime");
const { TlsCertificateService } = require("../lib/tls-certificate-service");
const { certificatePem, privateKeyPem, caCertificatePem, fingerprintSha256 } = require("./tls-test-material");

function device(id, overrides = {}) {
  return {
    id,
    name: id === "old-plus" ? "TLS Canary" : id,
    ip: overrides.ip || "192.0.2.42",
    generation: 3,
    reachable: true,
    firmware: { current: "2.2.1" },
    capabilities: { methods: ["Shelly.PutHTTPServerCert", "Shelly.PutHTTPServerKey"] },
    ...overrides
  };
}

function plan(current, options = {}) {
  const capability = options.capability || {
    supported: true,
    certificatePreparationSupported: current.generation >= 2,
    reason: null,
    generation: current.generation,
    firmware: current.firmware && current.firmware.current,
    missingMethods: []
  };
  return {
    schema: "shelly-admin.tls-plan/1",
    timestamp: new Date().toISOString(),
    device: current,
    eligible: options.eligible !== false,
    reasons: options.reasons || [],
    preparationEligible: options.preparationEligible !== false,
    preparationReasons: options.preparationReasons || [],
    capability,
    desired: { dnsName: `${current.id}.home.arpa`, dnsSans: [`${current.id}.home.arpa`], ipSans: [current.ip] },
    dnsGate: options.dnsGate || { matched: true, hostname: `${current.id}.home.arpa`, inventoryIp: current.ip, resolvedAddresses: [current.ip], reason: null },
    observed: { status: "missing", verified: false }
  };
}

function preparation(current, currentPlan = plan(current)) {
  return {
    schema: "shelly-admin.tls-preparation-result/1",
    timestamp: new Date().toISOString(),
    state: "prepared",
    device: current,
    plan: currentPlan,
    deviceChanged: false,
    rebooted: false,
    certificate: { pkiName: `shelly-${current.id}-20261130T080000Z`, fingerprintSha256, notAfter: "2027-11-29T00:00:00.000Z", dnsSans: currentPlan.desired.dnsSans, ipSans: currentPlan.desired.ipSans },
    manualUpload: { required: true, storage: "pki-broker-host", certificateFile: "issued/example.crt", privateKeyFile: "private/example.key", privateKeyIncludedInMessage: false, nextAction: "export-on-pki-host-and-upload-manually" }
  };
}

function runtimeHarness() {
  const devices = [
    device("gen1", { generation: 1, firmware: { current: "1.14.0" }, ip: "192.0.2.41" }),
    device("old-plus", { generation: 2, firmware: { current: "1.7.6" }, capabilities: { methods: [] }, ip: "192.0.2.42" }),
    device("capable", { ip: "192.0.2.43" })
  ];
  const prepared = [];
  const deployed = [];
  const runtime = Object.create(ShellyAdminRuntime.prototype);
  runtime.policies = [];
  runtime.config = { tlsAutomation: { rebootTimeoutMs: 120000 }, maintenanceRunTimeoutMs: 600000 };
  runtime.inventory = { applyPolicies() {}, applyDeviceSettings() {}, list() { return devices; } };
  runtime.getDeviceSettingsResolver = () => null;
  runtime.maintenanceHistory = [];
  runtime.operationCoordinator = null;
  runtime.reportMaintenanceProgress = () => {};
  runtime.emitSafely = () => {};
  runtime.save = async () => {};
  runtime.tlsCertificateService = {
    async plan(current) {
      if (current.id === "gen1") return plan(current, {
        eligible: false,
        preparationEligible: false,
        reasons: ["generation-1"],
        preparationReasons: ["generation-1"],
        capability: { supported: false, certificatePreparationSupported: false, reason: "generation-1", generation: 1, firmware: "1.14.0", missingMethods: ["Shelly.PutHTTPServerCert", "Shelly.PutHTTPServerKey"] }
      });
      if (current.id === "old-plus") return plan(current, {
        eligible: false,
        preparationEligible: true,
        reasons: ["firmware-below-2.0.0", "backup-unsupported"],
        capability: { supported: false, certificatePreparationSupported: true, reason: "firmware-below-2.0.0", generation: 2, firmware: "1.7.6", missingMethods: ["Shelly.PutHTTPServerCert", "Shelly.PutHTTPServerKey"] }
      });
      return plan(current);
    },
    async prepare(current) { prepared.push(current.id); return preparation(current, await this.plan(current)); },
    async deploy(current) {
      deployed.push(current.id);
      return {
        schema: "shelly-admin.tls-deployment-result/1",
        state: "succeeded",
        device: current,
        certificate: { fingerprintSha256, notAfter: "2027-11-29T00:00:00.000Z", dnsSans: [`${current.id}.home.arpa`], ipSans: [current.ip] },
        verification: { status: "valid", verified: true, caTrusted: true, hostnameMatched: true, dnsSanMatched: true, ipSanMatched: true, fingerprintMatched: true, identityMatched: true }
      };
    }
  };
  return { runtime, prepared, deployed };
}

test("missing-only deploys capable devices and prepares Gen2+ certificates when upload RPCs are unavailable", async () => {
  const { runtime, prepared, deployed } = runtimeHarness();
  const result = await runtime.maintainCertificates({ action: "tls-deploy", deploymentMode: "missing-only", allowAll: true, confirmed: true, failFast: false });
  assert.deepEqual(prepared, ["old-plus"]);
  assert.deepEqual(deployed, ["capable"]);
  assert.deepEqual(result.results.map((item) => item.outcome), ["unsupported", "prepared-manual-upload", "updated"]);
  assert.equal(result.summary.prepared, 1);
  assert.equal(result.summary.manualUploadRequired, 1);
  assert.equal(result.summary.updated, 1);
  assert.equal(result.summary.unsupported, 1);
  assert.equal(result.state, "completed");
});

test("prepare-only issues for every eligible Gen2+ device without invoking deployment", async () => {
  const { runtime, prepared, deployed } = runtimeHarness();
  const result = await runtime.maintainCertificates({ action: "tls-prepare", allowAll: true, confirmed: true, failFast: false });
  assert.deepEqual(prepared, ["old-plus", "capable"]);
  assert.deepEqual(deployed, []);
  assert.deepEqual(result.results.map((item) => item.outcome), ["unsupported", "prepared-manual-upload", "prepared-manual-upload"]);
  assert.equal(result.summary.prepared, 2);
  assert.equal(result.summary.updated, 0);
});

test("real preparation validates and stores material without upload, reboot, or private-key output", async (t) => {
  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), "shelly-prepare-test-"));
  t.after(() => fsp.rm(directory, { recursive: true, force: true }));
  const calls = { rpc: 0, reboot: 0, issue: 0, probe: 0 };
  const current = device("old-plus", { generation: 2, firmware: { current: "1.7.6" }, capabilities: { methods: [] } });
  const service = new TlsCertificateService({
    client: {
      async listMethods() { return []; },
      async probe() { calls.probe += 1; return current; },
      async rpc() { calls.rpc += 1; throw new Error("must not upload"); },
      async reboot() { calls.reboot += 1; throw new Error("must not reboot"); }
    },
    backupService: { async capability() { return { supported: false, reason: "methods-not-advertised" }; }, freshness() { return { state: "missing", fresh: false }; } },
    brokerClient: {
      async health() { return { status: "ok" }; },
      async issueCertificate(request) {
        calls.issue += 1;
        return { request_id: request.request_id, pki_name: request.pki_name, certificate_pem: certificatePem, private_key_pem: privateKeyPem, ca_certificate_pem: caCertificatePem, sha256_fingerprint: fingerprintSha256, not_after: "Nov 29 15:25:01 2027 GMT", algorithm: "EC", curve: "prime256v1" };
      }
    },
    resolveDns: async () => [{ address: current.ip, family: 4 }],
    options: { enabled: true, caPath: path.join(directory, "ca.crt"), dnsSuffix: "home.arpa", includeIpSan: true, requireFreshBackup: true }
  });
  service.loadCaCertificate = async () => ({ ok: true, pem: caCertificatePem });
  service.inspectHttps = async () => ({ status: "missing", verified: false });

  const planned = await service.plan(current);
  assert.equal(planned.eligible, false);
  assert.equal(planned.preparationEligible, true);
  assert.equal(planned.capability.certificatePreparationSupported, true);
  const result = await service.prepare(current);
  assert.equal(result.state, "prepared");
  assert.equal(result.deviceChanged, false);
  assert.equal(result.rebooted, false);
  assert.equal(result.manualUpload.privateKeyIncludedInMessage, false);
  assert.match(result.manualUpload.exportCommand, /shelly-pki-export-manual/);
  assert.equal(calls.issue, 1);
  assert.equal(calls.probe, 1);
  assert.equal(calls.rpc, 0);
  assert.equal(calls.reboot, 0);
  assert.equal(JSON.stringify(result).includes("BEGIN PRIVATE KEY"), false);
});

test("DNS mismatch blocks preparation before issuance and reports both address sets", async () => {
  let issued = 0;
  const current = device("old-plus", { generation: 2, firmware: { current: "1.7.6" }, capabilities: { methods: [] }, ip: "192.0.2.42" });
  const service = new TlsCertificateService({
    client: { async listMethods() { return []; }, async probe() { return current; } },
    backupService: { async capability() { return { supported: false }; }, freshness() { return { state: "missing", fresh: false }; } },
    brokerClient: { async health() { return { status: "ok" }; }, async issueCertificate() { issued += 1; throw new Error("must not issue"); } },
    resolveDns: async () => [{ address: "192.0.2.99", family: 4 }],
    options: { enabled: true, dnsSuffix: "home.arpa", includeIpSan: true }
  });
  service.loadCaCertificate = async () => ({ ok: true, pem: caCertificatePem });
  service.inspectHttps = async () => ({ status: "missing", verified: false });
  const planned = await service.plan(current);
  assert.equal(planned.preparationEligible, false);
  assert.equal(planned.dnsGate.reason, "dns-inventory-ip-mismatch");
  assert.equal(planned.dnsGate.inventoryIp, "192.0.2.42");
  assert.deepEqual(planned.dnsGate.resolvedAddresses, ["192.0.2.99"]);
  await assert.rejects(service.prepare(current), { code: "ERR_TLS_DNS_GATE" });
  assert.equal(issued, 0);
});

test("dashboard diagnostics make aggregate categories clickable and expose per-device evidence", () => {
  const flow = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "examples", "08-dashboard-safe-change-tls.json"), "utf8"));
  const command = flow.find((item) => item.id === "340afc7287da8a0f");
  const model = flow.find((item) => item.id === "bab53ec5bc81ddf9");
  const fleet = flow.find((item) => item.id === "ccbc75521418607a");
  const safe = flow.find((item) => item.id === "b5a9c1e7d3f20468");
  assert.match(command.func, /maintenance:tls-prepare-all/);
  assert.match(command.func, /action: "tls-prepare"/);
  assert.match(model.func, /tls-preparation-result/);
  assert.match(model.func, /privateKeyIncludedInMessage/);
  for (const value of ["toggleTlsFilter('dns-gate')", "visibleFleetTlsRows", "Inventory-IP", "Resolved DNS IP", "dns-inventory-ip-mismatch", "ERR_TLS_VERIFY_TIMEOUT", "prepared-manual-upload"]) assert.match(safe.format, new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  for (const value of ["Inventory-/Gerätename", "Device-ID", "Erzeugter DNS-Name", "Aufgelöste DNS-IP", "Status-/Reason-Code", "dns-inventory-ip-mismatch", "ERR_TLS_VERIFY_TIMEOUT", "tlsPreparation"]) assert.match(fleet.format, new RegExp(value));
});

test("manual export helper is host-local, root-only, non-overwriting, and keeps the private key out of Node-RED", () => {
  const helper = fs.readFileSync(path.join(__dirname, "..", "tools", "easyrsa", "shelly-pki-export-manual"), "utf8");
  const installer = fs.readFileSync(path.join(__dirname, "..", "tools", "easyrsa", "install-host-service.sh"), "utf8");
  assert.match(helper, /EUID.*-eq 0/);
  assert.match(helper, /Refusing to overwrite existing path/);
  assert.match(helper, /install .*0600.*server\.key/);
  assert.match(helper, /Do not place server\.key in Node-RED messages/);
  assert.match(installer, /\/usr\/local\/sbin\/shelly-pki-export-manual/);
});
