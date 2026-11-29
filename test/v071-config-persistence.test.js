"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const { normalizeConfig } = require("../lib/runtime");
const { migrateConfig } = require("../nodes/shelly-admin-config");

const root = path.resolve(__dirname, "..");
const configId = "fdf7289dd829149e";
const tlsFields = [
  "tlsAutomationEnabled",
  "pkiSocketPath",
  "pkiCaPath",
  "pkiDnsSuffix",
  "pkiIncludeIpSan",
  "pkiValidDays",
  "pkiRenewBeforeDays",
  "pkiChunkSize",
  "pkiRebootTimeoutSeconds",
  "pkiHandshakeTimeoutSeconds",
  "pkiBrokerTimeoutSeconds",
  "pkiRequireFreshBackup"
];

function loadEditor(fieldNames = tlsFields) {
  const html = fs.readFileSync(path.join(root, "nodes", "shelly-admin-config.html"), "utf8");
  const script = html.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/);
  assert.ok(script, "config editor registration script not found");

  const fields = new Map(fieldNames.map((name) => [name, { value: "", checked: false }]));
  fields.set("deviceClassSettings", { value: "", checked: false });
  fields.set("deviceSettings", { value: "", checked: false });
  const definitions = new Map();
  const window = {};
  const RED = {
    settings: { lang: "en-US" },
    validators: { number() { return (value) => Number.isFinite(Number(value)); } },
    nodes: { registerType(name, definition) { definitions.set(name, definition); } },
    _: (key) => key
  };

  function $(selector) {
    const prefix = "#node-config-input-";
    const name = typeof selector === "string" && selector.startsWith(prefix) ? selector.slice(prefix.length) : null;
    const state = name === null ? undefined : fields.get(name);
    return {
      length: state ? 1 : 0,
      prop(property, value) {
        if (!state || property !== "checked") return undefined;
        if (arguments.length > 1) { state.checked = Boolean(value); return this; }
        return state.checked;
      },
      val(value) {
        if (!state) return arguments.length ? this : undefined;
        if (arguments.length) { state.value = value; return this; }
        return state.value;
      }
    };
  }

  vm.runInNewContext(script[1], { RED, $, window, console }, { filename: "shelly-admin-config.html" });
  return { definition: definitions.get("shelly-admin-config"), fields, helpers: window.shellyAdminConfigEditor };
}

function setEditorValue(fields, name, value) {
  const state = fields.get(name);
  assert.ok(state, `${name}: editor input missing from test harness`);
  if (typeof value === "boolean") state.checked = value;
  else state.value = String(value);
}

function editorValue(fields, name, boolean) {
  const state = fields.get(name);
  assert.ok(state, `${name}: editor input missing from test harness`);
  return boolean ? state.checked : state.value;
}

function configuredNode() {
  return {
    id: configId,
    type: "shelly-admin-config",
    name: "Shelly administration",
    tlsAutomationEnabled: false,
    pkiSocketPath: "/run/shelly-pki/broker.sock",
    pkiCaPath: "/etc/shelly-pki/ca.crt",
    pkiDnsSuffix: "home.arpa",
    pkiIncludeIpSan: false,
    pkiValidDays: 365,
    pkiRenewBeforeDays: 30,
    pkiChunkSize: 3000,
    pkiRebootTimeoutSeconds: 120,
    pkiHandshakeTimeoutSeconds: 5,
    pkiBrokerTimeoutSeconds: 15,
    pkiRequireFreshBackup: false,
    deviceClassSettings: "{}",
    deviceSettings: "{}"
  };
}

