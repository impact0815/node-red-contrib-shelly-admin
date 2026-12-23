"use strict";

/**
 * 1.1.0 TLS fleet list: a read-only check without CA distinguishes "no HTTPS"
 * from "HTTPS not verifiable", the dashboard never leaves every device at
 * "unknown", and example 08 runs the read-only check automatically.
 * Identifiers are synthetic.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const vm = require("node:vm");
const { TlsCertificateService } = require("../lib/tls-certificate-service");

const FLOW = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "examples", "08-dashboard-safe-change-tls.json"), "utf8"));
const byName = (name) => FLOW.find((node) => node.name === name);

function service() {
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

test("tls-plan without a CA reports Gen1 as missing without probing", async () => {
  const plan = await service().plan({ id: "gen1-synthetic", ip: "192.0.2.40", generation: 1, reachable: true });
  assert.equal(plan.observed.status, "missing");
  assert.equal(plan.observed.verified, false);
  assert.ok(plan.reasons.includes("ca-unavailable"));
});

test("tls-plan without a CA probes port 443 read-only and reports a closed port as missing", async (t) => {
  if (await port443Open()) return t.skip("port 443 is open on this machine");
  const plan = await service().plan({ id: "gen2-synthetic", ip: "127.0.0.1", generation: 2, reachable: true });
  assert.equal(plan.observed.status, "missing");
  assert.equal(plan.observed.verified, false);
  assert.equal(plan.observed.caTrusted, null, "nothing is trusted without a CA");
});

function card(safeDevices, devices, active = null) {
  const template = byName("Backup & Konfigurationszentrale").format;
  const script = template.slice(template.indexOf("<script>") + 8, template.indexOf("</script>"));
  const box = { module: {}, window: { innerWidth: 1280, innerHeight: 800 }, navigator: { language: "de-DE", languages: ["de-DE", "de"] } };
  vm.runInNewContext(script.replace("export default", "module.exports ="), box);
  const component = box.module.exports;
  const self = { lang: "de", nowTs: Date.now(), msg: { payload: { devices, safeChange: { devices: safeDevices, active } } } };
  const view = new Proxy(self, {
    get(target, key) {
      if (key in target) return target[key];
      if (component.computed && component.computed[key]) return component.computed[key].call(view);
      if (component.methods && component.methods[key]) return component.methods[key].bind(view);
      if (key === "i18n") return component.data.call(view).i18n;
      return undefined;
    }
  });
  return view;
}

const devices = [
  { id: "g1", name: "Plug", gen: 1, ip: "192.0.2.41" },
  { id: "g2", name: "Lamp", gen: 2, ip: "192.0.2.42" },
  { id: "g3", name: "Desk", gen: 3, ip: "192.0.2.43" }
];

test("dashboard 08: without results Gen1 is unsupported and the others are 'not checked yet'", () => {
  const view = card({}, devices);
  const rows = view.fleetTlsRows;
  assert.equal(view.tlsOutcomeLabel(rows[0]), "nicht unterstützt");
  assert.equal(view.tlsOutcomeLabel(rows[1]), "noch nicht geprüft");
  assert.equal(rows[1].reasonCode, "not-checked");
  assert.match(view.tlsNextAction(rows[1]), /TLS-Status aller Geräte neu prüfen/);
  assert.equal(view.fleetTlsSummary.unsupported, 1);
  assert.equal(view.tlsLastCheck.never, true);
  assert.match(view.tlsLastCheck.text, /Shelly → Dashboard Wartung Ergebnis/);
});

test("dashboard 08: checked devices show 'without HTTPS' or 'not verifiable' and the last check time", () => {
  const at = new Date().toISOString();
  const view = card({
    g2: { tlsPlan: { capability: { supported: false, reason: "firmware-below-2.0.0" }, observed: { status: "missing" } }, tlsStatus: { status: "missing" }, tlsOutcome: { status: "unsupported", outcome: "unsupported", reason: "firmware-below-2.0.0", at } },
    g3: { tlsPlan: { capability: { supported: true }, observed: { status: "unverified" } }, tlsStatus: { status: "unverified" }, tlsOutcome: { status: "skipped", outcome: "not-eligible", reason: "automation-disabled", at } }
  }, devices);
  const rows = view.fleetTlsRows;
  assert.equal(view.tlsOutcomeLabel(rows[2]), "HTTPS nicht verifizierbar");
  assert.equal(rows[2].kind, "warn");
  assert.match(view.tlsNextAction(rows[2]), /CA-Datei und PKI-Broker/);
  assert.equal(view.fleetTlsSummary.unverified, 1);
  assert.equal(view.fleetTlsSummary.unknown, 0);
  assert.equal(view.tlsLastCheck.never, false);
  assert.match(view.tlsLastCheck.text, /Letzte TLS-Prüfung: gerade eben \(2 Geräte mit Ergebnis\)/);
  const running = card({}, devices, { action: "tls-plan", processed: 4, total: 27 });
  assert.equal(running.tlsLastCheck.text, "TLS-Prüfung läuft: 4 von 27 Geräten …");
});

test("dashboard 08: the read-only TLS check runs after start and daily, and tls-prepare results are kept", () => {
  const inject = FLOW.find((node) => node.id === "b9c0a11e5d3f4a03");
  assert.equal(inject.type, "inject");
  assert.equal(inject.once, true);
  assert.equal(inject.crontab, "30 03 * * *");
  assert.deepEqual(JSON.parse(inject.payload), { target: "maintenance", action: "tls-plan-all" });
  assert.deepEqual(inject.wires, [[byName("Befehl prüfen & weiterleiten").id]]);
  assert.match(byName("Shelly-Modell aktualisieren").func, /"tls-plan", "tls-prepare", "tls-deploy"/);
});
