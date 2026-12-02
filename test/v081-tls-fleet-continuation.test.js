"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { ShellyAdminRuntime } = require("../lib/runtime");
const { TlsCertificateService } = require("../lib/tls-certificate-service");

function device(id, overrides = {}) {
  return {
    id,
    name: id,
    ip: `192.0.2.${10 + Number(overrides.index || 0)}`,
    generation: 3,
    reachable: true,
    deviceClass: "standard",
    firmware: { current: "2.2.1" },
    ...overrides
  };
}

function tlsPlan(current, options = {}) {
  const verified = options.verified === true;
  const capability = options.capability || {
    supported: true,
    reason: null,
    generation: current.generation,
    firmware: current.firmware && current.firmware.current,
    minimumFirmware: "2.0.0",
    missingMethods: [],
    requiredMethods: ["Shelly.PutHTTPServerCert", "Shelly.PutHTTPServerKey"],
    nextAction: "certificate-deployment-available"
  };
  return {
    schema: "shelly-admin.tls-plan/1",
    timestamp: new Date().toISOString(),
    planId: `plan-${current.id}`,
    device: current,
    eligible: options.eligible !== false,
    reasons: options.reasons || [],
    capability,
    dnsGate: options.dnsGate || { matched: true, reason: null },
    observed: {
      status: verified ? "valid" : "missing",
      verified,
      caTrusted: verified,
      hostnameMatched: verified,
      checkedAt: new Date().toISOString()
    },
    desired: { dnsSans: [`${current.id}.home.arpa`], ipSans: [current.ip] }
  };
}

function runtimeHarness() {
  const devices = [
    device("gen1", { index: 1, generation: 1, firmware: { current: "1.14.0" } }),
    device("old-plus", { index: 2, generation: 2, firmware: { current: "1.7.6" } }),
    device("secure", { index: 3 }),
    device("verify-timeout", { index: 4 }),
    device("remaining-a", { index: 5 }),
    device("remaining-b", { index: 6 })
  ];
  const deployed = [];
  const progress = [];
  const runtime = Object.create(ShellyAdminRuntime.prototype);
  runtime.policies = [];
  runtime.config = { tlsAutomation: { rebootTimeoutMs: 120000 }, maintenanceRunTimeoutMs: 600000 };
  runtime.inventory = {
    applyPolicies() {},
    applyDeviceSettings() {},
    list() { return devices; }
  };
  runtime.getDeviceSettingsResolver = () => null;
  runtime.maintenanceHistory = [];
  runtime.operationCoordinator = null;
  runtime.reportMaintenanceProgress = ShellyAdminRuntime.prototype.reportMaintenanceProgress.bind(runtime);
  runtime.emitSafely = () => {};
  runtime.save = async () => {};
  runtime.tlsCertificateService = {
    async plan(current) {
      if (current.id === "gen1") return tlsPlan(current, {
        eligible: false,
        reasons: ["generation-1"],
        capability: { supported: false, reason: "generation-1", generation: 1, firmware: "1.14.0", minimumFirmware: "2.0.0", missingMethods: ["Shelly.PutHTTPServerCert", "Shelly.PutHTTPServerKey"] }
      });
      if (current.id === "old-plus") return tlsPlan(current, {
        eligible: false,
        reasons: ["firmware-below-2.0.0"],
        capability: { supported: false, reason: "firmware-below-2.0.0", generation: 2, firmware: "1.7.6", minimumFirmware: "2.0.0", firmwareBelowMinimum: true, missingMethods: ["Shelly.PutHTTPServerCert", "Shelly.PutHTTPServerKey"] }
      });
      return tlsPlan(current, { verified: current.id === "secure" || deployed.includes(current.id) });
    },
    async deploy(current) {
      deployed.push(current.id);
      if (current.id === "verify-timeout") {
        throw Object.assign(new Error(`HTTPS validation failed for ${current.id}`), { code: "ERR_TLS_VERIFY_TIMEOUT", retryable: true });
      }
      return {
        schema: "shelly-admin.tls-deployment-result/1",
        timestamp: new Date().toISOString(),
        completedAt: new Date().toISOString(),
        state: "succeeded",
        device: current,
        certificate: { fingerprintSha256: current.id.padEnd(64, "b").slice(0, 64), notAfter: "2027-11-29T00:00:00.000Z", dnsSans: [`${current.id}.home.arpa`], ipSans: [current.ip] },
        verification: { status: "valid", verified: true, caTrusted: true, hostnameMatched: true, dnsSanMatched: true, ipSanMatched: true, fingerprintMatched: true, identityMatched: true }
      };
    }
  };
  return { runtime, devices, deployed, progress };
}

