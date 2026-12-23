"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { migrateConfig } = require("../nodes/shelly-admin-config");
const { DeviceSettingsResolver } = require("../lib/device-settings");

const root = path.resolve(__dirname, "..");
const editor = fs.readFileSync(path.join(root, "nodes/shelly-admin-config.html"), "utf8");
const locale = (lang) => JSON.parse(fs.readFileSync(path.join(root, "nodes/locales", lang, "shelly-admin-config.json"), "utf8"))["shelly-admin-config"];

function positions(text, snippets) {
  let previous = -1;
  for (const snippet of snippets) {
    const index = text.indexOf(snippet);
    assert.ok(index > previous, `${snippet} should occur after the preceding section`);
    previous = index;
  }
}

test("category selector is unique and precedes policy, maintenance and actions", () => {
  assert.equal((editor.match(/id="node-config-device-class-select"/g) || []).length, 1);
  positions(editor.slice(editor.indexOf('data-panel="devices"')), [
    'shelly-admin-config.category.heading',
    'id="node-config-device-class-select"',
    'id="node-config-category-name"',
    'id="node-config-category-dashboard-critical"',
    'id="node-config-category-settings-heading"',
    'id="node-config-device-class-fields"',
    'shelly-admin-config.classWindow.membersHeading',
    'id="node-config-device-class-members"',
    'shelly-admin-config.category.manage',
    'id="node-config-category-new-name"',
    'id="node-config-category-up"',
    'id="node-config-category-delete"'
  ]);
  assert.doesNotMatch(editor, /data-i18n="shelly-admin-config.category.actions"/);
  assert.match(editor, /node\._shellyCategoryTransferId === id && count > 0/);
  assert.match(editor, /refreshCategoryControls\(node, id\)/);
});

test("device configuration contains the five requested sections in working editor order", () => {
  positions(editor.slice(editor.indexOf('data-panel="devices"')), [
    'shelly-admin-config.deviceSettings.deviceOverrides',
    'shelly-admin-config.deviceSettings.selectDevice',
    'id="node-config-device-dropdown"',
    'shelly-admin-config.deviceSettings.identityLocation',
    'id="node-config-device-display-name"',
    'id="node-config-device-room"',
    'id="node-config-device-floor"',
    'id="node-config-device-original-name"',
    'shelly-admin-config.deviceSettings.categoryAssignment',
    'id="node-config-device-class"',
    'shelly-admin-config.deviceSettings.devicePolicies',
    'id="node-config-device-overrides"',
    'id="node-config-device-effective"',
    'shelly-admin-config.deviceSettings.deviceStatus',
    'id="node-config-device-runtime"'
  ]);
  assert.match(editor, /renderDeviceRuntime\(node, id\)/);
  assert.match(editor, /"#node-config-device-original-name"\)\.text\(identity\.name/);
});

test("EN and DE labels are complete; inheritance labels are contextual, not stored values", () => {
  const expected = {
    "en-US": ["Categories & Devices", "Category configuration", "Select category", "Category name", "Mark as critical", "Category policies: {{name}}", "Assigned devices & maintenance", "Add, reorder or delete categories", "Device configuration", "Select device", "Device identity & location", "Category assignment", "Device-specific policies", "Device status & maintenance", "Use general settings", "Use category settings"],
    de: ["Kategorien & Geräte", "Kategoriekonfiguration", "Kategorie auswählen", "Kategoriename", "Als kritisch markieren", "Kategorierichtlinien: {{name}}", "Zugeordnete Geräte & Wartung", "Kategorien hinzufügen, sortieren oder löschen", "Gerätekonfiguration", "Gerät auswählen", "Geräteidentität & Standort", "Kategoriezuordnung", "Gerätespezifische Richtlinien", "Gerätestatus & Wartung", "Allgemeine Einstellungen verwenden", "Kategorieeinstellungen verwenden"]
  };
  for (const lang of Object.keys(expected)) {
    const l = locale(lang);
    const actual = [l.tab.deviceSettings, l.category.heading, l.category.edit, l.category.name, l.category.dashboardCritical, l.category.settingsFor, l.classWindow.membersHeading, l.category.manage, l.deviceSettings.deviceOverrides, l.deviceSettings.selectDevice, l.deviceSettings.identityLocation, l.deviceSettings.categoryAssignment, l.deviceSettings.devicePolicies, l.deviceSettings.deviceStatus, l.deviceSettings.useGeneralSettings, l.deviceSettings.useCategorySettings];
    assert.deepEqual(actual, expected[lang]);
    assert.equal(Object.hasOwn(l.category, "actions"), false);
    assert.match(l.category.settingsFor.replace("{{name}}", "Gen1"), /Gen1/);
  }
  assert.match(editor, /hostSelector === "#node-config-device-class-fields" \? "useGeneralSettings" : "useCategorySettings"/);
  assert.match(editor, /if \(\$\(this\)\.prop\("checked"\)\) delete values\[field\.key\]/);
  assert.match(editor, /node\._shellyClassSettings\[classId\]/);
  assert.match(editor, /entry\.overrides/);
});

