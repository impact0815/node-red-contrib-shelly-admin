"use strict";

/**
 * Fleet firmware summary and notification frequency (1.1.0).
 * Covers the pure policy, the runtime integration (aggregation, persistence,
 * acknowledgement episodes) and the config defaults.
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const policy = require("../lib/firmware-notification-policy");
const { ShellyAdminRuntime, normalizeConfig } = require("../lib/runtime");

const T0 = Date.parse("2026-12-22T08:00:00.000Z");

function obs(id, current, stable, extra = {}) {
  return {
    kind: "firmware-update",
    id: `${id}:firmware-update:firmware`,
    notify: true,
    device: { id, name: `Device ${id}` },
    displayName: `Device ${id}`,
    observation: { current, stable, beta: extra.beta || null, eligible: stable !== null, selectedChannel: stable ? "stable" : null, selectedVersion: stable },
    ...extra.top
  };
}

function offersOf(list) {
  return policy.mergeDeviceOffers({}, list, new Set(list.map((item) => item.device.id)), null);
}

test("frequency normalization defaults to daily", () => {
  assert.equal(policy.normalizeFrequency(undefined), "daily");
  assert.equal(policy.normalizeFrequency("ALWAYS"), "always");
  assert.equal(policy.normalizeFrequency("once"), "once");
  assert.equal(policy.normalizeFrequency("weekly"), "daily");
  assert.equal(normalizeConfig({}).firmwareNotificationFrequency, "daily");
  assert.equal(normalizeConfig({ firmwareNotificationFrequency: "always" }).firmwareNotificationFrequency, "always");
});

test("ten device offers become one bilingual summary", () => {
  const list = Array.from({ length: 10 }, (_, index) => obs(`dev-${index}`, "2.2.0", "2.2.2", { beta: "2.3.0-beta1" }));
  const result = policy.evaluate(offersOf(list), {}, "daily", T0);
  const summary = policy.summaryObservation(result, T0);
  assert.equal(result.notify, true);
  assert.equal(summary.id, policy.SUMMARY_ID);
  assert.equal(summary.kind, "firmware-summary");
  assert.equal(summary.lifecycle, "present");
  assert.equal(summary.firmwareSummary.devices, 10);
  assert.deepEqual(summary.firmwareSummary.versions, ["2.2.2"]);
  assert.equal(summary.firmwareSummary.betaOffers, 10);
  assert.match(summary.summaryText, /10 device\(s\).*2\.2\.2/);
  assert.match(summary.summaryTextDe, /10 Gerät\(e\).*2\.2\.2/);
  assert.match(summary.summaryTextDe, /Beta/);
});

test("daily notifies new offers at once and repeats only after 24 h", () => {
  const offers = offersOf([obs("a", "2.2.0", "2.2.2"), obs("b", "2.2.0", "2.2.2")]);
  const first = policy.evaluate(offers, {}, "daily", T0);
  assert.equal(first.notify, true);
  const again = policy.evaluate(offers, first.state, "daily", T0 + policy.DAY_MS - 1);
  assert.equal(again.notify, false);
  assert.equal(again.episodeStartedAt, first.episodeStartedAt);
  assert.equal(policy.evaluate(offers, again.state, "daily", T0 + policy.DAY_MS).notify, true);
  const added = offersOf([obs("a", "2.2.0", "2.2.2"), obs("b", "2.2.0", "2.2.2"), obs("c", "2.2.1", "2.2.2")]);
  const withNew = policy.evaluate(added, again.state, "daily", T0 + 1000);
  assert.equal(withNew.notify, true);
  assert.deepEqual(withNew.newOffers, ["c@2.2.2"]);
  assert.notEqual(withNew.episodeStartedAt, first.episodeStartedAt);
});

test("once notifies only genuinely new firmware; updated devices never re-open", () => {
  const offers = offersOf([obs("a", "2.2.0", "2.2.2"), obs("b", "2.2.0", "2.2.2")]);
  const first = policy.evaluate(offers, {}, "once", T0);
  assert.equal(first.notify, true);
  assert.equal(policy.evaluate(offers, first.state, "once", T0 + 5 * policy.DAY_MS).notify, false);
  const shrunk = policy.evaluate(offersOf([obs("a", "2.2.0", "2.2.2")]), first.state, "once", T0 + 1000);
  assert.equal(shrunk.notify, false);
  assert.equal(shrunk.episodeStartedAt, first.episodeStartedAt);
  const newer = policy.evaluate(offersOf([obs("a", "2.2.0", "2.2.3")]), shrunk.state, "once", T0 + 2000);
  assert.equal(newer.notify, true);
});

test("always notifies every evaluation; beta-only offers are not stable updates", () => {
  const offers = offersOf([obs("a", "2.2.0", "2.2.2")]);
  const first = policy.evaluate(offers, {}, "always", T0);
  assert.equal(policy.evaluate(offers, first.state, "always", T0 + 1).notify, true);
  const betaOnly = policy.evaluate(offersOf([obs("x", "2.2.2", null, { beta: "2.3.0-beta1" })]), {}, "always", T0);
  assert.equal(betaOnly.notify, false);
  assert.equal(betaOnly.summary, null);
});

test("summary clears once after all devices are updated", () => {
  const first = policy.evaluate(offersOf([obs("a", "2.2.0", "2.2.2")]), {}, "daily", T0);
  const done = policy.evaluate({}, first.state, "daily", T0 + 1000);
  const cleared = policy.summaryObservation(done, T0 + 1000);
  assert.equal(cleared.lifecycle, "cleared");
  assert.equal(cleared.notify, false);
  assert.equal(policy.summaryObservation(policy.evaluate({}, done.state, "daily", T0 + 2000), T0 + 2000), null);
});

test("devices not refreshed in an incremental run keep their offer", () => {
  const previous = offersOf([obs("a", "2.2.0", "2.2.2"), obs("b", "2.2.0", "2.2.2")]);
  const merged = policy.mergeDeviceOffers(previous, [], new Set(["a"]), new Set(["a", "b"]));
  assert.deepEqual(Object.keys(merged), ["b"]);
  const removed = policy.mergeDeviceOffers(previous, [], new Set(), new Set(["a"]));
  assert.deepEqual(Object.keys(removed), ["a"]);
});

test("normalizeState tolerates corrupt persisted data", () => {
  const state = policy.normalizeState({ notifiedOffers: [1, "a@2.2.2"], lastNotifiedAt: "nonsense", deviceOffers: { x: { stable: 5 }, y: { stable: "2.2.2" } } });
  assert.deepEqual(state.notifiedOffers, ["a@2.2.2"]);
  assert.equal(state.lastNotifiedAt, null);
  assert.deepEqual(Object.keys(state.deviceOffers), ["y"]);
});

function runtimeStub(frequency) {
  const runtime = Object.create(ShellyAdminRuntime.prototype);
  runtime.config = { firmwareNotificationFrequency: frequency };
  runtime.firmwareNotificationState = policy.normalizeState();
  runtime.currentFindings = { findings: [] };
  runtime.findingAcknowledgements = {};
  runtime.scheduleSave = () => {};
  return runtime;
}

test("runtime aggregates stable offers, silences per-device notify and keeps beta-only notices", () => {
  const runtime = runtimeStub("daily");
  const devices = [{ id: "a", reachable: true }, { id: "b", reachable: true }, { id: "c", reachable: true }];
  const items = [obs("a", "2.2.0", "2.2.2"), obs("b", "2.2.1", "2.2.2"), obs("c", "2.2.2", null, { beta: "2.3.0-beta1" })];
  const summary = runtime.updateFirmwareSummary(items, devices, devices, T0);
  assert.equal(summary.notify, true);
  assert.equal(summary.firmwareSummary.devices, 2);
  assert.equal(items[0].notify, false);
  assert.equal(items[0].aggregatedInto, policy.SUMMARY_ID);
  assert.equal(items[2].notify, true, "opt-in beta-only notice keeps its own notification");
  assert.equal(items[2].aggregatedInto, undefined);
  const repeat = runtime.updateFirmwareSummary([obs("a", "2.2.0", "2.2.2"), obs("b", "2.2.1", "2.2.2")], devices, devices, T0 + 60000);
  assert.equal(repeat.notify, false, "daily: no second notification within 24 h");
});

test("devices with firmware notifications disabled are excluded from the summary", () => {
  const runtime = runtimeStub("always");
  const devices = [{ id: "a", reachable: true }, { id: "b", reachable: true }];
  const muted = obs("b", "2.2.0", "2.2.2", { top: { notify: false } });
  const summary = runtime.updateFirmwareSummary([obs("a", "2.2.0", "2.2.2"), muted], devices, devices);
  assert.equal(summary.firmwareSummary.devices, 1);
});

test("summary acknowledgement survives pruning and expires with a new firmware episode", () => {
  const runtime = runtimeStub("daily");
  const devices = [{ id: "a", reachable: true }];
  runtime.updateFirmwareSummary([obs("a", "2.2.0", "2.2.2")], devices, devices, T0);
  runtime.setFindingAcknowledgement(policy.SUMMARY_ID, "accepted", { allowMissing: true });
  assert.ok(runtime.getFindingAcknowledgementState().suppressed.includes(policy.SUMMARY_ID));
  runtime.pruneFindingAcknowledgements();
  assert.ok(runtime.findingAcknowledgements[policy.SUMMARY_ID], "same episode keeps the acknowledgement");
  runtime.updateFirmwareSummary([obs("a", "2.2.0", "2.2.2")], devices, devices, T0 + 60000);
  runtime.pruneFindingAcknowledgements();
  assert.ok(runtime.findingAcknowledgements[policy.SUMMARY_ID], "repeat run of the same offer keeps it");
  runtime.updateFirmwareSummary([obs("a", "2.2.0", "2.2.3")], devices, devices, T0 + 120000);
  runtime.pruneFindingAcknowledgements();
  assert.equal(runtime.findingAcknowledgements[policy.SUMMARY_ID], undefined, "new firmware is shown again");
  assert.equal(runtime.getFindingAcknowledgementState().suppressed.includes(policy.SUMMARY_ID), false);
});

test("config node exposes the frequency with default daily in DE and EN", () => {
  const { CONFIG_DEFAULTS } = require("../nodes/shelly-admin-config");
  assert.equal(CONFIG_DEFAULTS.firmwareNotificationFrequency, "daily");
  const html = require("node:fs").readFileSync(require("node:path").join(__dirname, "../nodes/shelly-admin-config.html"), "utf8");
  assert.match(html, /firmwareNotificationFrequency: \{ value: "daily" \}/);
  assert.match(html, /node-config-input-firmwareNotificationFrequency/);
  for (const locale of ["de", "en-US"]) {
    const messages = require(`../nodes/locales/${locale}/shelly-admin-config.json`)["shelly-admin-config"];
    assert.ok(messages.label.firmwareNotificationFrequency);
    for (const key of ["notifyAlways", "notifyDaily", "notifyOnce"]) assert.ok(messages.option[key], `${locale} ${key}`);
    assert.ok(messages.tip.firmwareNotificationFrequency);
  }
});

test("monitor run emits one fleet summary instead of one alert per device", async () => {
  const { AnomalyDetector } = require("../lib/anomaly");
  const { DeviceHistory } = require("../lib/history");
  const { Inventory } = require("../lib/inventory");
  const { TemperatureSafety } = require("../lib/safety");
  const devices = Array.from({ length: 4 }, (_, index) => ({
    id: `fleet-${index}`, ip: `192.0.2.${10 + index}`, model: "Test Shelly", generation: 3, reachable: true,
    health: { reachable: true, uptimeSec: 3600 },
    firmware: { current: "2.2.0", available: { stable: { version: "2.2.2" }, beta: { version: "2.3.0-beta1" } } }
  }));
  const runtime = Object.create(ShellyAdminRuntime.prototype);
  runtime.ready = Promise.resolve();
  runtime.inventory = new Inventory();
  for (const item of devices) runtime.inventory.upsert(item);
  runtime.client = { probe: async (target) => devices.find((item) => item.ip === (target.ip || target)) || devices[0], turnOffOutputs: async () => ({}) };
  runtime.config = { monitorConcurrency: 1, firmwarePolicy: "stable", showBetaFirmwareNotices: false, firmwareNotificationFrequency: "daily", anomaly: { minSamples: 12, categories: {} }, temperature: {}, history: {} };
  runtime.policies = [];
  runtime.history = new DeviceHistory();
  runtime.anomalies = new AnomalyDetector();
  runtime.temperatureSafety = new TemperatureSafety({});
  runtime.save = async () => ({ saved: true });

  const first = await runtime.monitor({ automationMode: "notify" });
  const perDevice = first.observations.filter((item) => item.kind === "firmware-update");
  const summaries = first.observations.filter((item) => item.kind === "firmware-summary");
  assert.equal(perDevice.length, 4);
  assert.ok(perDevice.every((item) => item.notify === false && item.aggregatedInto === policy.SUMMARY_ID));
  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].notify, true);
  assert.equal(summaries[0].firmwareSummary.devices, 4);
  assert.equal(first.firmwareNotification.frequency, "daily");
  assert.equal(first.cards.firmware.length, 4, "editor keeps one firmware card per device");
  assert.equal(first.observations.filter((item) => item.notify === true && /firmware/.test(item.kind)).length, 1);

  const second = await runtime.monitor({ automationMode: "notify" });
  const repeated = second.observations.find((item) => item.kind === "firmware-summary");
  assert.equal(repeated.notify, false, "second run within 24 h is not flagged again");
  assert.equal(repeated.lifecycle, "present");
  assert.equal(runtime.firmwareNotificationState.active, true);
});
