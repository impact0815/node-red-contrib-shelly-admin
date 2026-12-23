"use strict";

/**
 * Resolves device policy in override, class, and general order while preserving legacy defaults during migration.
 */

const { deviceDisplayIdentity } = require("./device-identity");

const DEVICE_CLASSES = Object.freeze({
  standard: Object.freeze({ id: "standard", preset: Object.freeze({}) }),
  critical: Object.freeze({
    id: "critical",
    preset: Object.freeze({
      firmwarePolicy: "disabled",
      autoRebootEnabled: false,
      offlineFailureThreshold: 1,
      notifyOffline: true
    })
  }),
  test: Object.freeze({
    id: "test",
    preset: Object.freeze({
      firmwarePolicy: "allow-beta",
      recoveryMinOfflineMinutes: 0,
      notifyOffline: true,
      notifyRecovery: true,
      notifyFirmware: true,
      notifyTemperature: true,
      notifyReboot: true,
      detailLevel: "verbose"
    })
  }),
  "poor-connection": Object.freeze({
    id: "poor-connection",
    preset: Object.freeze({
      pollIntervalSeconds: 300,
      timeoutMs: 5000,
      firmwareCheckTimeoutMs: 5000,
      offlineFailureThreshold: 5,
      recoveryMinOfflineMinutes: 15
    })
  })
});

// Category IDs are deliberately separate from display names. The four IDs below
// are the IDs used by every release up to 1.0.6 and must never be regenerated:
// persisted device assignments, desired-state selectors and external flows can
// all refer to them. Names and order are user data owned by the config node.
const MAX_DEVICE_CATEGORIES = 10;
const MAX_DEVICE_METADATA_LENGTH = 80;
const DEFAULT_DEVICE_CATEGORIES = Object.freeze([
  Object.freeze({ id: "standard", name: "Standard", dashboardCritical: false }),
  Object.freeze({ id: "critical", name: "Critical", dashboardCritical: true }),
  Object.freeze({ id: "test", name: "Test device", dashboardCritical: false }),
  Object.freeze({ id: "poor-connection", name: "Poor connection", dashboardCritical: false })
]);

const SETTING_DEFINITIONS = Object.freeze([
  Object.freeze({ key: "monitoringEnabled", type: "boolean", default: true }),
  Object.freeze({ key: "timeoutMs", type: "number", default: 2500, min: 500, max: 30000 }),
  Object.freeze({ key: "firmwareCheckTimeoutMs", type: "number", default: 2500, min: 500, max: 30000 }),
  Object.freeze({ key: "pollIntervalSeconds", type: "number", default: 60, min: 10, max: 86400 }),
  Object.freeze({ key: "offlineDetectionEnabled", type: "boolean", default: true }),
  Object.freeze({ key: "offlineFailureThreshold", type: "number", default: 3, min: 1, max: 100 }),
  Object.freeze({ key: "recoveryMinOfflineMinutes", type: "number", default: 5, min: 0, max: 10080 }),
  Object.freeze({ key: "notifyOffline", type: "boolean", default: true }),
  Object.freeze({ key: "notifyRecovery", type: "boolean", default: true }),
  Object.freeze({ key: "notifyFirmware", type: "boolean", default: true }),
  Object.freeze({ key: "notifyTemperature", type: "boolean", default: true }),
  Object.freeze({ key: "notifyReboot", type: "boolean", default: true }),
  Object.freeze({ key: "firmwarePolicy", type: "enum", default: "stable", values: Object.freeze(["stable", "allow-beta", "disabled"]) }),
  Object.freeze({ key: "autoRebootEnabled", type: "boolean", default: false }),
  Object.freeze({ key: "autoRebootIntervalDays", type: "number", default: 7, min: 0.25, max: 3650 }),
  Object.freeze({ key: "autoRebootMode", type: "enum", default: "maintenance-window", values: Object.freeze(["immediate", "maintenance-window"]) }),
  Object.freeze({ key: "autoRebootTime", type: "time", default: "03:00" }),
  Object.freeze({ key: "temperatureWarningC", type: "number", default: 70, min: -50, max: 200 }),
  Object.freeze({ key: "temperatureCriticalC", type: "number", default: 85, min: -50, max: 250 }),
  Object.freeze({ key: "rawRetentionHours", type: "number", default: 48, min: 1, max: 720 }),
  Object.freeze({ key: "aggregateRetentionDays", type: "number", default: 90, min: 1, max: 3650 }),
  Object.freeze({ key: "deviceNote", type: "string", default: "" }),
  Object.freeze({ key: "detailLevel", type: "enum", default: "normal", values: Object.freeze(["normal", "verbose"]) })
]);