test("failFast:false records ERR_TLS_VERIFY_TIMEOUT and continues every selected TLS device", async () => {
  const { runtime, deployed, progress } = runtimeHarness();
  const result = await runtime.maintainCertificates({
    action: "tls-deploy",
    deploymentMode: "missing-only",
    allowAll: true,
    confirmed: true,
    requireConfirmation: true,
    failFast: false,
    onProgress: (item) => progress.push(item)
  });

  assert.deepEqual(deployed, ["verify-timeout", "remaining-a", "remaining-b"]);
  assert.deepEqual(result.results.map((item) => item.status), ["unsupported", "unsupported", "skipped", "failed", "completed", "completed"]);
  assert.deepEqual(result.results.map((item) => item.outcome), ["unsupported", "unsupported", "already-secure", "verification-failed", "updated", "updated"]);
  assert.deepEqual(result.summary, {
    selected: 6,
    processed: 6,
    completed: 5,
    updated: 2,
    failed: 1,
    unsupported: 2,
    skipped: 3,
    alreadySecure: 1,
    prepared: 0,
    manualUploadRequired: 0,
    verified: 3,
    rechecked: 2,
    unprocessed: 0,
    errors: 0,
    timeouts: 1,
    dryRun: 0,
    checked: 6,
    eligible: 4,
    dnsGateFailed: 0,
    outcome: "completed-with-issues"
  });
  assert.equal(result.completion.unprocessed, 0);
  assert.deepEqual(result.completion.unprocessedDevices, []);
  assert.equal(result.lifecycle.processed, 6);
  assert.equal(result.lifecycle.unprocessed, 0);
  assert.equal(result.lifecycle.unsupported, 2);
  assert.equal(result.lifecycle.alreadySecure, 1);
  assert.equal(result.lifecycle.rechecked, 2);
  assert.equal(result.maxSimultaneouslyUnavailable, 1);
  assert.equal(progress.at(-1).final, true);
  assert.equal(progress.at(-2).processed, 6);
});

test("failFast:true marks every unstarted TLS device as not processed and preserves accounting", async () => {
  const { runtime } = runtimeHarness();
  const result = await runtime.maintainCertificates({
    action: "tls-deploy",
    deploymentMode: "missing-only",
    allowAll: true,
    confirmed: true,
    failFast: true
  });

  assert.equal(result.summary.selected, 6);
  assert.equal(result.summary.processed, 4);
  assert.equal(result.summary.completed, 3);
  assert.equal(result.summary.failed, 1);
  assert.equal(result.summary.unprocessed, 2);
  assert.equal(result.results.length, 6);
  assert.deepEqual(result.results.slice(4).map((item) => item.outcome), ["not-processed", "not-processed"]);
  assert.ok(result.results.slice(4).every((item) => item.reason === "fail-fast"));
  assert.deepEqual(result.completion.unprocessedDevices.map((item) => item.id), ["remaining-a", "remaining-b"]);
  assert.equal(result.lifecycle.unprocessed, 2);
});

test("TLS certificate capability requires firmware 2.0.0+ and both advertised RPC methods", async () => {
  let methodQueries = 0;
  const service = new TlsCertificateService({
    client: { async listMethods() { methodQueries += 1; return []; } },
    options: {}
  });
  const required = ["Shelly.PutHTTPServerCert", "Shelly.PutHTTPServerKey"];

  const gen1 = await service.capability(device("g1", { generation: 1, firmware: { current: "1.14.0" }, capabilities: { methods: required } }));
  assert.equal(gen1.supported, false);
  assert.equal(gen1.reason, "generation-1");
  assert.equal(methodQueries, 0);

  const oldFirmware = await service.capability(device("g2-old", { generation: 2, firmware: { current: "1.7.6" }, capabilities: { methods: required } }));
  assert.equal(oldFirmware.supported, false);
  assert.equal(oldFirmware.reason, "firmware-below-2.0.0");
  assert.equal(oldFirmware.firmwareBelowMinimum, true);
  assert.match(oldFirmware.message, /1\.7\.6.*2\.0\.0/);

  const missingRpc = await service.capability(device("g2-missing", { generation: 2, firmware: { current: "2.0.0" }, capabilities: { methods: [required[0]] } }));
  assert.equal(missingRpc.supported, false);
  assert.equal(missingRpc.reason, "methods-not-advertised");
  assert.deepEqual(missingRpc.missingMethods, [required[1]]);

  const capable = await service.capability(device("g3", { generation: 3, firmware: { current: "2.2.1" }, capabilities: { methods: required } }));
  assert.equal(capable.supported, true);
  assert.equal(capable.reason, null);
  assert.deepEqual(capable.missingMethods, []);
});

test("node message failFast:false overrides a true editor setting", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "nodes", "shelly-admin-maintenance.js"), "utf8");
  assert.match(source, /msg\.failFast !== undefined \? msg\.failFast === true : config\.failFast === true/);
  assert.doesNotMatch(source, /msg\.failFast === true \|\| config\.failFast === true/);
});

test("dashboard exposes TLS outcome categories, capability explanations and next actions", () => {
  const flow = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "examples", "08-dashboard-safe-change-tls.json"), "utf8"));
  const model = flow.find((node) => node.id === "bab53ec5bc81ddf9");
  const fleet = flow.find((node) => node.id === "ccbc75521418607a");
  const safe = flow.find((node) => node.id === "b5a9c1e7d3f20468");
  assert.match(model.func, /state\.tlsOutcome/);
  assert.match(model.func, /minimumFirmware/);
  assert.match(model.func, /unprocessed: num\(p\.summary\.unprocessed\)/);
  for (const value of ["already-secure", "unsupported", "dns-gate-failed", "verification-failed", "not-processed"]) {
    assert.match(fleet.format, new RegExp(value));
    assert.match(safe.format, new RegExp(value));
  }
  assert.match(fleet.format, /tlsCapabilityReason/);
  assert.match(fleet.format, /tlsNextAction/);
  assert.match(safe.format, /tlsLegend/);
  assert.match(safe.format, /tlsUnsupportedCount/);
  assert.match(safe.format, /tlsNotProcessedCount/);
});
