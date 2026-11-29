"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {
  ShellyAdminRuntime,
  isTlsAlreadySecure,
  normalizeTlsDeploymentMode
} = require("../lib/runtime");

function device(id, ip) {
  return { id, name: id, ip, generation: 3, reachable: true, deviceClass: "standard" };
}

function planFor(current, verified) {
  return {
    schema: "shelly-admin.tls-plan/1",
    timestamp: new Date().toISOString(),
    planId: `plan-${current.id}`,
    device: current,
    eligible: true,
    reasons: [],
    observed: {
      status: verified ? "valid" : "missing",
      verified,
      caTrusted: verified,
      hostnameMatched: verified,
      fingerprintSha256: verified ? current.id.padEnd(64, "a").slice(0, 64) : null,
      notAfter: verified ? "2027-11-29T00:00:00.000Z" : null,
      checkedAt: new Date().toISOString()
    },
    desired: { dnsSans: [`${current.id}.home.arpa`], ipSans: [current.ip] }
  };
}

function runtimeHarness(initiallyVerified = []) {
  const devices = [device("secure", "192.0.2.10"), device("missing", "192.0.2.11")];
  const verified = new Set(initiallyVerified);
  const deployed = [];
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
  runtime.reportMaintenanceProgress = () => {};
  runtime.save = async () => {};
  runtime.tlsCertificateService = {
    async plan(current) { return planFor(current, verified.has(current.id)); },
    async deploy(current) {
      deployed.push(current.id);
      verified.add(current.id);
      return {
        schema: "shelly-admin.tls-deployment-result/1",
        timestamp: new Date().toISOString(),
        completedAt: new Date().toISOString(),
        state: "succeeded",
        device: current,
        certificate: {
          fingerprintSha256: current.id.padEnd(64, "b").slice(0, 64),
          notAfter: "2027-11-29T00:00:00.000Z",
          dnsSans: [`${current.id}.home.arpa`],
          ipSans: [current.ip]
        },
        verification: {
          status: "valid",
          verified: true,
          caTrusted: true,
          hostnameMatched: true,
          dnsSanMatched: true,
          ipSanMatched: true,
          fingerprintMatched: true,
          identityMatched: true
        }
      };
    }
  };
  return { runtime, deployed };
}

test("TLS fleet deployment modes are explicit and fail closed", () => {
  assert.equal(normalizeTlsDeploymentMode("missing-only", "tls-deploy"), "missing-only");
  assert.equal(normalizeTlsDeploymentMode("force", "tls-deploy"), "force");
  assert.equal(normalizeTlsDeploymentMode(undefined, "tls-deploy"), "selected");
  assert.throws(() => normalizeTlsDeploymentMode("everything", "tls-deploy"), { code: "ERR_TLS_DEPLOYMENT_MODE" });
  assert.equal(isTlsAlreadySecure(planFor(device("a", "192.0.2.1"), true)), true);
  assert.equal(isTlsAlreadySecure(planFor(device("a", "192.0.2.1"), false)), false);
});

test("missing-only deploys only devices without verified HTTPS and rechecks the result", async () => {
  const { runtime, deployed } = runtimeHarness(["secure"]);
  const result = await runtime.maintainCertificates({
    action: "tls-deploy",
    deploymentMode: "missing-only",
    allowAll: true,
    confirmed: true,
    requireConfirmation: true,
    failFast: false
  });
  assert.deepEqual(deployed, ["missing"]);
  assert.equal(result.deploymentMode, "missing-only");
  assert.equal(result.summary.alreadySecure, 1);
  assert.equal(result.summary.rechecked, 1);
  assert.equal(result.summary.verified, 2);
  assert.deepEqual(result.results.map((item) => item.status), ["skipped", "completed"]);
  assert.equal(result.results[0].reason, "tls-already-verified");
  assert.equal(result.results[1].response.tlsStatus.verified, true);
  assert.equal(result.results[1].response.recheck.observed.verified, true);
});

test("force mode re-creates and deploys certificates for every selected device", async () => {
  const { runtime, deployed } = runtimeHarness(["secure", "missing"]);
  const result = await runtime.maintainCertificates({
    action: "tls-deploy",
    deploymentMode: "force",
    allowAll: true,
    confirmed: true,
    requireConfirmation: true,
    failFast: false
  });
  assert.deepEqual(deployed, ["secure", "missing"]);
  assert.equal(result.summary.updated, 2);
  assert.equal(result.summary.rechecked, 2);
  assert.equal(result.summary.verified, 2);
  assert.ok(result.results.every((item) => item.status === "completed"));
});

test("fleet mode cannot be activated without explicit all-device scope", async () => {
  const { runtime } = runtimeHarness([]);
  await assert.rejects(runtime.maintainCertificates({
    action: "tls-deploy",
    deploymentMode: "force",
    confirmed: true
  }), { code: "ERR_TLS_FLEET_SCOPE" });
});

test("dashboard flow exposes both fleet rollout modes and TLS evidence", () => {
  const flow = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "examples", "08-dashboard-safe-change-tls.json"), "utf8"));
  const command = flow.find((node) => node.id === "340afc7287da8a0f");
  const model = flow.find((node) => node.id === "bab53ec5bc81ddf9");
  const safeUi = flow.find((node) => node.id === "b5a9c1e7d3f20468");
  const fleetUi = flow.find((node) => node.id === "ccbc75521418607a");
  assert.match(command.func, /maintenance:tls-deploy-missing/);
  assert.match(command.func, /deploymentMode: "missing-only"/);
  assert.match(command.func, /maintenance:tls-redeploy-all/);
  assert.match(command.func, /deploymentMode: "force"/);
  assert.match(model.func, /state\.tlsStatus/);
  assert.match(model.func, /response\.recheck/);
  assert.match(safeUi.format, /TLS-FLOTTENROLLOUT/);
  assert.match(safeUi.format, /tlsDeployMissing/);
  assert.match(safeUi.format, /tlsRedeployAll/);
  assert.match(fleetUi.format, /HTTPS-Zertifikat/);
  assert.match(fleetUi.format, /tlsState \(d\)/);
});
