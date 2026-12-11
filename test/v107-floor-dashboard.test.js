"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { DeviceSettingsResolver, normalizeDeviceSettings, deleteDeviceCategory } = require("../lib/device-settings");
const { Inventory } = require("../lib/inventory");
const { decorateDeviceRecord } = require("../lib/device-settings");

const root = path.resolve(__dirname, "..");
const examples = ["06-fleet-dashboard-flowfuse.json", "08-dashboard-safe-change-tls.json"];
const node = (flow, name) => flow.find(entry => entry.name === name);
const flowAt = name => JSON.parse(fs.readFileSync(path.join(root, "examples", name), "utf8"));

// Run the shipped Node-RED function in a bounded in-memory mock; no Shelly connection is made.
function simulateDashboard(flow) {
  const storage = new Map();
  const context = {
    flow: {
      get(key) { return storage.get(key); },
      set(key, value) { storage.set(key, value); }
    },
    node: { status() {} },
    Date, console
  };
  const run = (name, message) => vm.runInNewContext(`(function(msg) {${node(flow, name).func}\n})`, context)(message);
  return { storage, run };
}

function vueComponent(flow) {
  const format = node(flow, "Shelly Flotten-Dashboard").format;
  const script = format.match(/<script>\s*([\s\S]*?)<\/script>/);
  assert.ok(script, "Vue template contains its component");
  const context = { module: { exports: {} }, window: { localStorage: { getItem: () => "en" } }, navigator: { language: "en" }, console };
  vm.runInNewContext(script[1].replace("export default", "module.exports ="), context);
  const component = context.module.exports;
  const state = component.data();
  state.msg = { payload: { devices: [
    { id: "a", name: "raw-a", displayName: "Lamp", floor: "EG", room: "Bath", deviceClass: "critical", categoryName: "Critical", category: "relay", ip: "192.0.2.10", status: "online", alerts: { critical: 0, warning: 0, info: 0 }, channels: [] },
    { id: "b", name: "raw-b", displayName: "Lamp", floor: "OG", room: "Bath", deviceClass: "standard", categoryName: "Standard", category: "relay", ip: "192.0.2.11", status: "warning", alerts: { critical: 0, warning: 1, info: 0 }, channels: [] },
    { id: "c", name: "raw-c", displayName: "Boiler", room: "Utility", deviceClass: "standard", categoryName: "Standard", category: "sensor", ip: "192.0.2.12", status: "offline", alerts: { critical: 0, warning: 0, info: 0 }, channels: [] }
  ] } };
  for (const [name, method] of Object.entries(component.methods || {})) state[name] = method.bind(state);
  for (const [name, getter] of Object.entries(component.computed || {})) Object.defineProperty(state, name, { get: () => getter.call(state), configurable: true });
  return { state, format };
}

test("floor is optional, normalized, independent of room/category and stable across old upgrades", () => {
  const settings = normalizeDeviceSettings({
    a: { deviceClass: "critical", displayName: " Lamp ", room: " Bath ", floor: "  OG   Nord ", overrides: { notifyOffline: false } },
    b: { deviceClass: "standard", displayName: "Lamp", room: "Bath", overrides: {} }
  });
  assert.equal(settings.a.floor, "OG Nord");
  assert.equal(settings.b.floor, "");
  assert.equal(settings.a.room, "Bath");
  const resolver = new DeviceSettingsResolver({}, {}, settings);
  assert.equal(resolver.snapshot([{ id: "a", name: "raw-a" }]).devices[0].floor, "OG Nord");
  const inventory = new Inventory();
  inventory.upsert({ id: "a", name: "raw-a", ip: "192.0.2.10" });
  inventory.applyDeviceSettings(resolver);
  assert.equal(inventory.get("a").floor, "OG Nord");
  assert.equal(inventory.get("a").name, "raw-a");
  assert.equal(inventory.get("a").deviceClass, "critical");
  const record = decorateDeviceRecord({ kind: "availability", device: inventory.get("a"), observation: { state: "offline" } }, resolver.resolve("a"));
  assert.equal(record.floor, "OG Nord");
  assert.equal(record.device.floor, "OG Nord");
  const renamed = deleteDeviceCategory(undefined, {}, settings, "critical", "standard");
  assert.equal(renamed.deviceSettings.a.floor, "OG Nord");
  assert.equal(renamed.deviceSettings.a.room, "Bath");
  assert.equal(renamed.deviceSettings.a.deviceClass, "standard");
  inventory.applyDeviceSettings(new DeviceSettingsResolver({}, {}, { a: { ...settings.a, floor: "" } }));
  assert.equal(Object.hasOwn(inventory.get("a"), "floor"), false);
  assert.equal(inventory.get("a").room, "Bath");
  assert.equal(inventory.get("a").name, "raw-a");
});