const DEFINITIONS_BY_KEY = Object.freeze(Object.fromEntries(SETTING_DEFINITIONS.map((item) => [item.key, item])));

function parseObject(value, fallback = {}) {
  if (!value) return { ...fallback };
  if (typeof value === "object" && !Array.isArray(value)) return { ...value };
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : { ...fallback };
  } catch (_error) {
    return { ...fallback };
  }
}

function normalizeFirmwarePolicy(value) {
  const text = String(value || "").toLowerCase();
  if (["allow-beta", "beta", "allowbeta"].includes(text)) return "allow-beta";
  if (["disabled", "none", "manual", "no-auto-update", "no-automatic-updates"].includes(text)) return "disabled";
  return "stable";
}

function normalizeCategoryId(value) {
  const id = String(value || "").trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(id) ? id : null;
}

function normalizeCategoryName(value, fallback) {
  const name = String(value === undefined || value === null ? "" : value).replace(/\s+/g, " ").trim();
  return (name || fallback || "Category").slice(0, 80);
}

function normalizeDeviceCategories(value) {
  let source;
  if (Array.isArray(value)) source = value;
  else {
    const parsed = parseObject(value, { categories: null });
    source = Array.isArray(parsed.categories) ? parsed.categories : null;
  }
  if (!source || !source.length) source = DEFAULT_DEVICE_CATEGORIES;
  const output = [];
  const ids = new Set();
  for (const entry of source) {
    if (output.length >= MAX_DEVICE_CATEGORIES) break;
    const id = normalizeCategoryId(entry && entry.id);
    if (!id || ids.has(id)) continue;
    ids.add(id);
    const legacy = DEFAULT_DEVICE_CATEGORIES.find((item) => item.id === id);
    output.push({
      id,
      name: normalizeCategoryName(entry && entry.name, legacy && legacy.name || `Category ${output.length + 1}`),
      // An absent flag means pre-feature 1.0.7/legacy data. Preserve the
      // original critical ID's safety gate, regardless of its display name.
      dashboardCritical: entry && typeof entry.dashboardCritical === "boolean"
        ? entry.dashboardCritical : id === "critical",
      order: output.length,
      builtIn: Object.prototype.hasOwnProperty.call(DEVICE_CLASSES, id)
    });
  }
  // A malformed/empty explicit value must not leave devices without a category.
  return output.length ? output : DEFAULT_DEVICE_CATEGORIES.map((entry, order) => ({ ...entry, order, builtIn: true }));
}

function normalizeDeviceMetadata(value) {
  if (value === undefined || value === null) return "";
  return String(value).replace(/\s+/g, " ").trim().slice(0, MAX_DEVICE_METADATA_LENGTH);
}

function categoryIds(categories) {
  return new Set(normalizeDeviceCategories(categories).map((entry) => entry.id));
}

function normalizeDeviceClass(value, categories) {
  const available = categoryIds(categories);
  const key = normalizeCategoryId(value) || "standard";
  if (available.has(key)) return key;
  return available.has("standard") ? "standard" : [...available][0];
}

function normalizeValue(definition, value) {
  if (definition.type === "boolean") {
    if (value === true || value === false) return value;
    if (value === "true") return true;
    if (value === "false") return false;
    return definition.default;
  }
  if (definition.type === "number") {
    const number = Number(value);
    if (!Number.isFinite(number) || String(value).trim() === "") return definition.default;
    return Math.max(definition.min, Math.min(definition.max, number));
  }
  if (definition.type === "time") {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || "")) ? String(value) : definition.default;
  }
  if (definition.key === "firmwarePolicy") return normalizeFirmwarePolicy(value);
  if (definition.type === "enum") return definition.values.includes(String(value)) ? String(value) : definition.default;
  return String(value === undefined || value === null ? definition.default : value).slice(0, 2000);
}

function normalizePartial(value) {
  const source = parseObject(value);
  const output = {};
  for (const [key, raw] of Object.entries(source)) {
    const definition = DEFINITIONS_BY_KEY[key];
    if (!definition || raw === undefined || raw === null) continue;
    output[key] = normalizeValue(definition, raw);
  }
  if (output.temperatureCriticalC !== undefined && output.temperatureWarningC !== undefined
    && output.temperatureCriticalC <= output.temperatureWarningC) {
    output.temperatureCriticalC = Math.min(250, output.temperatureWarningC + 1);
  }
  return output;
}

