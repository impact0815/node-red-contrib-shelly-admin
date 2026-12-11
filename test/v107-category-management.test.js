"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const configModule = require("../nodes/shelly-admin-config");
const {
  DEFAULT_DEVICE_CATEGORIES,
  MAX_DEVICE_CATEGORIES,
  DeviceSettingsResolver,
  createDeviceCategory,
  deleteDeviceCategory,
  normalizeDeviceCategories
} = require("../lib/device-settings");

const root = path.resolve(__dirname, "..");

function categoryDocument(categories) {
  return JSON.stringify({ schema: "shelly-admin.device-categories/1", categories });
}

function loadConfigEditorHelpers() {
  const file = path.join(root, "nodes/shelly-admin-config.html");
  const html = fs.readFileSync(file, "utf8");
  const script = html.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/);
  assert.ok(script, "config editor registration script not found");
  const window = {};
  const RED = {
    settings: { lang: "en-US" },
    _: (key) => key,
    validators: { number: () => () => true },
    nodes: { registerType() {} }
  };
  function $() { throw new Error("jQuery must not be needed for a category model with an explicit selection"); }
  vm.runInNewContext(script[1], { RED, $, window, console, Set }, { filename: file });
  return { html, helpers: window.shellyAdminConfigEditor };
}

test("1.0.6 migration materializes the four stable category IDs without changing config-node or device IDs", () => {
  const legacyAssignments = JSON.stringify({
    "shellyplus1pm-example": { deviceClass: "critical", overrides: { notifyOffline: false } }
  });
  const legacyClassSettings = JSON.stringify({ critical: { pollIntervalSeconds: 42 } });
  const migrated = configModule.migrateConfig({
    id: "existing-config-node-id",
    name: "Shelly Local",
    deviceClassSettings: legacyClassSettings,
    deviceSettings: legacyAssignments
  });

  assert.equal(migrated.id, "existing-config-node-id");
  assert.equal(migrated.deviceSettings, legacyAssignments);
  assert.equal(migrated.deviceClassSettings, legacyClassSettings);
  assert.deepEqual(
    JSON.parse(migrated.deviceCategories).categories.map(({ id }) => id),
    ["standard", "critical", "test", "poor-connection"]
  );
});

test("category names and order are data while IDs and assignments remain stable", () => {
  const categories = categoryDocument([
    { id: "critical", name: "Production", order: 0 },
    { id: "standard", name: "Everyday devices", order: 1 },
    { id: "test", name: "Lab", order: 2 },
    { id: "poor-connection", name: "Remote", order: 3 }
  ]);
  const resolver = new DeviceSettingsResolver({}, { critical: { pollIntervalSeconds: 90 } }, {
    deviceA: { deviceClass: "critical", overrides: { notifyOffline: false } }
  }, categories);
  const snapshot = resolver.snapshot([{ id: "deviceA", name: "Synthetic device" }]);

  assert.equal(snapshot.schema, "shelly-admin.device-settings/3");
  assert.deepEqual(snapshot.categories.map(({ id, name }) => ({ id, name })), [
    { id: "critical", name: "Production" },
    { id: "standard", name: "Everyday devices" },
    { id: "test", name: "Lab" },
    { id: "poor-connection", name: "Remote" }
  ]);
  assert.equal(snapshot.devices[0].deviceClass, "critical");
  assert.equal(snapshot.devices[0].categoryName, "Production");
  assert.equal(snapshot.devices[0].effective.pollIntervalSeconds, 90);
  assert.equal(snapshot.devices[0].effective.notifyOffline, false);
});

