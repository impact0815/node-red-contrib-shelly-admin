"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { BackupRepository } = require("../lib/backup-repository");
const { BackupService } = require("../lib/backup-service");
const { ConfigurationRepository, ConfigurationService, diffValues, redactSecrets } = require("../lib/configuration-service");
const { CredentialResolver } = require("../lib/credential-resolver");
const { HttpSession } = require("../lib/http-client");
const { PersistenceQueue } = require("../lib/persistence-queue");
const { reconcileFirmwareUpdate } = require("../lib/runtime");

function device() {
  return { id: "shelly-test", name: "Test", ip: "192.0.2.10", generation: 3, model: "S3SW-001P16EU", application: "Mini1PMG3", reachable: true, deviceClass: "critical", firmware: { current: "2.2.0" }, capabilities: { methods: ["Sys.CreateBackup", "Sys.DownloadBackup", "Sys.UploadBackup", "Sys.RestoreBackup"] } };
}

test("per-device credential profiles keep secrets private and resolve transport by stable id", () => {
  const resolver = new CredentialResolver({
    username: "admin",
    password: "default",
    credentialProfiles: JSON.stringify({ secure: { username: "operator", password: "secret", protocol: "https", tls: { rejectUnauthorized: false } } }),
    deviceCredentials: JSON.stringify({ "shelly-test": "secure" })
  });
  const resolved = resolver.resolve(device());
  assert.equal(resolved.username, "operator");
  assert.equal(resolved.password, "secret");
  assert.equal(resolved.protocol, "https");
  assert.equal(resolved.tls.rejectUnauthorized, false);
  assert.equal(JSON.stringify(resolver.publicSummary()).includes('"secret"'), false);
  assert.equal(JSON.stringify(resolver.publicSummary()).includes("password"), false);
});

test("HTTP session retries a transient 429 and serializes requests per device", async (t) => {
  let calls = 0;
  const server = http.createServer((_request, response) => {
    calls += 1;
    response.setHeader("content-type", "application/json");
    if (calls === 1) { response.statusCode = 429; response.end(JSON.stringify({ error: "busy" })); return; }
    response.end(JSON.stringify({ ok: true, calls }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const session = new HttpSession();
  const result = await session.requestJson(`http://127.0.0.1:${server.address().port}/rpc`, { maxRetries: 2, retryBaseMs: 1 });
  assert.equal(result.data.ok, true);
  assert.equal(calls, 2);
});

test("persistence queue serializes and coalesces snapshots by revision", async () => {
  const writes = [];
  const queue = new PersistenceQueue(async (snapshot, revision) => { await new Promise((resolve) => setTimeout(resolve, 2)); writes.push({ snapshot, revision }); return revision; });
  const first = queue.enqueue({ value: 1 });
  const second = queue.enqueue({ value: 2 });
  const third = queue.enqueue({ value: 3 });
  await Promise.all([first, second, third]);
  await queue.close();
  assert.equal(writes.at(-1).snapshot.value, 3);
  assert.equal(queue.status().persistedRevision, 3);
  assert.ok(writes.length <= 2);
});

test("encrypted native backup is checksummed, retained on disk and keeps its key separate", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "shelly-admin-backup-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const repository = new BackupRepository({ directory, retentionCount: 2, retentionDays: 30 });
  await repository.initialize();
  let statuses = 0;
  const client = {
    listMethods: async () => device().capabilities.methods,
    systemStatus: async () => ({ backup: { created: ++statuses >= 3 ? 2 : 1 } }),
    createBackup: async () => ({ key: "one-time-key", restart_required: true }),
    reboot: async () => ({}),
    waitReachable: async () => device(),
    downloadBackup: async () => Buffer.from("PK\u0003\u0004native-backup")
  };
  const service = new BackupService(client, repository, { rebootTimeoutMs: 10000 });
  const result = await service.create(device(), { dryRun: false, encrypt: true });
  assert.equal(result.status, "completed");
  assert.equal(result.backup.encrypted, true);
  assert.equal(result.backup.keyAvailable, true);
  assert.equal((await repository.readArchive(result.backup.id)).toString(), "PK\u0003\u0004native-backup");
  assert.equal(await repository.readKey(result.backup.id), "one-time-key");
  assert.equal(JSON.stringify(repository.list()).includes("one-time-key"), false);
  assert.equal(repository.freshness(device().id).fresh, true);
});

test("restore preview checks model, method capability and encryption key without changing the device", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "shelly-admin-restore-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const repository = new BackupRepository({ directory });
  await repository.initialize();
  const stored = await repository.store(device(), Buffer.from("archive"), {}, "key");
  const service = new BackupService({ listMethods: async () => device().capabilities.methods }, repository);
  const plan = await service.restorePlan(device(), stored.id);
  assert.equal(plan.eligible, true);
  assert.equal(plan.compatibility.exactMatch, true);
  assert.equal(plan.encryption.keyAvailable, true);
  assert.equal(plan.changes.firmwareRollback, false);
});

test("canonical redacted snapshots open, update and resolve configuration drift", () => {
  const repository = new ConfigurationRepository();
  const service = new ConfigurationService({}, repository, { desiredState: { critical: { config: { sys: { device: { name: "Expected", password: "hidden" } } } } } });
  const current = { schema: "shelly-admin.configuration-snapshot/1", id: "one", deviceId: device().id, capturedAt: new Date().toISOString(), value: redactSecrets({ config: { sys: { device: { name: "Actual", password: "other" } } } }) };
  repository.record(device().id, current);
  const drift = service.evaluate(device(), current);
  assert.equal(drift.present, true);
  assert.ok(drift.changes.some((change) => change.path.endsWith("name")));
  assert.equal(service.observation(device(), drift).lifecycle, "opened");
  assert.equal(service.observation(device(), drift).lifecycle, "present");
  const expected = { ...current, id: "two", value: redactSecrets({ config: { sys: { device: { name: "Expected", password: "hidden" } } } }) };
  const resolved = service.evaluate(device(), expected);
  assert.equal(resolved.present, false);
  assert.equal(service.observation(device(), resolved).lifecycle, "cleared");
  assert.equal(JSON.stringify(current).includes("other"), false);
  assert.deepEqual(diffValues({ a: 1 }, { a: 1 }), []);
});

test("OTA reconciliation has explicit terminal states after reconnect", () => {
  assert.equal(reconcileFirmwareUpdate({ targetVersion: "v2.2.0", previousVersion: "2.1.0", actualVersion: "2.2.0", reachable: true }).terminalState, "succeeded");
  assert.equal(reconcileFirmwareUpdate({ targetVersion: "2.2.0", previousVersion: "2.1.0", actualVersion: "2.1.0", reachable: true }).terminalState, "failed-old-version");
  assert.equal(reconcileFirmwareUpdate({ targetVersion: "2.2.0", previousVersion: "2.1.0", timedOut: true }).terminalState, "timed-out");
});