function globalDeviceSettings(config = {}) {
  const scheduled = config.scheduledReboot || {};
  const history = config.history || {};
  const temperature = config.temperature || {};
  const source = {
    monitoringEnabled: config.monitoringEnabled,
    pollIntervalSeconds: config.pollIntervalSeconds,
    offlineDetectionEnabled: config.offlineDetectionEnabled,
    offlineFailureThreshold: config.offlineFailureThreshold,
    recoveryMinOfflineMinutes: config.recoveryMinOfflineMinutes,
    notifyOffline: config.notifyOffline,
    notifyRecovery: config.notifyRecovery,
    notifyFirmware: config.notifyFirmware,
    notifyTemperature: config.notifyTemperature,
    notifyReboot: config.notifyReboot,
    firmwarePolicy: config.firmwarePolicy,
    autoRebootEnabled: config.autoRebootEnabled ?? config.scheduledRebootEnabled ?? scheduled.enabled,
    autoRebootIntervalDays: config.autoRebootIntervalDays ?? config.scheduledRebootIntervalDays ?? scheduled.intervalDays,
    autoRebootMode: config.autoRebootMode ?? config.scheduledRebootMode ?? scheduled.mode,
    autoRebootTime: config.autoRebootTime ?? config.scheduledRebootTime ?? scheduled.time,
    temperatureWarningC: config.temperatureWarningC ?? temperature.warningC,
    temperatureCriticalC: config.temperatureCriticalC ?? temperature.criticalC,
    rawRetentionHours: config.rawRetentionHours ?? history.rawRetentionHours,
    aggregateRetentionDays: config.aggregateRetentionDays ?? history.aggregateRetentionDays,
    deviceNote: config.deviceNote,
    detailLevel: config.detailLevel
  };
  const output = {};
  for (const definition of SETTING_DEFINITIONS) output[definition.key] = normalizeValue(definition, source[definition.key]);
  if (output.temperatureCriticalC <= output.temperatureWarningC) output.temperatureCriticalC = Math.min(250, output.temperatureWarningC + 1);
  return output;
}

function normalizeClassSettings(value, categories) {
  const source = parseObject(value);
  return Object.fromEntries(normalizeDeviceCategories(categories).map(({ id }) => [id, normalizePartial(source[id])]));
}

function normalizeDeviceSettings(value, categories) {
  const source = parseObject(value);
  const output = {};
  for (const [deviceId, entry] of Object.entries(source)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    output[String(deviceId)] = {
      deviceClass: normalizeDeviceClass(entry.deviceClass, categories),
      overrides: normalizePartial(entry.overrides),
      displayName: normalizeDeviceMetadata(entry.displayName ?? entry.localDisplayName),
      room: normalizeDeviceMetadata(entry.room),
      floor: normalizeDeviceMetadata(entry.floor)
    };
  }
  return output;
}

function categoryPreset(id) {
  return Object.prototype.hasOwnProperty.call(DEVICE_CLASSES, id) ? DEVICE_CLASSES[id].preset : {};
}

/**
 * Pure category-creation helper used by tests and non-editor integrations.
 * It copies category settings only: no assignment, ID, name, history or runtime
 * state is accepted from the source category.
 */
function createDeviceCategory(categories, classSettings, options = {}) {
  const normalized = normalizeDeviceCategories(categories);
  if (normalized.length >= MAX_DEVICE_CATEGORIES) throw Object.assign(new Error(`A maximum of ${MAX_DEVICE_CATEGORIES} categories is supported.`), { code: "ERR_CATEGORY_LIMIT" });
  const id = normalizeCategoryId(options.id);
  if (!id) throw Object.assign(new Error("A stable category ID is required."), { code: "ERR_CATEGORY_ID" });
  if (normalized.some((entry) => entry.id === id)) throw Object.assign(new Error(`Category ID already exists: ${id}`), { code: "ERR_CATEGORY_ID_DUPLICATE" });
  const settings = normalizeClassSettings(classSettings, normalized);
  const copyFromId = options.copyFromId && normalizeDeviceClass(options.copyFromId, normalized);
  const copied = copyFromId ? { ...categoryPreset(copyFromId), ...settings[copyFromId] } : {};
  const sourceCategory = copyFromId && normalized.find((entry) => entry.id === copyFromId);
  const created = normalized.concat({
    id,
    name: normalizeCategoryName(options.name, `Category ${normalized.length + 1}`),
    dashboardCritical: sourceCategory ? sourceCategory.dashboardCritical : false,
    order: normalized.length,
    builtIn: false
  });
  return {
    categories: normalizeDeviceCategories(created),
    classSettings: { ...settings, [id]: normalizePartial(copied) }
  };
}