test("new category copies settings only from an existing category", () => {
  const categories = categoryDocument(DEFAULT_DEVICE_CATEGORIES);
  const result = createDeviceCategory(categories, {
    critical: { pollIntervalSeconds: 120, notifyRecovery: false }
  }, {
    id: "category-production",
    name: "Production",
    copyFromId: "critical"
  });

  assert.equal(result.categories.at(-1).id, "category-production");
  assert.equal(result.categories.at(-1).name, "Production");
  assert.deepEqual(result.classSettings["category-production"], {
    firmwarePolicy: "disabled",
    autoRebootEnabled: false,
    offlineFailureThreshold: 1,
    notifyOffline: true,
    pollIntervalSeconds: 120,
    notifyRecovery: false
  });
  assert.equal(Object.prototype.hasOwnProperty.call(result, "deviceSettings"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(result, "history"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(result, "runtime"), false);
});

test("new category can start from general defaults and the ten-category limit fails closed", () => {
  const fromDefaults = createDeviceCategory(DEFAULT_DEVICE_CATEGORIES, {}, {
    id: "category-empty",
    name: "Empty",
    copyFromId: null
  });
  assert.deepEqual(fromDefaults.classSettings["category-empty"], {});

  let categories = normalizeDeviceCategories(DEFAULT_DEVICE_CATEGORIES);
  let settings = {};
  for (let index = 5; index <= MAX_DEVICE_CATEGORIES; index += 1) {
    const created = createDeviceCategory(categories, settings, { id: `category-${index}`, name: `Category ${index}` });
    categories = created.categories;
    settings = created.classSettings;
  }
  assert.equal(categories.length, MAX_DEVICE_CATEGORIES);
  assert.throws(
    () => createDeviceCategory(categories, settings, { id: "category-11", name: "Category 11" }),
    (error) => error && error.code === "ERR_CATEGORY_LIMIT"
  );
});

test("deleting an occupied category requires and applies explicit lossless reassignment", () => {
  const categories = categoryDocument(DEFAULT_DEVICE_CATEGORIES.concat({ id: "category-production", name: "Production" }));
  const assignments = {
    deviceA: { deviceClass: "category-production", overrides: { notifyOffline: false } },
    deviceB: { deviceClass: "standard", overrides: { pollIntervalSeconds: 180 } }
  };
  assert.throws(
    () => deleteDeviceCategory(categories, { "category-production": { detailLevel: "verbose" } }, assignments, "category-production"),
    (error) => error && error.code === "ERR_CATEGORY_REASSIGN_REQUIRED"
  );

  const result = deleteDeviceCategory(categories, { "category-production": { detailLevel: "verbose" } }, assignments, "category-production", "critical");
  assert.equal(result.categories.some(({ id }) => id === "category-production"), false);
  assert.equal(result.deviceSettings.deviceA.deviceClass, "critical");
  assert.deepEqual(result.deviceSettings.deviceA.overrides, { notifyOffline: false });
  assert.equal(result.deviceSettings.deviceB.deviceClass, "standard");
  assert.deepEqual(result.deviceSettings.deviceB.overrides, { pollIntervalSeconds: 180 });
  assert.equal(Object.prototype.hasOwnProperty.call(result.classSettings, "category-production"), false);
});

test("the config-node editor owns dynamic single-name category management", () => {
  const html = fs.readFileSync(path.join(root, "nodes/shelly-admin-config.html"), "utf8");
  assert.match(html, /maxCategories\s*=\s*10/);
  assert.match(html, /node-config-input-deviceCategories/);
  assert.match(html, /node-config-category-name/);
  assert.match(html, /node-config-category-copy-source/);
  assert.match(html, /node-config-category-delete-target/);
  assert.match(html, /newCategoryId/);
  assert.match(html, /members\.forEach[\s\S]*deviceClass\s*=\s*target/);
  assert.doesNotMatch(html, /id="node-config-device-class"[^>]*>[\s\S]*?data-i18n="shelly-admin-config\.deviceClass/);

  for (const locale of ["en-US", "de"]) {
    const messages = JSON.parse(fs.readFileSync(path.join(root, `nodes/locales/${locale}/shelly-admin-config.json`), "utf8"))["shelly-admin-config"];
    assert.ok(messages.category.heading);
    assert.ok(messages.category.copyFrom);
    assert.ok(messages.category.reassignRequired);
  }

  const maintenance = fs.readFileSync(path.join(root, "nodes/shelly-admin-maintenance.html"), "utf8");
  assert.match(maintenance, /populateMaintenanceCategories/);
  assert.match(maintenance, /RED\.nodes\.node/);
  assert.doesNotMatch(maintenance, /id="node-input-deviceClass"[^>]*>[\s\S]*?value="critical"/);
});

test("Order/delete updates immediately for rename, fifth-category add, reorder data, and delete", () => {
  const { html, helpers } = loadConfigEditorHelpers();
  // The sole editing selector lives in the highlighted primary panel.
  const selectors = html.match(/id="node-config-device-class-select"/g) || [];
  assert.equal(selectors.length, 1, "only one category editing selector exists");
  const currentPanel = html.match(/<div class="shelly-category-current">([\s\S]*?)<\/div>/);
  assert.ok(currentPanel, "edit-category panel is clearly separated");
  assert.match(currentPanel[1], /id="node-config-device-class-select"/);
  assert.match(html, /id="node-config-category-settings-heading"/);
  assert.match(html, /id="node-config-category-transfer-row" style="display:none"/);
  assert.match(html, /node\._shellyCategoryTransferId === id && count > 0/);
  assert.match(html, /node-config-category-copy-source/);
  assert.match(html, /node-config-category-dashboard-critical/);
  assert.match(html, /refreshCategoryControls\(node, id\)/);

  const node = {
    _shellyCategories: DEFAULT_DEVICE_CATEGORIES.map((entry, order) => ({ ...entry, order }))
  };
  const stableCriticalId = node._shellyCategories[1].id;

  node._shellyCategories[1].name = "Gen1";
  let model = helpers.categoryControlModel(node, stableCriticalId);
  assert.deepEqual(Array.from(model.categories, ({ id, name }) => ({ id, name })), [
    { id: "standard", name: "Standard" },
    { id: "critical", name: "Gen1" },
    { id: "test", name: "Test device" },
    { id: "poor-connection", name: "Poor connection" }
  ]);
  assert.equal(node._shellyCategories[1].id, stableCriticalId, "renaming keeps the original stable ID");

  const newCriticalId = "category-new-critical";
  node._shellyCategories.push({ id: newCriticalId, name: "Critical", order: 4 });
  model = helpers.categoryControlModel(node, newCriticalId);
  assert.equal(model.active, newCriticalId);
  assert.deepEqual(Array.from(model.categories, ({ name }) => name), ["Standard", "Gen1", "Test device", "Poor connection", "Critical"]);
  assert.equal(model.categories.length, 5, "the fifth category is immediately present in Order/delete");
  assert.equal(model.reassignmentTargets.some(({ id }) => id === newCriticalId), false, "the active category is not its own reassignment target");

  const moved = node._shellyCategories.pop();
  node._shellyCategories.splice(1, 0, moved);
  node._shellyCategories.forEach((entry, order) => { entry.order = order; });
  model = helpers.categoryControlModel(node, newCriticalId);
  assert.deepEqual(Array.from(model.categories, ({ name }) => name), ["Standard", "Critical", "Gen1", "Test device", "Poor connection"]);

  node._shellyCategories = node._shellyCategories.filter(({ id }) => id !== newCriticalId);
  node._shellyCategories.forEach((entry, order) => { entry.order = order; });
  model = helpers.categoryControlModel(node, stableCriticalId);
  assert.deepEqual(Array.from(model.categories, ({ name }) => name), ["Standard", "Gen1", "Test device", "Poor connection"]);
  assert.equal(model.categories.some(({ id }) => id === newCriticalId), false, "deletion is reflected immediately");
});
