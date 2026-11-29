"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");

test("0.7 dashboard exposes TLS plan/deploy and non-empty severity toasts", () => {
  const flow = JSON.parse(fs.readFileSync(path.join(root, "examples", "08-dashboard-safe-change-tls.json"), "utf8"));
  const command = flow.find((node) => node.type === "function" && node.name === "Befehl prüfen & weiterleiten");
  const result = flow.find((node) => node.type === "function" && node.name === "Maintenance-Ergebnis + Firmware-Refresh");
  const model = flow.find((node) => node.type === "function" && node.name === "Shelly-Modell aktualisieren");
  const safe = flow.find((node) => node.type === "ui-template" && node.name === "Backup & Konfigurationszentrale");
  const fleet = flow.find((node) => node.type === "ui-template" && node.name === "Shelly Flotten-Dashboard");
  assert.ok(command && result && model && safe && fleet);
  assert.match(command.func, /case "maintenance:tls-plan"/);
  assert.match(command.func, /case "maintenance:tls-deploy"/);
  assert.match(command.func, /fallbackDe/);
  assert.match(result.func, /negativePlan/);
  assert.match(result.func, /severity/);
  assert.match(model.func, /state\.tlsPlan/);
  assert.match(model.func, /semanticDrift/);
  assert.match(safe.format, /Easy-RSA-HTTPS-Zertifikat/);
  assert.match(safe.format, /capabilityReason/);
  assert.match(safe.format, /commandText/);
  assert.match(fleet.format, /Command failed without details/);
  assert.doesNotMatch(safe.format, /private_key_pem/);
});

test("0.7 config editor keeps the existing config-node type and adds migration-safe TLS fields", () => {
  const html = fs.readFileSync(path.join(root, "nodes", "shelly-admin-config.html"), "utf8");
  const source = fs.readFileSync(path.join(root, "nodes", "shelly-admin-config.js"), "utf8");
  assert.match(html, /registerType\("shelly-admin-config"/);
  for (const field of ["tlsAutomationEnabled", "pkiSocketPath", "pkiCaPath", "pkiDnsSuffix", "pkiValidDays", "pkiRenewBeforeDays", "pkiRequireFreshBackup"]) {
    assert.match(html, new RegExp(`node-config-input-${field}`));
    assert.match(source, new RegExp(`${field}:`));
  }
  assert.match(source, /tlsAutomationEnabled: false/);
});
