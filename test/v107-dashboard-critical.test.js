"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { DeviceSettingsResolver, createDeviceCategory, normalizeDeviceCategories } = require("../lib/device-settings");
const { migrateConfig } = require("../nodes/shelly-admin-config");
const { Inventory } = require("../lib/inventory");

const root = path.resolve(__dirname, "..");
const flows = ["06-fleet-dashboard-flowfuse.json", "08-dashboard-safe-change-tls.json"];
const getFlow = file => JSON.parse(fs.readFileSync(path.join(root, "examples", file), "utf8"));
const named = (flow, name) => {
  const item = flow.find(entry => entry.name === name);
  assert.ok(item, `${name} should exist`);
  return item;
};

function execute(flow, name, data, storage) {
  const context = {
    flow: {
      get(key) { return storage.get(key); },
      set(key, value) { storage.set(key, value); }
    },
    node: { status() {} },
    Date, console
  };
  const fn = vm.runInNewContext(`(function (msg) {${named(flow, name).func}\n})`, context);
  return fn(data);
}

function vue(flow) {
  const html = named(flow, "Shelly Flotten-Dashboard").format;
  assert.match(html, /v-if="isCritical\(d\)" class="cls sh-critical-flag"/);
  const script = html.match(/<script>\s*([\s\S]*?)<\/script>/);
  assert.ok(script);
  const sandbox = { module: { exports: {} }, navigator: { language: "en" }, window: { localStorage: { getItem: () => "en" } }, console };
  vm.runInNewContext(script[1].replace("export default", "module.exports ="), sandbox);
  return sandbox.module.exports;
}

test("missing flags migrate using stable IDs, not the visible names; explicit false is preserved", () => {
  const categories = [
    { id: "standard", name: "Everyday" },
    { id: "critical", name: "Gen1" },
    { id: "category-new", name: "Critical" },
    { id: "test", name: "Test" }
  ];
  const config = migrateConfig({ id: "keep-me", deviceCategories: JSON.stringify({ categories }) });
  const normalized = JSON.parse(config.deviceCategories).categories;
  assert.equal(config.id, "keep-me");
  assert.deepEqual(normalized.map(item => [item.id, item.dashboardCritical]), [
    ["standard", false], ["critical", true], ["category-new", false], ["test", false]
  ]);
  categories[1].dashboardCritical = false;
  categories[2].dashboardCritical = true;
  const explicit = normalizeDeviceCategories(categories);
  assert.equal(explicit[1].dashboardCritical, false);
  assert.equal(explicit[2].dashboardCritical, true);
});

test("new categories inherit the critical flag only when settings are copied", () => {
  const existing = [
    { id: "critical", name: "Gen1", dashboardCritical: true },
    { id: "standard", name: "Standard", dashboardCritical: false }
  ];
  const created = createDeviceCategory(existing, {}, { id: "category-5", name: "Some name", copyFromId: "critical" });
  assert.equal(created.categories.at(-1).dashboardCritical, true);
  const defaults = createDeviceCategory(existing, {}, { id: "category-6", name: "Critical" });
  assert.equal(defaults.categories.at(-1).dashboardCritical, false);
  assert.deepEqual(created.classSettings["category-5"], { firmwarePolicy: "disabled", autoRebootEnabled: false, offlineFailureThreshold: 1, notifyOffline: true });
  assert.ok(!Object.hasOwn(created, "deviceSettings"));
});

test("resolver and inventory propagate independent category flag, with room/floor/raw name untouched", () => {
  const categories = [
    { id: "critical", name: "Gen1", dashboardCritical: false },
    { id: "category-5", name: "Critical", dashboardCritical: true }
  ];
  const assignments = { deviceA: { deviceClass: "critical", displayName: "Readable", room: "Kitchen", floor: "EG" }, deviceB: { deviceClass: "category-5", room: "Bath", floor: "OG" } };
  const resolver = new DeviceSettingsResolver({}, {}, assignments, categories);
  assert.equal(resolver.resolve("deviceA").dashboardCritical, false);
  assert.equal(resolver.resolve("deviceB").dashboardCritical, true);
  const inventory = new Inventory();
  inventory.upsert({ id: "deviceA", name: "raw-a", ip: "192.0.2.10" });
  inventory.upsert({ id: "deviceB", name: "raw-b", ip: "192.0.2.11" });
  inventory.applyDeviceSettings(resolver);
  assert.equal(inventory.get("deviceA").dashboardCritical, false);
  assert.equal(inventory.get("deviceB").dashboardCritical, true);
  assert.equal(inventory.get("deviceA").name, "raw-a");
  assert.equal(inventory.get("deviceA").displayName, "Readable");
  assert.equal(inventory.get("deviceA").room, "Kitchen");
  assert.equal(inventory.get("deviceA").floor, "EG");
});