function deleteDeviceCategory(categories, classSettings, deviceSettings, id, reassignTo) {
  const normalized = normalizeDeviceCategories(categories);
  const removeId = normalizeCategoryId(id);
  if (!removeId || !normalized.some((entry) => entry.id === removeId)) throw Object.assign(new Error(`Unknown category: ${id}`), { code: "ERR_CATEGORY_NOT_FOUND" });
  if (normalized.length <= 1) throw Object.assign(new Error("The final category cannot be deleted."), { code: "ERR_CATEGORY_LAST" });
  const assignments = normalizeDeviceSettings(deviceSettings, normalized);
  const assigned = Object.values(assignments).some((entry) => entry.deviceClass === removeId);
  let target = null;
  if (assigned) {
    target = normalizeCategoryId(reassignTo);
    if (!target || target === removeId || !normalized.some((entry) => entry.id === target)) {
      throw Object.assign(new Error("An occupied category requires a valid reassignment target."), { code: "ERR_CATEGORY_REASSIGN_REQUIRED" });
    }
  }
  const remaining = normalized.filter((entry) => entry.id !== removeId).map((entry, order) => ({ ...entry, order }));
  const settings = normalizeClassSettings(classSettings, normalized);
  delete settings[removeId];
  if (target) {
    for (const entry of Object.values(assignments)) if (entry.deviceClass === removeId) entry.deviceClass = target;
  }
  return { categories: remaining, classSettings: settings, deviceSettings: assignments };
}

class DeviceSettingsResolver {
  constructor(globalSettings, classSettings, deviceSettings, categories) {
    this.global = globalDeviceSettings(globalSettings);
    this.categories = normalizeDeviceCategories(categories);
    this.classes = normalizeClassSettings(classSettings, this.categories);
    this.devices = normalizeDeviceSettings(deviceSettings, this.categories);
  }

  classSettings(deviceClass) {
    const id = normalizeDeviceClass(deviceClass, this.categories);
    return { ...categoryPreset(id), ...this.classes[id] };
  }

  resolve(deviceId) {
    const entry = this.devices[String(deviceId)] || { deviceClass: "standard", overrides: {}, displayName: "", room: "", floor: "" };
    const deviceClass = normalizeDeviceClass(entry.deviceClass, this.categories);
    const classValues = this.classSettings(deviceClass);
    const overrides = normalizePartial(entry.overrides);
    const effective = { ...this.global };
    const origins = Object.fromEntries(SETTING_DEFINITIONS.map((definition) => [definition.key, "global"]));
    for (const [key, value] of Object.entries(classValues)) {
      effective[key] = value;
      origins[key] = "class";
    }
    for (const [key, value] of Object.entries(overrides)) {
      effective[key] = value;
      origins[key] = "device";
    }
    if (effective.temperatureCriticalC <= effective.temperatureWarningC) {
      effective.temperatureCriticalC = Math.min(250, effective.temperatureWarningC + 1);
    }
    const category = this.categories.find((entry) => entry.id === deviceClass);
    return {
      deviceClass,
      categoryName: category && category.name || deviceClass,
      dashboardCritical: category ? category.dashboardCritical === true : false,
      overrides,
      displayName: normalizeDeviceMetadata(entry.displayName) || null,
      room: normalizeDeviceMetadata(entry.room) || null,
      floor: normalizeDeviceMetadata(entry.floor) || null,
      effective,
      origins
    };
  }

  snapshot(devices) {
    const inventory = Array.isArray(devices) ? devices : [];
    return {
      schema: "shelly-admin.device-settings/3",
      global: { ...this.global },
      categories: this.categories.map((entry) => ({ ...entry })),
      classes: Object.fromEntries(this.categories.map(({ id }) => {
        const values = this.classSettings(id);
        return [id, {
          id,
          overrides: { ...this.classes[id] },
          effective: { ...this.global, ...values },
          origins: Object.fromEntries(SETTING_DEFINITIONS.map((definition) => [definition.key,
            Object.prototype.hasOwnProperty.call(values, definition.key) ? "class" : "global"
          ]))
        }];
      })),
      devices: inventory.map((device) => {
        const resolved = this.resolve(device.id);
        return {
          id: device.id,
          // Inventory probe generation is authoritative for MQTT RPC selection.
          // Do not infer Gen2+ from a model name or from missing metadata.
          generation: device.generation ?? null,
          name: device.name || null,
          hostname: device.hostname || null,
          model: device.model || device.modelCode || null,
          modelCode: device.modelCode || null,
          type: device.type || null,
          ip: device.ip || null,
          reachable: typeof device.directReachable === "boolean" ? device.directReachable : typeof device.reachable === "boolean" ? device.reachable : null,
          confirmedOffline: device.reachable === false,
          lastScan: device.lastScan || null,
          firmware: device.firmware || null,
          ...resolved
        };
      })
    };
  }
}

