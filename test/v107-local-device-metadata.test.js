"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const { deviceDisplayIdentity } = require("../lib/device-identity");
const {
  DeviceSettingsResolver,
  decorateDeviceRecord,
  normalizeDeviceMetadata,
  normalizeDeviceSettings
} = require("../lib/device-settings");
const { Inventory } = require("../lib/inventory");

const root = path.resolve(__dirname, "..");

function readFlow(name) {
  return JSON.parse(fs.readFileSync(path.join(root, "examples", name), "utf8"));
}

function namedNode(flow, name) {
  return flow.find((node) => node.name === name);
}

test("local display names and rooms normalize without replacing the Shelly name", () => {
  assert.equal(normalizeDeviceMetadata("  Kitchen   ceiling  "), "Kitchen ceiling");
  assert.equal(normalizeDeviceMetadata("x".repeat(100)).length, 80);

  const settings = normalizeDeviceSettings({
    deviceA: {
      deviceClass: "critical",
      overrides: { notifyOffline: false },
      displayName: "  Kitchen   ceiling  ",
      room: "  Kitchen  "
    }
  });
  assert.deepEqual(settings.deviceA, {
    deviceClass: "critical",
    overrides: { notifyOffline: false },
    displayName: "Kitchen ceiling",
    room: "Kitchen",
    floor: ""
  });

  const resolver = new DeviceSettingsResolver({}, {}, settings);
  const snapshot = resolver.snapshot([{ id: "deviceA", name: "shly-k-01", hostname: "synthetic-host" }]);
  assert.equal(snapshot.schema, "shelly-admin.device-settings/3");
  assert.equal(snapshot.devices[0].name, "shly-k-01");
  assert.equal(snapshot.devices[0].displayName, "Kitchen ceiling");
  assert.equal(snapshot.devices[0].room, "Kitchen");
  assert.deepEqual(deviceDisplayIdentity(snapshot.devices[0]), {
    displayName: "Kitchen ceiling",
    name: "shly-k-01",
    localDisplayName: "Kitchen ceiling",
    source: "displayName",
    fallback: false
  });
});

test("inventory applies and clears local metadata while preserving the device-owned name", () => {
  const inventory = new Inventory();
  inventory.upsert({ id: "deviceA", name: "shly-k-01", ip: "192.0.2.10" });
  inventory.applyDeviceSettings(new DeviceSettingsResolver({}, {}, {
    deviceA: { deviceClass: "standard", overrides: {}, displayName: "Kitchen ceiling", room: "Kitchen" }
  }));
  let device = inventory.get("deviceA");
  assert.equal(device.name, "shly-k-01");
  assert.equal(device.displayName, "Kitchen ceiling");
  assert.equal(device.room, "Kitchen");

  inventory.applyDeviceSettings(new DeviceSettingsResolver({}, {}, {
    deviceA: { deviceClass: "standard", overrides: {}, displayName: "", room: "" }
  }));
  device = inventory.get("deviceA");
  assert.equal(device.name, "shly-k-01");
  assert.equal(Object.prototype.hasOwnProperty.call(device, "displayName"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(device, "room"), false);
});

test("observations expose dashboard-safe local identity metadata", () => {
  const resolver = new DeviceSettingsResolver({}, {}, {
    deviceA: { deviceClass: "standard", overrides: {}, displayName: "Kitchen ceiling", room: "Kitchen" }
  });
  const item = decorateDeviceRecord({
    kind: "availability",
    severity: "warning",
    lifecycle: "present",
    observation: { state: "offline" },
    device: { id: "deviceA", name: "shly-k-01", ip: "192.0.2.10" }
  }, resolver.resolve("deviceA"));

  assert.equal(item.device.name, "shly-k-01");
  assert.equal(item.displayName, "Kitchen ceiling");
  assert.equal(item.room, "Kitchen");
  assert.match(item.summaryText, /Kitchen ceiling/);
});

test("config editor and both dashboard examples support display names and rooms", () => {
  const editor = fs.readFileSync(path.join(root, "nodes", "shelly-admin-config.html"), "utf8");
  assert.match(editor, /node-config-device-display-name/);
  assert.match(editor, /node-config-device-room/);
  assert.match(editor, /node-config-room-suggestions/);
  assert.match(editor, /entry\.displayName\s*=\s*normalizeDeviceMetadata/);
  assert.match(editor, /entry\.room\s*=\s*normalizeDeviceMetadata/);

  for (const name of ["06-fleet-dashboard-flowfuse.json", "08-dashboard-safe-change-tls.json"]) {
    const flow = readFlow(name);
    const updater = namedNode(flow, "Shelly-Modell aktualisieren");
    const builder = namedNode(flow, "Dashboard-Modell erzeugen");
    const dashboard = namedNode(flow, "Shelly Flotten-Dashboard");
    assert.ok(updater && builder && dashboard, `${name} has the expected Dashboard nodes`);
    assert.match(updater.func, /d\.displayName\s*=\s*str\(pick/);
    assert.match(updater.func, /d\.room\s*=\s*str\(pick/);
    assert.match(builder.func, /"id", "displayName", "room", "name"/);
    assert.match(dashboard.format, /option value="room"/);
    assert.match(dashboard.format, /d\.displayName \|\| d\.name/);
    assert.match(dashboard.format, /d\.room \|\| '__unassigned'/);
    assert.match(dashboard.format, /k_displayName/);
    assert.match(dashboard.format, /k_room/);
  }
});
