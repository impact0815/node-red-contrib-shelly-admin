"use strict";

/**
 * Node-RED configuration node and editor-only administrative endpoints.
 * Existing node IDs and `admin` references are intentionally preserved across
 * upgrades. HTTP administration routes fail closed when Node-RED's permission
 * middleware is unavailable.
 */

const { ShellyAdminRuntime } = require("../lib/runtime");
const { registerBackupRoutes } = require("../lib/backup-http-admin");
const { DEFAULT_DEVICE_CATEGORIES, normalizeDeviceCategories } = require("../lib/device-settings");
const { listContextStores } = require("../lib/persistence");
const { safeNodeCall, settleNodeCallback, translate } = require("../lib/node-red");
const { publicError } = require("../lib/util");

const registeredHttpAdmins = new WeakSet();

const CONFIG_DEFAULTS = Object.freeze({
  firmwareCheckTimeoutMs: 2500,
  showBetaFirmwareNotices: false,
  firmwareNotificationFrequency: "daily",
  monitoringEnabled: true,
  pollIntervalSeconds: 60,
  offlineDetectionEnabled: true,
  offlineFailureThreshold: 3,
  recoveryMinOfflineMinutes: 5,
  notifyOffline: true,
  notifyRecovery: true,
  notifyFirmware: true,
  notifyTemperature: true,
  notifyReboot: true,
  deviceNote: "",
  detailLevel: "normal",
  deviceClassSettings: "{}",
  deviceSettings: "{}",
  mqttGlobal: "{}",
  mqttOverrides: "{}",
  mqttTrustedBrokers: "[]",
  deviceCategories: JSON.stringify({ schema: "shelly-admin.device-categories/1", categories: DEFAULT_DEVICE_CATEGORIES }),
  scheduledRebootEnabled: false,
  scheduledRebootIntervalDays: 7,
  scheduledRebootMode: "maintenance-window",
  scheduledRebootTime: "03:00",
  rawRetentionHours: 48,
  aggregateRetentionDays: 90,
  bucketMinutes: 60,
  maxRawSamplesPerDevice: 10000,
  maxBucketsPerDevice: 10000,
  maxBytesPerDevice: 1048576,
  anomalyProfile: "Conservative",
  baselineWindowDays: 30,
  anomalyMinSamples: 24,
  anomalyWarmupSamples: 12,
  anomalyTriggerConsecutive: 3,
  anomalyClearConsecutive: 3,
  anomalyCooldownMinutes: 120,
  peerMinDevices: 3,
  peerFirmwareMajor: true,
  restartWindowHours: 24,
  restartThreshold: 3,
  enableRecovery: true,
  enableLatencyTrend: true,
  enableTemperatureTrend: true,
  enableRestartPattern: true,
  enableResources: true,
  enableElectrical: true,
  enablePeerComparison: true,
  protocol: "http",
  tlsRejectUnauthorized: true,
  tlsFingerprint256: "",
  deviceCredentials: "{}",
  desiredState: "{}",
  backupDirectory: "",
  backupRetentionCount: 10,
  backupRetentionDays: 90,
  backupFreshnessDays: 30,
  backupChunkSize: 8192,
  backupRebootTimeoutSeconds: 120,
  tlsAutomationEnabled: false,
  pkiSocketPath: "/run/shelly-pki/broker.sock",
  pkiCaPath: "/etc/shelly-pki/ca.crt",
  pkiDnsSuffix: "home.arpa",
  pkiIncludeIpSan: true,
  pkiValidDays: 365,
  pkiRenewBeforeDays: 30,
  pkiChunkSize: 3000,
  pkiRebootTimeoutSeconds: 120,
  pkiHandshakeTimeoutSeconds: 5,
  pkiBrokerTimeoutSeconds: 15,
  pkiRequireFreshBackup: true,
  configurationSnapshotsEnabled: true,
  configurationMaxSnapshots: 20
});