for (const filename of flows) {
  test(`${filename}: critical flag reaches the dashboard and protects switching at the server gate`, () => {
    const flow = getFlow(filename);
    const store = new Map();
    const devices = [
      { id: "a", name: "old-Gen1", deviceClass: "critical", categoryName: "Gen1", dashboardCritical: false, floor: "EG", room: "Kitchen", ip: "192.0.2.10", modelCode: "SHSW-1", online: true },
      { id: "b", name: "custom-Critical", deviceClass: "category-5", categoryName: "Critical", dashboardCritical: true, floor: "OG", room: "Bath", ip: "192.0.2.11", modelCode: "SHSW-1", online: true },
      { id: "c", name: "old-legacy", deviceClass: "critical", ip: "192.0.2.12", modelCode: "SHSW-1", online: true }
    ];
    execute(flow, "Shelly-Modell aktualisieren", { source: "inventory", payload: { devices } }, store);
    const model = store.get("shellyDash");
    for (const id of ["a", "b", "c"]) { model.devices[id].category = "relay"; model.devices[id].channels = [{ id: 0, output: false }]; }
    assert.equal(model.devices.a.dashboardCritical, false);
    assert.equal(model.devices.b.dashboardCritical, true);
    assert.equal(model.devices.c.dashboardCritical, undefined, "legacy device without flag remains unset until runtime migration");
    const projected = execute(flow, "Dashboard-Modell erzeugen", { payload: {} }, store).payload.devices;
    assert.deepEqual(Array.from(projected, item => item.dashboardCritical), [false, true, true]);
    assert.equal(projected[0].floor, "EG");
    assert.equal(projected[1].room, "Bath");

    const app = vue(flow);
    const isCritical = app.methods.isCritical;
    assert.equal(isCritical({ deviceClass: "critical", dashboardCritical: false }), false);
    assert.equal(isCritical({ deviceClass: "category-5", categoryName: "Some name", dashboardCritical: true }), true);
    assert.equal(isCritical({ deviceClass: "category-5", categoryName: "Critical" }), false);
    assert.equal(isCritical({ deviceClass: "critical" }), true);

    const switchCmd = (id, confirm) => execute(flow, "Befehl prüfen & weiterleiten", { payload: { target: "device", action: "switch", id, channel: 0, on: true, confirm } }, store);
    const unprotected = switchCmd("a", false);
    assert.ok(unprotected[4], "renamed legacy category with explicit flag false can switch once");
    const refused = switchCmd("b", false);
    assert.equal(refused[4], null, "protected custom category cannot bypass confirmation");
    assert.match(store.get("shellyLastCommand").en, /second confirmation/);
    const confirmed = switchCmd("b", true);
    assert.ok(confirmed[4], "protected custom category with confirmation can switch");
    const legacy = switchCmd("c", false);
    assert.equal(legacy[4], null, "old persisted entry still requires confirmation");

    // A health message omitting category settings must not erase the inventory flag.
    execute(flow, "Shelly-Modell aktualisieren", { source: "health", payload: { devices: [{ id: "b", name: "custom-Critical", online: true }] } }, store);
    assert.equal(store.get("shellyDash").devices.b.dashboardCritical, true);
  });
}

test("editor has a single prominent selector, contextual policy, and no duplicate persisted UI model", () => {
  const html = fs.readFileSync(path.join(root, "nodes/shelly-admin-config.html"), "utf8");
  assert.equal((html.match(/id="node-config-device-class-select"/g) || []).length, 1);
  assert.match(html, /shelly-category-current/);
  assert.match(html, /node-config-category-settings-heading/);
  assert.match(html, /node-config-category-transfer-row" style="display:none"/);
  assert.match(html, /node\._shellyCategoryTransferId === id && count > 0/);
  assert.match(html, /refreshCategoryControls\(node, id\)/);
  assert.match(html, /"shelly-admin\.device-categories\/1"|shelly-admin\.device-categories\/1/);
  assert.doesNotMatch(html, /node-config-input-categoryUiState/);
  for (const locale of ["de", "en-US"]) {
    const cat = JSON.parse(fs.readFileSync(path.join(root, `nodes/locales/${locale}/shelly-admin-config.json`), "utf8"))["shelly-admin-config"].category;
    for (const key of ["edit", "manage", "settingsFor", "dashboardCritical", "settingsHelp", "transferHelp", "shortHelp"]) assert.ok(cat[key], `${locale}.${key}`);
  }
});
