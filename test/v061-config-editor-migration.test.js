"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");

function editorDefinition(file, type) {
  const html = fs.readFileSync(path.join(root, "nodes", file), "utf8");
  const script = html.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/);
  assert.ok(script, `${file}: editor registration script not found`);
  const definitions = new Map();
  const RED = {
    settings: { lang: "en-US" },
    validators: {
      number() {
        return (value) => value !== undefined && value !== null && String(value).trim() !== "" && Number.isFinite(Number(value));
      }
    },
    nodes: { registerType(name, definition) { definitions.set(name, definition); } },
    _: (key) => key
  };
  vm.runInNewContext(script[1], { RED, console }, { filename: file });
  assert.ok(definitions.has(type), `${file}: ${type} was not registered`);
  return definitions.get(type);
}

function validProperties(node, definition, configNodes = new Map()) {
  const invalid = [];
  for (const [name, rule] of Object.entries(definition.defaults || {})) {
    const value = node[name];
    if (rule.required && (value === undefined || value === null || String(value).trim() === "")) {
      invalid.push(name);
      continue;
    }
    if (rule.type && value) {
      const referenced = configNodes.get(String(value));
      if (!referenced || referenced.node.type !== rule.type || !validProperties(referenced.node, referenced.definition).valid) {
        invalid.push(name);
        continue;
      }
    }
    if (typeof rule.validate === "function" && !rule.validate.call(node, value)) invalid.push(name);
  }
  return { valid: invalid.length === 0, invalid };
}

test("0.5.x discovery keeps its existing config-node ID and is editor-valid after upgrade", () => {
  const configDefinition = editorDefinition("shelly-admin-config.html", "shelly-admin-config");
  const discoveryDefinition = editorDefinition("shelly-admin-discovery.html", "shelly-admin-discovery");

  // Representative persisted 0.5.x nodes: none of the 0.6.x transport,
  // backup, snapshot or desired-state properties exist yet.
  const legacyConfig = {
    id: "legacy-shelly-local-id",
    type: "shelly-admin-config",
    name: "Shelly Local",
    targets: "192.168.1.0/24",
    autoSubnets: true
  };
  const legacyDiscovery = {
    id: "legacy-discovery-id",
    type: "shelly-admin-discovery",
    name: "General discovery",
    admin: legacyConfig.id,
    mode: "full",
    scanOnStart: true,
    startDelaySeconds: 2
  };
  const configNodes = new Map([[legacyConfig.id, { node: legacyConfig, definition: configDefinition }]]);

  const configResult = validProperties(legacyConfig, configDefinition);
  assert.deepEqual(configResult.invalid, [], `legacy config invalid: ${configResult.invalid.join(", ")}`);
  assert.equal(validProperties(legacyDiscovery, discoveryDefinition, configNodes).valid, true);

  const originalConfigId = legacyDiscovery.admin;
  legacyDiscovery.admin = legacyConfig.id; // Explicit re-selection in the editor.
  assert.equal(legacyDiscovery.admin, originalConfigId);
  assert.equal(configNodes.get(legacyDiscovery.admin).node, legacyConfig);
  assert.equal(validProperties(legacyDiscovery, discoveryDefinition, configNodes).valid, true);
});

test("0.6.x config fields expose localized inline purpose/default/unit/impact help", () => {
  const html = fs.readFileSync(path.join(root, "nodes", "shelly-admin-config.html"), "utf8");
  const fields = [
    "protocol", "tlsRejectUnauthorized", "tlsCa", "tlsFingerprint256", "credentialProfiles", "deviceCredentials",
    "backupDirectory", "backupRetentionCount", "backupRetentionDays", "backupFreshnessDays", "backupChunkSize",
    "backupRebootTimeoutSeconds", "configurationSnapshotsEnabled", "configurationMaxSnapshots", "desiredState"
  ];
  const en = JSON.parse(fs.readFileSync(path.join(root, "nodes/locales/en-US/shelly-admin-config.json"), "utf8"))["shelly-admin-config"];
  const de = JSON.parse(fs.readFileSync(path.join(root, "nodes/locales/de/shelly-admin-config.json"), "utf8"))["shelly-admin-config"];

  for (const field of fields) {
    assert.match(html, new RegExp(`node-config-input-${field}`), `${field}: editor input missing`);
    assert.match(html, new RegExp(`shelly-admin-config\\.help\\.${field}`), `${field}: inline help missing`);
    for (const [locale, messages] of [["en", en], ["de", de]]) {
      assert.ok(messages.label[field], `${field}: ${locale} label missing`);
      assert.ok(messages.help[field], `${field}: ${locale} help missing`);
      assert.match(messages.help[field], locale === "en" ? /Default:/ : /Standard:/, `${field}: ${locale} default missing`);
    }
  }
  for (const field of ["backupRetentionCount", "backupRetentionDays", "backupFreshnessDays", "backupChunkSize", "backupRebootTimeoutSeconds", "configurationMaxSnapshots"]) {
    assert.match(en.help[field], /Unit:/, `${field}: English unit missing`);
    assert.match(de.help[field], /Einheit:/, `${field}: German unit missing`);
  }
});