test("config editor offers free-form floors and keeps all metadata on the stable ID", () => {
  const html = fs.readFileSync(path.join(root, "nodes", "shelly-admin-config.html"), "utf8");
  for (const text of ["node-config-device-floor", "node-config-floor-suggestions", '"KG", "EG", "OG", "DG", "Sonstige"', "entry.floor = normalizeDeviceMetadata", "this.deviceSettings = JSON.stringify(this._shellyDeviceSettings"]) assert.ok(html.includes(text), text);
  for (const language of ["de", "en-US"]) {
    const locale = JSON.parse(fs.readFileSync(path.join(root, "nodes", "locales", language, "shelly-admin-config.json"), "utf8"))["shelly-admin-config"];
    assert.ok(locale.deviceSettings.floor && locale.deviceRuntime.floor);
  }
  for (const filename of ["shelly-admin-config.html", "shelly-admin-monitor.html", "shelly-admin-maintenance.html"]) {
    const editor = fs.readFileSync(path.join(root, "nodes", filename), "utf8");
    assert.match(editor, /shelly-device-part-.*\+ part\.key/);
    assert.match(editor, /floor: \{ key: "floor"/);
    assert.match(editor, /current\.floor/);
  }
});

for (const example of examples) {
  test(`${example}: inventory, Dashboard projection, reset and all location/status filters`, () => {
    const flow = flowAt(example);
    const { storage, run } = simulateDashboard(flow);
    const devices = [
      { id: "a", name: "raw-a", displayName: "Lamp", room: "Bath", floor: "EG", deviceClass: "critical", categoryName: "Critical", ip: "192.0.2.10" },
      { id: "b", name: "raw-b", displayName: "Lamp", room: "Bath", floor: "OG", deviceClass: "standard", categoryName: "Standard", ip: "192.0.2.11" }
    ];
    run("Shelly-Modell aktualisieren", { source: "inventory", payload: { devices } });
    assert.equal(storage.get("shellyDash").devices.a.name, "raw-a");
    assert.equal(storage.get("shellyDash").devices.a.floor, "EG");
    const projected = run("Dashboard-Modell erzeugen", { payload: {} }).payload.devices;
    assert.equal(projected.length, 2);
    assert.equal(projected[1].floor, "OG");
    assert.equal(projected[1].room, "Bath");
    // An inventory refresh clears floor without touching room, ID, class or Shelly name.
    run("Shelly-Modell aktualisieren", { source: "inventory", payload: { devices: [{ ...devices[0], floor: "" }, devices[1]] } });
    const refreshed = run("Dashboard-Modell erzeugen", { payload: {} }).payload.devices;
    assert.equal(refreshed[0].floor, undefined);
    assert.equal(refreshed[0].room, "Bath");
    const { state, format } = vueComponent(flow);
    assert.match(format, /<option value="floor">/);
    assert.ok(format.includes('v-model="floorFilter"') && format.includes('v-model="roomFilter"'));
    assert.ok(format.includes('v-model="statusFilter"'));
    assert.equal(state.devices.length, 3);
    state.floorFilter = "EG";
    assert.deepEqual(Array.from(state.filtered, d => d.id), ["a"]);
    state.roomFilter = "Bath";
    assert.deepEqual(Array.from(state.filtered, d => d.id), ["a"]);
    state.search = "raw-b";
    assert.equal(state.filtered.length, 0);
    state.resetFilters();
    state.search = "OG";
    assert.deepEqual(Array.from(state.filtered, d => d.id), ["b"]);
    state.resetFilters();
    state.statusFilter = "warning";
    assert.deepEqual(Array.from(state.filtered, d => d.id), ["b"]);
    state.resetFilters();
    state.statusFilter = "offline";
    assert.deepEqual(Array.from(state.filtered, d => d.id), ["c"]);
    state.resetFilters();
    state.classFilter = "critical";
    assert.deepEqual(Array.from(state.filtered, d => d.id), ["a"]);
    state.resetFilters();
    state.catFilter = "sensor";
    assert.deepEqual(Array.from(state.filtered, d => d.id), ["c"]);
    state.resetFilters();
    state.floorFilter = "__unassigned";
    assert.deepEqual(Array.from(state.filtered, d => d.id), ["c"]);
    state.resetFilters();
    for (const sort of ["name", "floor", "room", "category", "categoryName", "status", "ip"]) {
      state.sortKey = sort;
      assert.equal(state.filtered.length, 3, sort);
    }
    state.groupBy = "floor";
    assert.equal(state.groups.length, 3);
    state.groupBy = "room";
    assert.equal(state.groups.length, 3, "two Baths on different floors remain separate groups");
    assert.notEqual(state.groups[0].key, state.groups[1].key);
  });
}
