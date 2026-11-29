"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { BackupService } = require("../lib/backup-service");
const { ConfigurationRepository, ConfigurationService, diffValues } = require("../lib/configuration-service");
const { TlsCertificateService } = require("../lib/tls-certificate-service");
const { certificatePem, privateKeyPem, caCertificatePem, fingerprintSha256 } = require("./tls-test-material");

function device(overrides = {}) {
  return {
    id: "shelly1pmmini-aabbccddeeff",
    name: "TLS Canary",
    ip: "192.0.2.42",
    generation: 3,
    reachable: true,
    model: "Mini1PMG3",
    application: "Plus1PMMini",
    firmware: { current: "2.2.1" },
    capabilities: { methods: [
      "Shelly.PutHTTPServerCert", "Shelly.PutHTTPServerKey",
      "Sys.CreateBackup", "Sys.DownloadBackup"
    ] },
    ...overrides
  };
}

test("cfg_rev remains revision evidence but is excluded from semantic drift", () => {
  const repository = new ConfigurationRepository();
  const baseline = {
    id: "base",
    deviceId: "dev1",
    configRevision: 10,
    value: { config: { sys: { cfg_rev: 10, device: { name: "Hall" } } } }
  };
  repository.record("dev1", baseline, { setBaseline: true });
  const service = new ConfigurationService({}, repository);
  const revisionOnly = service.evaluate({ id: "dev1", deviceClass: "standard" }, {
    id: "now",
    deviceId: "dev1",
    configRevision: 11,
    value: { config: { sys: { cfg_rev: 11, device: { name: "Hall" } } } }
  });
  assert.equal(revisionOnly.present, false);
  assert.deepEqual(revisionOnly.changes, []);
  assert.deepEqual(revisionOnly.ignoredPaths, ["config.sys.cfg_rev"]);
  assert.deepEqual(revisionOnly.revision, {
    path: "config.sys.cfg_rev",
    baseline: 10,
    current: 11,
    changed: true,
    usableAsTrigger: true,
    semanticDrift: false
  });

  const semantic = service.evaluate({ id: "dev1", deviceClass: "standard" }, {
    id: "changed",
    deviceId: "dev1",
    configRevision: 12,
    value: { config: { sys: { cfg_rev: 12, device: { name: "Hall changed" } } } }
  });
  assert.equal(semantic.present, true);
  assert.deepEqual(semantic.changes.map((item) => item.path), ["config.sys.device.name"]);
});

test("diffValues accepts an explicit ignored path list", () => {
  const changes = diffValues({ config: { sys: { cfg_rev: 1, mode: "a" } } }, { config: { sys: { cfg_rev: 2, mode: "b" } } }, { ignoredPaths: ["config.sys.cfg_rev"] });
  assert.deepEqual(changes, [{ path: "config.sys.mode", expected: "a", actual: "b" }]);
});

test("negative backup capability is returned as a readable dry-run plan", async () => {
  const client = {
    async listMethods() { return []; },
    async systemStatus() { throw new Error("must not be called for unsupported device"); }
  };
  const service = new BackupService(client, {}, {});
  const result = await service.create(device({ capabilities: { methods: ["Shelly.GetStatus"] } }), { dryRun: true });
  assert.equal(result.schema, "shelly-admin.backup-plan/1");
  assert.equal(result.eligible, false);
  assert.equal(result.capability.supported, false);
  assert.equal(result.capability.reason, "methods-not-advertised");
  assert.equal(result.status, "unsupported");
});

test("TLS plan and deployment keep private keys out of the public result", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "shelly-tls-test-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const caPath = path.join(directory, "ca.crt");
  await fs.writeFile(caPath, "-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n");
  const rpcCalls = [];
  const uploadedBytes = new Map();
  const client = {
    username: "admin",
    password: "",
    async listMethods() { return device().capabilities.methods; },
    async probe() { return device(); },
    async rpc(_host, method, params) {
      rpcCalls.push({ method, params });
      const next = (params.append ? uploadedBytes.get(method) || "" : "") + params.data;
      uploadedBytes.set(method, next);
      return { data: { len: Buffer.byteLength(next), restart_required: method === "Shelly.PutHTTPServerKey" } };
    },
    async reboot() { return { requestedAt: new Date().toISOString() }; },
    connection() { return { username: "admin", password: "" }; },
    async request() { return { data: { id: device().id } }; }
  };
  const backups = {
    async capability() { return { supported: true, restoreSupported: true, reason: null }; },
    freshness() { return { state: "fresh", fresh: true, ageDays: 1, latest: { id: "backup-1", capturedAt: new Date().toISOString(), sha256: "a".repeat(64) } }; },
    async create() { throw new Error("fresh backup must be reused"); }
  };
  const broker = {
    async health() { return { status: "ok", checks: { ca_private_key: true } }; },
    async issueCertificate(request) {
      return {
        request_id: request.request_id,
        pki_name: request.pki_name,
        certificate_pem: certificatePem,
        private_key_pem: privateKeyPem,
        ca_certificate_pem: caCertificatePem,
        sha256_fingerprint: fingerprintSha256,
        not_after: "Nov 29 15:25:01 2027 GMT",
        algorithm: "EC",
        curve: "prime256v1"
      };
    }
  };
  const service = new TlsCertificateService({
    client,
    backupService: backups,
    brokerClient: broker,
    resolveDns: async () => [{ address: device().ip, family: 4 }],
    options: { enabled: true, caPath, dnsSuffix: "home.arpa", includeIpSan: true, requireFreshBackup: true }
  });
  service.loadCaCertificate = async () => ({ ok: true, pem: caCertificatePem });
  service.inspectHttps = async (_device, _desired, _ca, options = {}) => options.verifyIdentity
    ? { status: "valid", verified: true, caTrusted: true, hostnameMatched: true, dnsSanMatched: true, ipSanMatched: true, fingerprintMatched: true, identityMatched: true, fingerprintSha256: fingerprintSha256, notAfter: "2027-11-29T15:25:01.000Z", remainingDays: 365 }
    : { status: "missing", verified: false, error: { code: "ECONNREFUSED", message: "not configured" } };

  const plan = await service.plan(device());
  assert.equal(plan.eligible, true);
  assert.equal(plan.desired.dnsName, "tls-canary.home.arpa");
  assert.equal(plan.desired.dnsNameSource, "inventory-name");
  assert.equal(plan.dnsGate.matched, true);
  assert.deepEqual(plan.desired.ipSans, ["192.0.2.42"]);
  assert.equal(plan.backupGate.fresh, true);

  const result = await service.deploy(device());
  assert.equal(result.state, "succeeded");
  assert.equal(result.verification.caTrusted, true);
  assert.equal(result.verification.hostnameMatched, true);
  assert.equal(result.verification.identityMatched, true);
  assert.equal(JSON.stringify(result).includes("SECRET"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(result.certificate, "private_key_pem"), false);
  assert.equal(rpcCalls.filter((item) => item.method === "Shelly.PutHTTPServerCert").length, 1);
  assert.equal(rpcCalls.filter((item) => item.method === "Shelly.PutHTTPServerKey").length, 1);
});