function notificationSettingFor(item) {
  const kind = item && item.kind;
  if (kind === "availability") return item.lifecycle === "cleared" || item.observation && item.observation.state === "online" ? "notifyRecovery" : "notifyOffline";
  if (kind === "firmware-update") return "notifyFirmware";
  if (kind === "temperature" || kind === "temperature-safety") return "notifyTemperature";
  if (kind === "restart" || kind === "restart-pattern" || String(kind || "").includes("reboot")) return "notifyReboot";
  return null;
}

function decorateDeviceRecord(item, resolved) {
  if (!item || typeof item !== "object") return item;
  const setting = notificationSettingFor(item);
  const notify = setting
    ? resolved.effective[setting] === true
    : resolved.effective.detailLevel === "verbose" || ["warning", "critical"].includes(item.severity);
  const decoratedDevice = item.device && typeof item.device === "object" ? {
    ...item.device,
    ...(resolved.displayName ? { displayName: resolved.displayName } : {}),
    ...(resolved.room ? { room: resolved.room } : {}),
    ...(resolved.floor ? { floor: resolved.floor } : {})
  } : item.device;
  const summaries = deviceRecordSummaries({ ...item, device: decoratedDevice });
  const identity = deviceDisplayIdentity(decoratedDevice || {});
  return {
    ...item,
    ...(decoratedDevice ? { device: decoratedDevice } : {}),
    notify,
    deviceClass: resolved.deviceClass,
    categoryName: resolved.categoryName || resolved.deviceClass,
    displayName: resolved.displayName || identity.displayName,
    room: resolved.room || null,
    floor: resolved.floor || null,
    ...summaries
  };
}

function deviceRecordSummaries(item) {
  if (!item.device) return {};
  const name = deviceDisplayIdentity(item.device).displayName;
  const state = item.observation && item.observation.state;
  const labels = {
    availability: state === "online" ? ["is reachable again", "ist wieder erreichbar"] : ["is offline", "ist offline"],
    "firmware-update": ["has firmware information or an eligible update", "hat Firmwareinformationen oder ein berechtigtes Update"],
    temperature: ["has a temperature observation", "hat einen Temperaturbefund"],
    restart: ["has a detected restart", "hat einen erkannten Neustart"],
    "restart-pattern": ["has a restart-pattern observation", "hat einen Neustartmuster-Befund"],
    "latency-trend": ["has a response-time trend", "hat einen Antwortzeittrend"],
    "latency-network-factor": ["may share a network response-time factor", "kann einen gemeinsamen Netzwerkfaktor haben"],
    "temperature-trend": ["has a temperature trend", "hat einen Temperaturtrend"],
    "resource-trend": ["has a resource trend", "hat einen Ressourcentrend"],
    "electrical-observation": ["has an electrical observation", "hat einen elektrischen Befund"],
    "baseline-warmup": ["is warming up its baseline", "baut seine Baseline auf"]
  };
  const pair = labels[item.kind] || ["has a Shelly administration event", "hat ein Shelly-Verwaltungsereignis"];
  return {
    summaryText: item.summaryText || `${name} ${pair[0]}.`,
    summaryTextDe: item.summaryTextDe || `${name} ${pair[1]}.`
  };
}

module.exports = {
  DEFAULT_DEVICE_CATEGORIES,
  DEVICE_CLASSES,
  MAX_DEVICE_CATEGORIES,
  MAX_DEVICE_METADATA_LENGTH,
  SETTING_DEFINITIONS,
  DeviceSettingsResolver,
  createDeviceCategory,
  deleteDeviceCategory,
  decorateDeviceRecord,
  globalDeviceSettings,
  normalizeClassSettings,
  normalizeDeviceCategories,
  normalizeDeviceClass,
  normalizeDeviceMetadata,
  normalizeDeviceSettings,
  normalizeFirmwarePolicy,
  normalizePartial
};
