"use strict";

/**
 * 1.1.0 backup user interface: editor-only admin routes, the read-only
 * `backup-list` maintenance action, the editor "Backups" tab and the
 * dashboard backup overview in example 08. All data is synthetic.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { EventEmitter } = require("node:events");
const { BackupRepository } = require("../lib/backup-repository");
const { registerBackupRoutes } = require("../lib/backup-http-admin");
const { ShellyAdminRuntime } = require("../lib/runtime");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const syntheticPassphrase = "synthetic recovery passphrase for tests";

async function repositoryWithBackup(t) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "synthetic-backup-ui-"));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  const repo = new BackupRepository({ directory: path.join(dir, "repo") });
  await repo.initialize();
  const record = await repo.store({ id: "synthetic-device-1", name: "Synthetic Plug" }, Buffer.from("synthetic-archive"), {}, "synthetic-secret");
  return { dir, repo, record };
}

function fakeRed(node, permissions = {}) {
  const routes = new Map();
  const checked = [];
  const RED = {
    auth: {
      needsPermission(permission) {
        return (_request, response, next) => {
          checked.push(permission);
          if (permissions[permission] === false) return response.status(401).json({ error: "unauthorized" });
          return next();
        };
      }
    },
    httpAdmin: { post(url, ...handlers) { routes.set(url, handlers); } },
    nodes: { getNode: (id) => (id === "cfg" ? node : null) }
  };
  return { RED, routes, checked };
}

async function call(routes, action, body, headers = {}) {
  const handlers = routes.get(`/shelly-admin/config/:id/backup/${action}`);
  assert.ok(handlers, `route ${action} registered`);
  const request = { params: { id: "cfg" }, body, secure: false, headers: { host: "nodered.test:1880", "x-requested-with": "XMLHttpRequest", ...headers } };
  const response = {
    statusCode: 200, body: null, headers: {},
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    set(key, value) { this.headers[key] = value; return this; }
  };
  for (const handler of handlers) {
    let advanced = false;
    await handler(request, response, () => { advanced = true; });
    if (!advanced) break;
  }
  return response;
}

test("backup admin routes separate read and write permissions", async (t) => {
  const { repo } = await repositoryWithBackup(t);
  const node = { runtime: { ready: Promise.resolve(), backupRepository: repo } };
  const { RED, routes, checked } = fakeRed(node, { "shelly-admin.write": false });
  assert.equal(registerBackupRoutes(RED), true);
  const list = await call(routes, "list", {});
  assert.equal(list.statusCode, 200);
  assert.equal(list.body.backups.length, 1);
  assert.equal(list.headers["Cache-Control"], "no-store");
  const download = await call(routes, "download", { id: list.body.backups[0].id });
  assert.equal(download.statusCode, 401, "download requires write permission");
  assert.deepEqual(checked, ["shelly-admin.read", "shelly-admin.write"]);
});

test("backup admin routes reject cross-origin requests and missing deployment", async (t) => {
  const { repo } = await repositoryWithBackup(t);
  const { RED, routes } = fakeRed({ runtime: { ready: Promise.resolve(), backupRepository: repo } });
  registerBackupRoutes(RED);
  assert.equal((await call(routes, "list", {}, { "x-requested-with": "" })).body.error.code, "ERR_BACKUP_ORIGIN");
  assert.equal((await call(routes, "list", {}, { origin: "http://attacker.test" })).body.error.code, "ERR_BACKUP_ORIGIN");
  assert.equal((await call(routes, "list", {}, { "sec-fetch-site": "cross-site" })).statusCode, 403);
  const { RED: other, routes: missing } = fakeRed(null);
  registerBackupRoutes(other);
  const result = await call(missing, "list", {});
  assert.equal(result.statusCode, 404);
  assert.equal(result.body.error.code, "ERR_NODE_NOT_DEPLOYED");
});

test("backup admin routes: export, recovery key, inspect and confirmed import round trip", async (t) => {
  const { dir, repo, record } = await repositoryWithBackup(t);
  const { RED, routes } = fakeRed({ runtime: { ready: Promise.resolve(), backupRepository: repo } });
  registerBackupRoutes(RED);
  const download = await call(routes, "download", { id: record.id });
  assert.equal(download.statusCode, 200);
  assert.equal(download.body.requiresKey, true);
  assert.match(download.body.filename, /\.shellybackup$/);
  const decoded = Buffer.from(download.body.contentBase64, "base64").toString("utf8");
  assert.ok(!decoded.includes("synthetic-secret"), "offline file must never contain the key");

  assert.equal((await call(routes, "recovery", { id: record.id, passphrase: "short" })).body.error.code, "ERR_RECOVERY_PASSWORD_POLICY");
  const recovery = await call(routes, "recovery", { id: record.id, passphrase: syntheticPassphrase });
  assert.equal(recovery.statusCode, 200);
  assert.ok(!JSON.stringify(recovery.body).includes("synthetic-secret"));

  const fresh = new BackupRepository({ directory: path.join(dir, "fresh") });
  await fresh.initialize();
  const { RED: redFresh, routes: freshRoutes } = fakeRed({ runtime: { ready: Promise.resolve(), backupRepository: fresh } });
  registerBackupRoutes(redFresh);
  const inspected = await call(freshRoutes, "inspect", { contentBase64: download.body.contentBase64 });
  assert.equal(inspected.statusCode, 200);
  assert.equal(inspected.body.metadata.deviceId, "synthetic-device-1");
  assert.equal(inspected.body.requiresKey, true);
  assert.equal(fresh.list().length, 0, "inspect must not register anything");

  assert.equal((await call(freshRoutes, "import", { contentBase64: download.body.contentBase64 })).body.error.code, "ERR_BACKUP_CONFIRM");
  assert.equal((await call(freshRoutes, "import", { contentBase64: download.body.contentBase64, confirm: true })).body.error.code, "ERR_RECOVERY_KEY_REQUIRED");
  const wrong = await call(freshRoutes, "import", { contentBase64: download.body.contentBase64, confirm: true, recoveryEnvelope: recovery.body.envelope, passphrase: "synthetic wrong passphrase value" });
  assert.equal(wrong.body.error.code, "ERR_RECOVERY_AUTH_FAILED");
  const imported = await call(freshRoutes, "import", { contentBase64: download.body.contentBase64, confirm: true, recoveryEnvelope: recovery.body.envelope, passphrase: syntheticPassphrase });
  assert.equal(imported.statusCode, 200);
  assert.equal(imported.body.importedOffline, true);
  const duplicate = await call(freshRoutes, "import", { contentBase64: download.body.contentBase64, confirm: true, recoveryEnvelope: recovery.body.envelope, passphrase: syntheticPassphrase });
  assert.equal(duplicate.statusCode, 409);
  assert.equal(duplicate.body.error.code, "ERR_BACKUP_DUPLICATE");
  assert.equal((await call(freshRoutes, "inspect", { contentBase64: "not base64!" })).body.error.code, "ERR_BACKUP_FORMAT");
});

test("runtime.listBackups returns metadata only and classifies every inventory device", async (t) => {
  const { repo } = await repositoryWithBackup(t);
  const old = await repo.store({ id: "synthetic-device-2", name: "Old" }, Buffer.from("synthetic-archive-2"), {});
  repo.records.find((item) => item.id === old.id).capturedAt = new Date(Date.now() - 60 * 86400000).toISOString();
  const context = {
    ready: Promise.resolve(),
    backupRepository: repo,
    backupService: { freshnessDays: 30 },
    inventory: { list: () => [{ id: "synthetic-device-1", name: "Plug" }, { id: "synthetic-device-2", name: "Old" }, { id: "synthetic-device-3", name: "New" }] }
  };
  const result = await ShellyAdminRuntime.prototype.listBackups.call(context, {});
  assert.equal(result.schema, "shelly-admin.backup-list/1");
  assert.equal(result.state, undefined, "overview must not look like a maintenance run");
  assert.equal(result.runId, undefined);
  assert.deepEqual({ fresh: result.summary.fresh, stale: result.summary.stale, missing: result.summary.missing }, { fresh: 1, stale: 1, missing: 1 });
  const serialized = JSON.stringify(result);
  for (const forbidden of ["archive\"", "keyRef", "directory", "synthetic-secret", repo.directory]) assert.ok(!serialized.includes(forbidden), `must not expose ${forbidden}`);
  assert.equal(result.backups[0].keyAvailable, true);
});

test("maintenance node answers backup-list on output 1 even while a run is active", async () => {
  const registered = [];
  const RED = {
    nodes: {
      createNode(node) {
        const emitter = new EventEmitter();
        node.on = emitter.on.bind(emitter); node.emit = emitter.emit.bind(emitter);
        node.sent = []; node.status = () => {}; node.send = (messages) => node.sent.push(messages);
        node.warn = () => {}; node.error = () => {};
      },
      getNode: () => ({ runtime: { listBackups: async () => ({ schema: "shelly-admin.backup-list/1", action: "backup-list", summary: { backups: 0 } }) } }),
      registerType(name, constructor) { registered.push({ name, constructor }); }
    }
  };
  require("../nodes/shelly-admin-maintenance")(RED);
  const node = new registered[0].constructor({ admin: "cfg", scheduleHours: 0 });
  node.running = true;
  await new Promise((resolve, reject) => node.emit("input", { action: "backup-list" }, null, (error) => (error ? reject(error) : resolve())));
  assert.equal(node.sent.length, 1);
  assert.equal(node.sent[0][0].topic, "shelly-admin/maintenance/backup-list");
  assert.equal(node.sent[0][0].payload.schema, "shelly-admin.backup-list/1");
});

test("editor Backups tab keeps passphrases out of storage and has complete translations", () => {
  const html = read("nodes/shelly-admin-config.html");
  assert.ok(html.includes('data-tab="backups"'));
  assert.ok(html.includes('data-panel="backups"'));
  for (const id of ["node-config-backup-pass1", "node-config-backup-pass2", "node-config-backup-import-pass"]) {
    assert.match(html, new RegExp(`type="password" id="${id}"`), `${id} must be a password field`);
  }
  const script = html.slice(html.indexOf("var BACKUP_MAX_FILE_BYTES"), html.indexOf("function activateConfigTab"));
  assert.ok(!/localStorage|sessionStorage|console\./.test(script), "backup UI must not persist or log data");
  assert.ok(script.includes("backupClearPassphrases"), "passphrases are cleared after use");
  assert.ok(html.includes("oneditcancel"), "in-memory backup data is dropped when the dialog closes");
  const flatten = (value, prefix = "") => Object.entries(value).flatMap(([key, item]) => (item && typeof item === "object" ? flatten(item, `${prefix}${key}.`) : [`${prefix}${key}`]));
  const de = JSON.parse(read("nodes/locales/de/shelly-admin-config.json"))["shelly-admin-config"];
  const en = JSON.parse(read("nodes/locales/en-US/shelly-admin-config.json"))["shelly-admin-config"];
  assert.deepEqual(flatten(de.backup).sort(), flatten(en.backup).sort());
  assert.ok(de.tab.backups && en.tab.backups);
  const used = [...html.matchAll(/shelly-admin-config\.backup\.([A-Za-z0-9_.]+)/g)].map((match) => match[1]);
  const fromScript = [...script.matchAll(/backupText\(node, "([A-Za-z0-9_.]+)"/g)].map((match) => match[1]);
  const keys = new Set(flatten(de.backup));
  for (const key of [...used, ...fromScript]) {
    if (key.endsWith(".")) continue; // dynamic prefixes (field.*, error.*) are covered by the key comparison above
    assert.ok(keys.has(key), `missing translation shelly-admin-config.backup.${key}`);
  }
});

test("dashboard 08 requests, routes and stores the read-only backup overview", () => {
  const flow = JSON.parse(read("examples/08-dashboard-safe-change-tls.json"));
  const byName = (name) => flow.find((node) => node.name === name);
  const command = byName("Befehl prüfen & weiterleiten");
  const result = byName("Maintenance-Ergebnis + Firmware-Refresh");
  const model = byName("Shelly-Modell aktualisieren");
  const inject = byName("Sicherungsübersicht laden (Start + alle 15 min)");
  const maintenanceLink = flow.find((node) => node.type === "link out" && node.name === "Befehl an Maintenance");
  assert.ok(inject && inject.once === true && inject.props.some((prop) => prop.p === "action" && prop.v === "backup-list"));
  assert.deepEqual(inject.wires, [[maintenanceLink.id]]);
  assert.equal(result.outputs, 4);
  assert.deepEqual(result.wires[3], [maintenanceLink.id]);

  const flowStore = new Map();
  const runFunction = (source, msg) => {
    const sandbox = {
      msg, result: undefined,
      node: { status() {}, send() {}, warn() {}, error() {} },
      flow: { get: (key) => flowStore.get(key), set: (key, value) => flowStore.set(key, value) },
      context: { get() {}, set() {} },
      setTimeout() {}
    };
    vm.runInNewContext(`result = (function(){${source}\n})()`, sandbox);
    return sandbox.result;
  };
  const out = runFunction(command.func, { payload: { target: "maintenance", action: "backup-list" } });
  assert.deepEqual(JSON.parse(JSON.stringify(out[2])), { action: "backup-list" });

  const overview = {
    schema: "shelly-admin.backup-list/1", action: "backup-list", timestamp: "2026-12-12T10:00:00.000Z", freshnessDays: 30,
    summary: { backups: 1, devices: 2, fresh: 1, stale: 0, missing: 1 },
    fleet: [{ deviceId: "synthetic-device-1", state: "fresh", ageDays: 1 }, { deviceId: "synthetic-device-3", state: "missing", ageDays: null }],
    backups: [{ id: "b1", deviceId: "synthetic-device-1", size: 10, encrypted: true, keyAvailable: true, archive: "b1.zip", keyRef: "stored-separately", contentBase64: "c3ludGhldGlj" }]
  };
  const routed = runFunction(result.func, { topic: "shelly-admin/maintenance/backup-list", payload: overview });
  assert.equal(routed.length, 4);
  assert.equal(routed[0].payload, overview);
  assert.ok(routed.slice(1).every((item) => item === null), "overview must not trigger refreshes");
  assert.equal(flowStore.get("shellyLastCommand"), undefined, "overview must not raise a toast");

  const saved = new Map();
  const modelSandbox = {
    msg: { source: "maint", payload: overview }, result: undefined,
    node: { status() {} },
    flow: { get: (key) => saved.get(key), set: (key, value) => saved.set(key, value) },
    context: { get() {}, set() {} }
  };
  vm.runInNewContext(`result = (function(){${model.func}\n})()`, modelSandbox);
  assert.deepEqual(JSON.parse(JSON.stringify(modelSandbox.result)), { trigger: true });
  const repository = saved.get("shellyDash").safeChange.repository;
  assert.equal(repository.summary.missing, 1);
  assert.equal(repository.backups[0].id, "b1");
  for (const forbidden of ["archive", "keyRef", "contentBase64"]) assert.ok(!(forbidden in repository.backups[0]), `${forbidden} must not reach the browser`);
  assert.equal(saved.get("shellyDash").runs && saved.get("shellyDash").runs.maintenance, undefined);

  const template = flow.find((node) => node.name === "Backup & Konfigurationszentrale").format;
  assert.ok(template.includes("sc-repo") && template.includes("refreshBackups"));
  assert.ok(!/step[123]: 'T\d/.test(template) && !template.includes(">P2<"), "no internal ticket numbers in the UI");
  assert.ok(template.includes("tlsNextAction: 'Nächster Schritt'") && template.includes("tlsNextAction: 'Next step'"));
});