module.exports = function registerShellyAdminConfig(RED) {
  registerContextStoreRoute(RED);

  function ShellyAdminConfigNode(config) {
    RED.nodes.createNode(this, config);
    const node = this;
    const migratedConfig = migrateConfig(config);
    const text = (key, parameters, fallback) => translate(RED, node, key, parameters, fallback);
    node.scheduledRebootTimer = null;
    node.scheduledRebootStartTimer = null;

    function initializationFailed(error) {
      node.initializationError = publicError(error, { operation: "initialize" });
      safeNodeCall(node, "status", { fill: "red", shape: "ring", text: text("shelly-admin-config.status.error") });
      safeNodeCall(node, "error", node.initializationError.message);
    }

    try {
      node.runtime = new ShellyAdminRuntime(RED, node, migratedConfig, node.credentials || {});
      node.runtime.on("ready", (state) => {
        const persistenceKey = state.persistence && state.persistence.durable ? "status.readyPersistent" : "status.readyVolatile";
        safeNodeCall(node, "status", {
          fill: state.persistence && state.persistence.durable ? "green" : "yellow",
          shape: "dot",
          text: text(`shelly-admin-config.${persistenceKey}`, { count: state.inventoryCount })
        });
        warnAboutPersistence(RED, node, state.persistence);
        if (!node.scheduledRebootTimer) {
          const run = () => settleNodeCallback(node, async () => {
            if (!node.runtime || node.runtime.closed) return;
            const result = await node.runtime.runScheduledReboots();
            if (result && result.reason === "maintenance-busy") return;
          });
          node.scheduledRebootStartTimer = setTimeout(run, 60000);
          node.scheduledRebootTimer = setInterval(run, 15 * 60 * 1000);
          if (typeof node.scheduledRebootStartTimer.unref === "function") node.scheduledRebootStartTimer.unref();
          if (typeof node.scheduledRebootTimer.unref === "function") node.scheduledRebootTimer.unref();
        }
      });
      node.runtime.on("runtime-error", (error) => safeNodeCall(node, "error", error && error.message ? error.message : error));
      node.runtime.ready.catch(initializationFailed);
      safeNodeCall(node, "status", { fill: "grey", shape: "ring", text: text("shelly-admin-config.status.loading") });
    } catch (error) {
      initializationFailed(error);
    }

    node.handleEditorDeviceSettings = async () => {
      if (!node.runtime) return { schema: "shelly-admin.device-settings/3", global: {}, categories: normalizeDeviceCategories(migratedConfig.deviceCategories), classes: {}, devices: [] };
      if (node.runtime.ready) await node.runtime.ready;
      return node.runtime.getDeviceSettingsSnapshot();
    };

    node.handleEditorMqtt = async (body) => {
      if (!node.runtime) throw Object.assign(new Error("Runtime unavailable"), { code: "ERR_NODE_NOT_DEPLOYED" });
      await node.runtime.ready;
      if (body.action === "preview") return node.runtime.mqttManagement.preview(body.ids);
      if (body.action === "read") return node.runtime.mqttManagement.preview(body.ids, { readOnly: true });
      if (body.action === "apply") return node.runtime.mqttManagement.apply(body);
      throw Object.assign(new Error("Unsupported action"), { code: "ERR_MQTT_ACTION" });
    };

    node.on("close", (_removed, done) => settleNodeCallback(node, async () => {
      if (node.scheduledRebootStartTimer) clearTimeout(node.scheduledRebootStartTimer);
      if (node.scheduledRebootTimer) clearInterval(node.scheduledRebootTimer);
      if (node.runtime) await node.runtime.close();
    }, done));
  }

  RED.nodes.registerType("shelly-admin-config", ShellyAdminConfigNode, {
    credentials: {
      username: { type: "text" },
      password: { type: "password" },
      credentialProfiles: { type: "password" },
      deviceAuthOverrides: { type: "password" },
      tlsCa: { type: "password" }
    }
  });
};

function warnAboutPersistence(RED, node, persistence) {
  if (!persistence) return;
  const warnings = Array.isArray(persistence.warnings) && persistence.warnings.length
    ? persistence.warnings
    : persistence.warning
      ? [{ code: null, message: persistence.warning, parameters: {} }]
      : [];
  for (const warning of warnings) {
    const message = warning.code
      ? translate(RED, node, `shelly-admin-config.storage.${warning.code}`, warning.parameters, warning.message)
      : warning.message;
    safeNodeCall(node, "warn", message);
  }
}

function migrateConfig(config) {
  const result = { ...(config || {}) };
  for (const [key, fallback] of Object.entries(CONFIG_DEFAULTS)) {
    if (result[key] === undefined || result[key] === null || typeof fallback === "number" && String(result[key]).trim() === "") {
      result[key] = fallback;
    }
  }
  // 1.0.6 and older had four hard-coded classes. Materialize those exact IDs
  // into the config node without rewriting the node ID or device assignments.
  // dashboardCritical defaults from the historical stable ID, never the name.
  result.deviceCategories = JSON.stringify({
    schema: "shelly-admin.device-categories/1",
    categories: normalizeDeviceCategories(result.deviceCategories).map(({ id, name, order, dashboardCritical }) => ({ id, name, order, dashboardCritical }))
  });
  return result;
}

module.exports.CONFIG_DEFAULTS = CONFIG_DEFAULTS;
module.exports.migrateConfig = migrateConfig;

