"use strict";

/**
 * 1.1.0 release consolidation: fleet-backup progress, firmware 2.x reason,
 * TLS presence probe without CA, dashboard TLS list, automatic TLS check and
 * shared DE/EN language switching in example 08. Identifiers are synthetic.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const vm = require("node:vm");
const { ShellyAdminRuntime } = require("../lib/runtime");
const { BackupService } = require("../lib/backup-service");
const { TlsCertificateService } = require("../lib/tls-certificate-service");

const FLOW = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "examples", "08-dashboard-safe-change-tls.json"), "utf8"));
const byName = (name) => FLOW.find((node) => node.name === name);

function runtimeWith(devices, create) {
  const progress = [];
  const runtime = Object.create(ShellyAdminRuntime.prototype);
  Object.assign(runtime, {
    config: { maintenanceDeviceTimeoutMs: 30000, maintenanceRunTimeoutMs: 600000 },
    policies: {},
    inventory: { applyPolicies() {}, applyDeviceSettings() {}, list: () => devices },
    getDeviceSettingsResolver: () => null,
    resolveDeviceSettings: () => ({}),
    backupRepository: { list: () => [] },
    backupService: { freshnessDays: 30, freshness: () => ({ state: "missing", fresh: false }), create },
    operationCoordinator: null,
    maintenanceHistory: [],
    emitSafely() {},
    async save() {}
  });
  return { runtime, progress };
}

const DEVICES = [
  { id: "gen1-a", name: "Plug", ip: "192.0.2.21", generation: 1, reachable: true, deviceClass: "standard" },
  { id: "plus-old", name: "Old", ip: "192.0.2.22", generation: 2, reachable: true, deviceClass: "standard", firmware: { current: "1.4.4" } },
  { id: "g3-new", name: "New", ip: "192.0.2.23", generation: 3, reachable: true, deviceClass: "standard", firmware: { current: "2.2.0" } }
];

test("fleet backup progress lists every device up front with state, phase, counters and ETA", async () => {
  const { runtime, progress } = runtimeWith(DEVICES, async (device, options) => {
    if (device.id === "plus-old") return { eligible: false, capability: { supported: false, reason: "firmware-below-2.0.0" } };
    if (options.onProgress) options.onProgress({ phase: "planning", device: { id: device.id } });
    return { schema: "shelly-admin.backup-plan/1", eligible: true };
  });
  const result = await runtime.maintainAdvanced({ action: "backup", allowAll: true, selectors: [], dryRun: true, onProgress: (p) => progress.push(p) });
  const first = progress.find((p) => p.fleetBackup);
  assert.equal(first.fleetBackup.total, 3);
  assert.equal(first.fleetBackup.toBackUp, 2, "Gen1 is skipped without contact");
  assert.deepEqual(first.fleetBackup.devices.map((d) => d.state), ["skipped", "pending", "pending"], "complete list before the first contact");
  const running = progress.find((p) => p.fleetBackup && p.fleetBackup.devices.some((d) => d.state === "running"));
  assert.deepEqual(running.fleetBackup.devices.map((d) => d.state), ["skipped", "running", "pending"]);
  assert.ok(progress.some((p) => p.fleetBackup && p.fleetBackup.current && p.fleetBackup.current.id === "g3-new"));
  const last = progress[progress.length - 1].fleetBackup;
  assert.equal(last.done, 2);
  assert.equal(last.unsupported, 1);
  assert.equal(last.completed, 1);
  assert.equal(last.devices[1].reason, "firmware-below-2.0.0");
  assert.equal(result.results[1].reason, "firmware-below-2.0.0");
  assert.ok(!JSON.stringify(progress).includes("archive"), "no archive data in progress");
});

test("backup capability explains firmware below 2.0.0 but advertised methods win", async () => {
  const service = (methods) => new BackupService({ async listMethods() { return methods; } }, null);
  assert.equal((await service(["Shelly.GetStatus"]).capability({ generation: 2, firmware: { current: "20241011-114455/1.4.4-g6d2a586" } })).reason, "firmware-below-2.0.0");
  assert.equal((await service(["Shelly.GetStatus"]).capability({ generation: 3, firmware: { current: "2.2.0" } })).reason, "methods-not-advertised");
  assert.equal((await service(["Shelly.GetStatus"]).capability({ generation: 2 })).reason, "methods-not-advertised");
  assert.equal((await service(["Sys.CreateBackup", "Sys.DownloadBackup"]).capability({ generation: 2, firmware: { current: "1.4.4" } })).supported, true);
});

function tlsService() {
  return new TlsCertificateService({
    client: { async listMethods() { return ["Shelly.GetStatus"]; } },
    backupService: { async capability() { return { supported: false }; }, freshness() { return { state: "missing" }; } },
    brokerClient: { async health() { return { ok: false }; } },
    resolveDns: async () => [],
    options: { enabled: false, caPath: path.join(__dirname, "no-such-ca.pem"), handshakeTimeoutMs: 1000 }
  });
}

function port443Open() {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port: 443 });
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("error", () => resolve(false));
    socket.setTimeout(1000, () => { socket.destroy(); resolve(true); });
  });
}

test("tls-plan without a CA: Gen1 is not probed, a closed port 443 is reported as missing", async (t) => {
  const gen1 = await tlsService().plan({ id: "gen1-a", ip: "192.0.2.40", generation: 1, reachable: true });
  assert.equal(gen1.observed.status, "missing");
  if (await port443Open()) return t.skip("port 443 is open on this machine");
  const gen2 = await tlsService().plan({ id: "gen2-a", ip: "127.0.0.1", generation: 2, reachable: true });
  assert.equal(gen2.observed.status, "missing");
  assert.equal(gen2.observed.caTrusted, null, "nothing is trusted without a CA");
});

function component(name, payload) {
  const template = byName(name).format;
  const script = template.slice(template.indexOf("<script>") + 8, template.indexOf("</script>"));
  const box = { module: {}, window: { addEventListener() {}, removeEventListener() {}, localStorage: { getItem() { return "de"; }, setItem() {} } }, navigator: { language: "de-DE" } };
  vm.runInNewContext(script.replace("export default", "module.exports ="), box);
  const c = box.module.exports;
  const self = { ...c.data.call({}), nowTs: Date.now(), msg: { payload } };
  self.lang = "de";
  const view = new Proxy(self, {
    get(target, key) {
      if (key in target) return target[key];
      if (c.computed && c.computed[key]) return c.computed[key].call(view);
      if (c.methods && c.methods[key]) return c.methods[key].bind(view);
      return undefined;
    }
  });
  return view;
}

test("dashboard 08: TLS list never leaves everything at 'unknown' and shows the last check", () => {
  const devices = [{ id: "g1", name: "Plug", gen: 1, ip: "192.0.2.41" }, { id: "g2", name: "Lamp", gen: 2, ip: "192.0.2.42" }];
  const view = component("Backup & Konfigurationszentrale", { devices, safeChange: { devices: {} } });
  const rows = view.fleetTlsRows;
  assert.equal(view.tlsOutcomeLabel(rows[0]), "nicht unterstützt");
  assert.equal(view.tlsOutcomeLabel(rows[1]), "noch nicht geprüft");
  assert.equal(view.tlsLastCheck.never, true);
});

test("example 08: automatic read-only TLS check, tls-prepare results kept, shared DE/EN switch", () => {
  const inject = FLOW.find((node) => node.id === "b9c0a11e5d3f4a03");
  assert.equal(inject.crontab, "30 03 * * *");
  assert.deepEqual(JSON.parse(inject.payload), { target: "maintenance", action: "tls-plan-all" });
  assert.deepEqual(inject.wires, [[byName("Befehl prüfen & weiterleiten").id]]);
  assert.match(byName("Shelly-Modell aktualisieren").func, /"tls-plan", "tls-prepare", "tls-deploy"/);
  for (const name of ["Shelly Flotten-Dashboard", "Shelly Übersicht", "Backup & Konfigurationszentrale"]) {
    const format = byName(name).format;
    assert.ok(format.includes("shelly-admin:lang"), `${name} follows the shared language event`);
    assert.ok(format.includes("shellyDashLang"), `${name} keeps the stored language`);
  }
  const groups = FLOW.filter((node) => node.type === "group");
  for (const node of FLOW.filter((n) => n.g)) assert.ok(groups.some((g) => g.id === node.g && g.nodes.includes(node.id)), `group of ${node.id}`);
});