test("0.7.1 saves, exports and reloads every Easy-RSA setting without changing IDs or references", () => {
  const { definition, fields, helpers } = loadEditor();
  assert.ok(definition);
  assert.deepEqual(Array.from(helpers.tlsConfigFields), tlsFields);

  const config = configuredNode();
  helpers.applyNewConfigDefaults(config);
  helpers.applyNumericDefaults(config);
  assert.equal(editorValue(fields, "tlsAutomationEnabled", true), false);
  assert.equal(editorValue(fields, "pkiDnsSuffix", false), "home.arpa");

  const expected = {
    tlsAutomationEnabled: true,
    pkiSocketPath: "/run/shelly-pki/broker.sock",
    pkiCaPath: "/etc/shelly-pki/ca.crt",
    pkiDnsSuffix: "schulte.local",
    pkiIncludeIpSan: true,
    pkiValidDays: 400,
    pkiRenewBeforeDays: 45,
    pkiChunkSize: 3072,
    pkiRebootTimeoutSeconds: 150,
    pkiHandshakeTimeoutSeconds: 7,
    pkiBrokerTimeoutSeconds: 20,
    pkiRequireFreshBackup: true
  };
  for (const [name, value] of Object.entries(expected)) setEditorValue(fields, name, value);

  definition.oneditsave.call(config);
  for (const [name, value] of Object.entries(expected)) assert.equal(config[name], value, `${name}: saved value`);

  const flow = [
    config,
    { id: "discovery-existing", type: "shelly-admin-discovery", admin: configId },
    { id: "monitor-existing", type: "shelly-admin-monitor", admin: configId },
    { id: "maintenance-existing", type: "shelly-admin-maintenance", admin: configId }
  ];
  const exported = JSON.stringify(flow);
  const reloadedFlow = JSON.parse(exported);
  const reloaded = reloadedFlow[0];
  assert.equal(reloaded.id, configId);
  assert.deepEqual(reloadedFlow.slice(1).map((node) => node.admin), [configId, configId, configId]);
  for (const [name, value] of Object.entries(expected)) assert.equal(reloaded[name], value, `${name}: exported value`);

  const reopened = loadEditor();
  reopened.helpers.applyNewConfigDefaults(reloaded);
  reopened.helpers.applyNumericDefaults(reloaded);
  assert.equal(editorValue(reopened.fields, "tlsAutomationEnabled", true), true);
  assert.equal(editorValue(reopened.fields, "pkiDnsSuffix", false), "schulte.local");
  for (const [name, value] of Object.entries(expected)) {
    const actual = editorValue(reopened.fields, name, typeof value === "boolean");
    assert.equal(typeof value === "number" ? Number(actual) : actual, value, `${name}: reloaded editor value`);
  }

  const runtime = normalizeConfig(migrateConfig(reloaded));
  assert.equal(runtime.tlsAutomation.enabled, true);
  assert.equal(runtime.tlsAutomation.dnsSuffix, "schulte.local");
  assert.equal(runtime.tlsAutomation.socketPath, expected.pkiSocketPath);
  assert.equal(runtime.tlsAutomation.caPath, expected.pkiCaPath);
  assert.equal(runtime.tlsAutomation.includeIpSan, true);
  assert.equal(runtime.tlsAutomation.validDays, expected.pkiValidDays);
  assert.equal(runtime.tlsAutomation.renewBeforeDays, expected.pkiRenewBeforeDays);
  assert.equal(runtime.tlsAutomation.chunkSize, expected.pkiChunkSize);
  assert.equal(runtime.tlsAutomation.rebootTimeoutMs, expected.pkiRebootTimeoutSeconds * 1000);
  assert.equal(runtime.tlsAutomation.handshakeTimeoutMs, expected.pkiHandshakeTimeoutSeconds * 1000);
  assert.equal(runtime.tlsAutomation.brokerTimeoutMs, expected.pkiBrokerTimeoutSeconds * 1000);
  assert.equal(runtime.tlsAutomation.requireFreshBackup, true);
});

test("0.7.1 save helpers never overwrite persisted TLS values when an editor input is unavailable", () => {
  const { definition } = loadEditor([]);
  const config = { ...configuredNode(), tlsAutomationEnabled: true, pkiDnsSuffix: "schulte.local" };
  definition.oneditsave.call(config);
  assert.equal(config.tlsAutomationEnabled, true);
  assert.equal(config.pkiDnsSuffix, "schulte.local");
});

test("0.7.0 configurations retain their safe migration defaults and runtime compatibility", () => {
  const migrated = migrateConfig({ id: configId, type: "shelly-admin-config", name: "0.7.0 existing" });
  assert.equal(migrated.tlsAutomationEnabled, false);
  assert.equal(migrated.pkiDnsSuffix, "home.arpa");
  const runtime = normalizeConfig(migrated);
  assert.equal(runtime.tlsAutomation.enabled, false);
  assert.equal(runtime.tlsAutomation.dnsSuffix, "home.arpa");
  assert.equal(runtime.tlsAutomation.socketPath, "/run/shelly-pki/broker.sock");
  assert.equal(runtime.tlsAutomation.caPath, "/etc/shelly-pki/ca.crt");
});