test("upgrade retains device IDs, flags, presentation metadata, assignments, and policy resolution", () => {
  const devices = { "synthetic-id": { deviceClass: "critical", displayName: "Boiler", room: "Utility", floor: "KG", overrides: { notifyOffline: false } } };
  const categories = [{ id: "critical", name: "Gen1", dashboardCritical: true, order: 0 }, { id: "standard", name: "Standard", dashboardCritical: false, order: 1 }];
  const classSettings = { critical: { pollIntervalSeconds: 120 } };
  const input = { id: "existing-config", deviceCategories: JSON.stringify({ schema: "shelly-admin.device-categories/1", categories }), deviceSettings: JSON.stringify(devices), deviceClassSettings: JSON.stringify(classSettings) };
  const migrated = migrateConfig(input);
  assert.equal(migrated.id, input.id);
  assert.equal(migrated.deviceSettings, input.deviceSettings);
  assert.equal(migrated.deviceClassSettings, input.deviceClassSettings);
  const resolved = new DeviceSettingsResolver({ pollIntervalSeconds: 60, notifyOffline: true }, classSettings, devices, migrated.deviceCategories).resolve("synthetic-id");
  assert.equal(resolved.deviceClass, "critical");
  assert.equal(resolved.categoryName, "Gen1");
  assert.equal(resolved.dashboardCritical, true);
  assert.equal(resolved.effective.pollIntervalSeconds, 120);
  assert.equal(resolved.effective.notifyOffline, false);
  assert.equal(resolved.displayName, "Boiler");
  assert.equal(resolved.room, "Utility");
  assert.equal(resolved.floor, "KG");
});

test("release examples preserve dashboard safety code and document current workflow", () => {
  const flow = JSON.parse(fs.readFileSync(path.join(root, "examples/08-dashboard-safe-change-tls.json"), "utf8"));
  const guide = flow.find(n => n.id === "comment-guide-105-08");
  assert.match(guide.info, /Categories & Devices/);
  assert.match(guide.info, /second switching confirmation/);
  const app = flow.find(n => n.name === "Shelly Flotten-Dashboard");
  assert.match(app.format, /isCritical\(d\)/);
  const model = flow.find(n => n.name === "Dashboard-Modell erzeugen");
  assert.match(model.func, /dashboardCritical/);
  const gate = flow.find(n => n.name === "Befehl prüfen & weiterleiten");
  assert.match(gate.func, /dashboardCritical/);
  const categoryFlow = JSON.parse(fs.readFileSync(path.join(root, "examples/09-category-management-1.0.7.json"), "utf8"));
  assert.ok(categoryFlow.some(n => n.type === "comment" && /Select category/.test(n.name)));
  assert.ok(categoryFlow.some(n => n.type === "comment" && /Device configuration/.test(n.info)));
  assert.ok(categoryFlow.some(n => n.type === "shelly-admin-config"));
});
