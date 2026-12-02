"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { TlsCertificateService, validateIssuedMaterial } = require("../lib/tls-certificate-service");
const { certificatePem, privateKeyPem, caCertificatePem, fingerprintSha256 } = require("./tls-test-material");

function canary() {
  return {
    id: "shelly1pmmini-aabbccddeeff",
    name: "TLS Canary",
    ip: "192.0.2.42",
    generation: 3,
    reachable: true,
    model: "Mini1PMG3",
    application: "Plus1PMMini",
    firmware: { current: "2.2.1" },
    capabilities: { methods: ["Shelly.PutHTTPServerCert", "Shelly.PutHTTPServerKey"] }
  };
}

function issuedMaterial(overrides = {}) {
  return {
    request_id: "deploy-test",
    pki_name: "shelly-test",
    certificate_pem: certificatePem,
    private_key_pem: privateKeyPem,
    ca_certificate_pem: caCertificatePem,
    sha256_fingerprint: fingerprintSha256,
    not_after: "Nov 26 18:09:56 2036 GMT",
    algorithm: "EC",
    curve: "prime256v1",
    ...overrides
  };
}

function deploymentHarness(overrides = {}) {
  const calls = [];
  const uploaded = new Map();
  let issues = 0;
  let reboots = 0;
  let uploadIndex = 0;
  const client = {
    async probe() { return canary(); },
    async rpcPost(_host, method, params) {
      calls.push({ method, params: { ...params }, rebooted: reboots });
      const previous = params.append ? uploaded.get(method) || "" : "";
      const value = previous + params.data;
      uploaded.set(method, value);
      uploadIndex += 1;
      const reportedLength = typeof overrides.reportedLength === "function"
        ? overrides.reportedLength({ method, params, value, uploadIndex })
        : Buffer.byteLength(value);
      const finalKey = method === "Shelly.PutHTTPServerKey" && Buffer.byteLength(value) === Buffer.byteLength(privateKeyPem);
      return { data: { len: reportedLength, restart_required: finalKey && overrides.acceptPair !== false } };
    },
    async reboot() {
      assert.equal(uploaded.get("Shelly.PutHTTPServerCert"), certificatePem);
      assert.equal(uploaded.get("Shelly.PutHTTPServerKey"), privateKeyPem);
      reboots += 1;
      return { requestedAt: new Date().toISOString() };
    },
    connection() { return { username: "admin", password: "" }; },
    async request() { return { data: { id: canary().id } }; }
  };
  const backups = {
    async capability() { return { supported: true, restoreSupported: true, reason: null }; },
    freshness() { return { state: "fresh", fresh: true, ageDays: 1, latest: { id: "backup-1", capturedAt: new Date().toISOString(), sha256: "a".repeat(64) } }; },
    async create() { throw new Error("fresh backup must be reused"); }
  };
  const broker = {
    async health() { return { status: "ok" }; },
    async issueCertificate() {
      issues += 1;
      if (overrides.issueDelayMs) await new Promise((resolve) => setTimeout(resolve, overrides.issueDelayMs));
      return issuedMaterial(overrides.material);
    }
  };
  const service = new TlsCertificateService({
    client,
    backupService: backups,
    brokerClient: broker,
    resolveDns: async () => [{ address: canary().ip, family: 4 }],
    options: { enabled: true, dnsSuffix: "home.arpa", includeIpSan: true, requireFreshBackup: true, chunkSize: 512 }
  });
  service.loadCaCertificate = async () => ({ ok: true, pem: caCertificatePem });
  service.inspectHttps = async (_device, _desired, _ca, options = {}) => {
    if (!options.verifyIdentity) return { status: "missing", verified: false, error: { code: "ECONNREFUSED", message: "not configured" } };
    return {
      status: "valid",
      verified: true,
      caTrusted: overrides.caTrusted !== false,
      hostnameMatched: overrides.dnsSanMatched !== false,
      dnsSanMatched: overrides.dnsSanMatched !== false,
      ipSanMatched: overrides.ipSanMatched !== false,
      fingerprintMatched: overrides.fingerprintMatched !== false,
      identityMatched: overrides.identityMatched !== false,
      fingerprintSha256
    };
  };
  return { service, calls, uploaded, issueCount: () => issues, rebootCount: () => reboots };
}

test("chunk upload uses ordered POST bodies and reconstructs every byte", async () => {
  const calls = [];
  let stored = "";
  const service = new TlsCertificateService({
    client: {
      async rpcPost(_host, method, params) {
        assert.equal(method, "Shelly.PutHTTPServerCert");
        calls.push({ ...params });
        stored = params.append ? stored + params.data : params.data;
        return { data: { len: Buffer.byteLength(stored), restart_required: false } };
      }
    },
    options: { chunkSize: 512 }
  });
  const payload = `-----BEGIN CERTIFICATE-----\n${"A".repeat(1400)}\n-----END CERTIFICATE-----\n`;
  const result = await service.uploadPem(canary(), "Shelly.PutHTTPServerCert", payload);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls.map((item) => item.append), [false, true, true]);
  assert.equal(calls.map((item) => item.data).join(""), payload);
  assert.equal(stored, payload);
  assert.deepEqual(result, { response: { len: Buffer.byteLength(payload), restart_required: false }, bytes: Buffer.byteLength(payload), chunks: 3, complete: true });
});