function registerContextStoreRoute(RED) {
  if (!RED || !RED.httpAdmin || typeof RED.httpAdmin.get !== "function" || registeredHttpAdmins.has(RED.httpAdmin)) return;
  registeredHttpAdmins.add(RED.httpAdmin);
  registerBackupRoutes(RED);
  const permission = RED.auth && typeof RED.auth.needsPermission === "function"
    ? RED.auth.needsPermission("shelly-admin.read")
    : (_request, response) => {
      const body = { error: { code: "ERR_PERMISSION_MIDDLEWARE_UNAVAILABLE", message: "Node-RED permission middleware is unavailable." } };
      if (response && typeof response.status === "function") return response.status(403).json(body);
      if (response) response.statusCode = 403;
      if (response && typeof response.json === "function") return response.json(body);
      if (response && typeof response.end === "function") return response.end(JSON.stringify(body));
      return undefined;
    };
  RED.httpAdmin.get("/shelly-admin/context-stores", permission, (_request, response) => {
    try {
      const stores = listContextStores(RED);
      response.json({
        stores,
        hasFileStore: stores.some((store) => store.durable)
      });
    } catch (error) {
      response.status(500).json({ error: publicError(error, { operation: "list-context-stores" }) });
    }
  });
  RED.httpAdmin.get("/shelly-admin/config/:id/device-settings", permission, async (request, response) => {
    try {
      const node = RED.nodes.getNode(request.params.id);
      if (!node || typeof node.handleEditorDeviceSettings !== "function") {
        response.status(404).json({ error: { code: "ERR_NODE_NOT_DEPLOYED", message: "Deploy the configuration node before loading device settings." } });
        return;
      }
      if (typeof response.set === "function") response.set("Cache-Control", "no-store");
      response.status(200).json(await node.handleEditorDeviceSettings());
    } catch (error) {
      response.status(400).json({ error: publicError(error, { operation: "editor-device-settings" }) });
    }
  });
  if (typeof RED.httpAdmin.post === "function") {
    const authorized = (kind) => RED.auth && typeof RED.auth.needsPermission === "function"
      ? RED.auth.needsPermission(`shelly-admin.${kind}`)
      : (_request, response) => response.status(403).json({ error: { code: "ERR_PERMISSION_MIDDLEWARE_UNAVAILABLE" } });
    const guard = (kind) => async (request, response) => {
      response.set && response.set("Cache-Control", "no-store");
      const body = request.body;
      const headers = request.headers || {};
      const fail = (status, code) => response.status(status).json({ error: { code } });
      if (!body || typeof body !== "object" || Array.isArray(body) || body.action !== kind ||
        !Array.isArray(body.ids) || Object.keys(body).some((key) => !["action", "ids", "fingerprint", "confirm", "confirmReboot", "confirmBrokerChange"].includes(key))) return fail(400, "ERR_MQTT_REQUEST");
      // Same-origin XMLHttpRequest required for all editor calls, including preview.
      const origin = headers.origin || headers.referer;
      if (headers["x-requested-with"] !== "XMLHttpRequest" ||
          headers["sec-fetch-site"] && !["same-origin", "none"].includes(headers["sec-fetch-site"]) ||
          origin && !sameOrigin(origin, request.secure ? "https" : "http", headers.host)) return fail(403, "ERR_MQTT_ORIGIN");
      if (kind === "apply" && (body.confirm !== true || typeof body.fingerprint !== "string" || body.fingerprint.length !== 64)) return fail(400, "ERR_MQTT_CONFIRM");
      try {
        const node = RED.nodes.getNode(request.params.id);
        if (!node || typeof node.handleEditorMqtt !== "function") return fail(404, "ERR_NODE_NOT_DEPLOYED");
        return response.status(200).json(await node.handleEditorMqtt(body));
      } catch (error) {
        return fail(error.code === "ERR_BUSY" ? 409 : 400, /^[A-Z0-9_]+$/.test(error.code || "") ? error.code : "ERR_MQTT_ACTION");
      }
    };
    RED.httpAdmin.post("/shelly-admin/config/:id/mqtt/preview", authorized("read"), guard("preview"));
    RED.httpAdmin.post("/shelly-admin/config/:id/mqtt/read", authorized("read"), guard("read"));
    RED.httpAdmin.post("/shelly-admin/config/:id/mqtt/apply", authorized("write"), guard("apply"));
  }
}

function sameOrigin(origin, protocol, host) {
  try { const url = new URL(origin); return !!host && url.host.toLowerCase() === host.toLowerCase() && url.protocol === `${protocol}:`; }
  catch { return false; }
}