test("private-key upload reports the actual bootstrap transport", async () => {
  const client = {
    async rpcPost(_host, _method, params) {
      return {
        data: { len: Buffer.byteLength(params.data), restart_required: true },
        connection: { protocol: "http" }
      };
    }
  };
  const service = new TlsCertificateService({ client, options: { chunkSize: 4096 } });
  const result = await service.uploadPem(canary(), "Shelly.PutHTTPServerKey", "synthetic-key-data");
  assert.equal(result.transport, "http");
  assert.equal(result.complete, true);
});

test("certificate is complete before key upload; incomplete intermediate pair is not rejected", async () => {
  const harness = deploymentHarness();
  const result = await harness.service.deploy(canary());
  assert.equal(result.state, "succeeded");
  assert.equal(result.upload.complete, true);
  assert.equal(result.upload.certificateChunks, 2);
  assert.equal(result.upload.keyChunks, 1);
  assert.deepEqual(harness.calls.map((item) => item.method), [
    "Shelly.PutHTTPServerCert",
    "Shelly.PutHTTPServerCert",
    "Shelly.PutHTTPServerKey"
  ]);
  assert.equal(harness.calls[0].params.append, false);
  assert.equal(harness.calls[1].params.append, true);
  assert.equal(harness.calls[2].params.append, false);
  assert.equal(harness.issueCount(), 1);
  assert.equal(harness.rebootCount(), 1);
});

test("concurrent duplicate deployment reuses one in-flight attempt and issues one certificate", async () => {
  const harness = deploymentHarness({ issueDelayMs: 20 });
  const [first, second] = await Promise.all([
    harness.service.deploy(canary()),
    harness.service.deploy(canary())
  ]);
  assert.strictEqual(first, second);
  assert.equal(harness.issueCount(), 1);
  assert.equal(harness.rebootCount(), 1);
});

test("reboot is gated on complete byte counts and final matching-pair acceptance", async (t) => {
  await t.test("length mismatch blocks key upload and reboot", async () => {
    const harness = deploymentHarness({
      reportedLength({ value, uploadIndex }) { return Buffer.byteLength(value) - (uploadIndex === 1 ? 1 : 0); }
    });
    await assert.rejects(harness.service.deploy(canary()), { code: "ERR_TLS_UPLOAD_LENGTH" });
    assert.equal(harness.calls.filter((item) => item.method === "Shelly.PutHTTPServerKey").length, 0);
    assert.equal(harness.rebootCount(), 0);
    assert.equal(harness.issueCount(), 1);
  });

  await t.test("final key rejection blocks reboot", async () => {
    const harness = deploymentHarness({ acceptPair: false });
    await assert.rejects(harness.service.deploy(canary()), { code: "ERR_TLS_CERT_KEY_REJECTED" });
    assert.equal(harness.rebootCount(), 0);
    assert.equal(harness.issueCount(), 1);
  });
});

test("issued material is matched, CA-verified, SAN-checked and canonicalized before upload", () => {
  const desired = { dnsName: "tls-canary.home.arpa", dnsSans: ["tls-canary.home.arpa"], ipSans: ["192.0.2.42"] };
  const material = validateIssuedMaterial(issuedMaterial({ certificate_pem: `Easy-RSA human-readable preamble\n${certificatePem}` }), desired, caCertificatePem);
  assert.equal(material.certificatePem, certificatePem);
  assert.equal(material.privateKeyPem, privateKeyPem);
  assert.equal(material.fingerprintSha256, fingerprintSha256);
  assert.throws(
    () => validateIssuedMaterial(issuedMaterial({ private_key_pem: "-----BEGIN PRIVATE KEY-----\nMA==\n-----END PRIVATE KEY-----\n" }), desired, caCertificatePem),
    (error) => ["ERR_TLS_ISSUED_MATERIAL", "ERR_TLS_CERT_KEY_MISMATCH"].includes(error.code)
  );
});

test("post-reboot validation requires CA, DNS SAN, IP SAN, fingerprint and device identity", async (t) => {
  for (const [name, option, code] of [
    ["CA trust", "caTrusted", "ERR_TLS_CA_VERIFY"],
    ["DNS SAN", "dnsSanMatched", "ERR_TLS_DNS_SAN"],
    ["IP SAN", "ipSanMatched", "ERR_TLS_IP_SAN"],
    ["fingerprint", "fingerprintMatched", "ERR_TLS_FINGERPRINT"],
    ["device identity", "identityMatched", "ERR_TLS_IDENTITY"]
  ]) {
    await t.test(name, async () => {
      const harness = deploymentHarness({ [option]: false });
      await assert.rejects(harness.service.deploy(canary()), { code });
      assert.equal(harness.rebootCount(), 1);
      assert.equal(harness.issueCount(), 1);
    });
  }
});
