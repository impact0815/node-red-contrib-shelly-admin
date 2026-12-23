"use strict";

/**
 * Node-RED monitoring adapter. It preserves output ordering and keeps lifecycle, persistence, and safety decisions in the shared runtime.
 */

const { normalizeAction, registerEditorActionRoute } = require("../lib/actions");
const { finish, safeNodeCall, settleNodeCallback, translate } = require("../lib/node-red");
const { publicError } = require("../lib/util");

module.exports = function registerShellyAdminMonitor(RED) {
  registerEditorActionRoute(RED);

  function ShellyAdminMonitorNode(config) {
    RED.nodes.createNode(this, config);
    const node = this;
    const text = (key, parameters, fallback) => translate(RED, node, key, parameters, fallback);
    node.admin = RED.nodes.getNode(config.admin);
    node.running = false;
    node.interval = null;
    node.initialTimer = null;
    node.periodicEnabled = config.periodic !== false && config.periodic !== "false";
    // Every (re)schedule increments the generation. A tick that was already
    // running when the schedule changed (enable/disable, redeploy, close) must
    // not re-arm an outdated timer chain; otherwise two chains would poll in
    // parallel and produce ERR_BUSY noise.
    let scheduleGeneration = 0;
    let closed = false;

    /**
     * Effective scheduler period in seconds. Evaluated on every tick instead of
     * once in the constructor: during Node-RED start the runtime inventory is
     * usually not loaded yet, so a constructor-time value would ignore shorter
     * per-category or per-device poll intervals until the next deploy.
     * Lower bound is 10 s (enforced by the runtime helper).
     */
    function effectiveSeconds() {
      const fallback = Number(config.intervalSeconds) || 60;
      return node.admin && node.admin.runtime && typeof node.admin.runtime.getMinimumPollIntervalSeconds === "function"
        ? node.admin.runtime.getMinimumPollIntervalSeconds(fallback)
        : Math.max(10, fallback);
    }

    function clearSchedule() {
      scheduleGeneration += 1;
      if (node.interval) clearTimeout(node.interval);
      if (node.initialTimer) clearTimeout(node.initialTimer);
      node.interval = null;
      node.initialTimer = null;
    }

    /**
     * Self-rescheduling timer chain (no setInterval). The next tick is armed
     * only after the previous scheduled run settled, so runs never overlap.
     * The delay is measured from the tick start, which keeps the cadence equal
     * to the configured interval instead of "interval + run duration".
     */
    function schedule(includeInitial = false) {
      clearSchedule();
      if (!node.periodicEnabled || closed) return;
      const generation = scheduleGeneration;
      const current = () => generation === scheduleGeneration && node.periodicEnabled && !closed;
      const arm = (delayMs) => {
        if (current()) node.interval = setTimeout(tick, Math.max(1000, delayMs));
      };
      const tick = async () => {
        if (!current()) return;
        const startedAt = Date.now();
        if (node.admin && node.admin.runtime && node.admin.runtime.ready) {
          await Promise.resolve(node.admin.runtime.ready).catch(() => {});
        }
        // A manual/editor run may still be active; skip silently instead of
        // emitting ERR_BUSY for a background tick.
        if (current() && !node.running) {
          await settleNodeCallback(node, () => execute({ action: "start", topic: "shelly-admin/periodic-monitor", scheduled: true }));
        }
        arm(effectiveSeconds() * 1000 - (Date.now() - startedAt));
      };
      arm(effectiveSeconds() * 1000);
      if (includeInitial) {
        node.initialTimer = setTimeout(() => {
          node.initialTimer = null;
          if (!current() || node.running) return;
          settleNodeCallback(node, () => execute({ action: "start", topic: "shelly-admin/initial-monitor", scheduled: true }));
        }, Math.min(5000, effectiveSeconds() * 1000));
      }
    }

    async function execute(msg = {}) {
      if (!node.admin || !node.admin.runtime) {
        const error = { code: "ERR_CONFIG", message: text("shelly-admin-monitor.error.noConfig") };
        sendError(node, msg, error, text);
        return { accepted: false, error };
      }
      let action;
      try {
        action = normalizeAction("monitor", msg.action, "start");
      } catch (error) {
        const serialized = publicError(error, { operation: "monitor" });
        sendError(node, msg, serialized, text);
        return { accepted: false, error: serialized };
      }
      // Central finding acknowledgement (shared with the Monitor editor).
      // Read-only `finding-acks` returns the current state; `finding-ack`
      // changes it. Neither contacts a device. Output 1, never echoes msg data.
      if (action === "finding-ack" || action === "finding-acks") {
        try {
          const result = action === "finding-acks"
            ? node.admin.runtime.getFindingAcknowledgementState()
            : node.admin.runtime.setFindingAcknowledgement(String(msg.findingId || ""), String(msg.mode || ""), { allowMissing: true, severity: msg.severity, kind: msg.kind, deviceId: msg.deviceId });
          safeNodeCall(node, "send", [{ topic: "shelly-admin/monitor/finding-acks", payload: result }, null, null]);
          return result;
        } catch (error) {
          const serialized = publicError(error, { operation: action });
          sendError(node, msg, serialized, text);
          return { accepted: false, error: serialized };
        }
      }
      if (["refresh-device", "wait-device", "remove-device"].includes(action)) {
        try {
          if (!msg.device) throw Object.assign(new Error("msg.device is required for this action."), { code: "ERR_DEVICE_REQUIRED" });
          let result;
          if (action === "remove-device") {
            if (msg.confirm !== true) throw Object.assign(new Error("Removing an inventory device requires msg.confirm === true."), { code: "ERR_CONFIRMATION_REQUIRED" });
            result = await node.admin.runtime.removeDevice(msg.device);
          } else {
            const snapshot = await node.admin.runtime.refreshDevice(msg.device, {
              wait: action === "wait-device",
              timeoutMs: msg.timeoutMs,
              intervalMs: msg.intervalMs
            });
            result = { schema: "shelly-admin.device-refresh-result/1", timestamp: new Date().toISOString(), action, device: msg.device, snapshot };
          }
          safeNodeCall(node, "send", [output(msg, `shelly-admin/device/${action}`, result), null, null]);
          return result;
        } catch (error) {
          const serialized = publicError(error, { operation: action, device: msg.device || null });
          sendError(node, msg, serialized, text);
          return { accepted: false, error: serialized };
        }
      }
      if (action === "cancel") {
        const result = node.admin.runtime.cancel("monitor", msg.reason || "message-action");
        safeNodeCall(node, "status", {
          fill: result.accepted ? "yellow" : "grey",
          shape: "ring",
          text: text(result.accepted ? "shelly-admin-monitor.status.cancelling" : "shelly-admin-monitor.status.idle")
        });
        safeNodeCall(node, "send", [null, output(msg, "shelly-admin/monitor/lifecycle", result), null]);
        return result;
      }
      if (action === "status") {
        const result = node.admin.runtime.operationStatus("monitor");
        result.periodicEnabled = node.periodicEnabled;
        result.intervalSeconds = effectiveSeconds();
        safeNodeCall(node, "send", [output(msg, "shelly-admin/monitor/status", result), null, null]);
        return result;
      }
      if (action === "enable" || action === "disable") {
        node.periodicEnabled = action === "enable";
        schedule(false);
        const result = {
          schema: "shelly-admin.monitor-schedule/1",
          timestamp: new Date().toISOString(),
          operation: "monitor",
          action,
          state: node.periodicEnabled ? "enabled" : "disabled",
          periodicEnabled: node.periodicEnabled,
          intervalSeconds: effectiveSeconds()
        };
        safeNodeCall(node, "status", { fill: "grey", shape: "ring", text: text(node.periodicEnabled ? "shelly-admin-monitor.status.enabled" : "shelly-admin-monitor.status.disabled", { seconds: result.intervalSeconds }) });
        safeNodeCall(node, "send", [output(msg, "shelly-admin/monitor/schedule", result), null, null]);
        return result;
      }
      if (node.running) {
        const error = { code: "ERR_BUSY", message: text("shelly-admin-monitor.error.busy"), retryable: true };
        safeNodeCall(node, "send", [null, null, output(msg, "shelly-admin/monitor/errors", { schema: "shelly-admin.errors/1", timestamp: new Date().toISOString(), errors: [error] })]);
        return { accepted: false, error };
      }
      node.running = true;
      safeNodeCall(node, "status", { fill: "blue", shape: "dot", text: text("shelly-admin-monitor.status.polling") });
      try {
        const result = await node.admin.runtime.monitor({
          automationMode: msg.automationMode || config.automationMode || "notify",
          firmwarePolicy: msg.firmwarePolicy || config.firmwarePolicy || undefined,
          scheduled: msg.scheduled === true,
          onProgress(progress) {
            safeNodeCall(node, "status", {
              fill: progress.state === "cancel-requested" ? "yellow" : "blue",
              shape: progress.state === "cancel-requested" ? "ring" : "dot",
              text: text("shelly-admin-monitor.status.progress", { processed: progress.processed, total: progress.total, phase: text(`shelly-admin-monitor.phase.${progress.phase}`, {}, progress.phase) })
            });
            safeNodeCall(node, "send", [null, output(msg, "shelly-admin/monitor/progress", progress), null]);
          }
        });
        const outputMode = normalizeOutputMode(msg.outputMode || config.outputMode);
        const selectedObservations = filterObservations(result.observations, outputMode);
        const critical = result.summary.critical;
        const warnings = result.summary.warnings + result.errors.length;
        const statusKey = critical ? "critical" : warnings ? "warning" : "ready";
        const detailedStatus = result.summary.anomalies !== undefined || result.summary.warmup !== undefined;
        safeNodeCall(node, "status", result.state === "cancelled" ? {
          fill: "yellow",
          shape: "ring",
          text: text("shelly-admin-monitor.status.cancelled", { processed: result.summary.processed, total: result.summary.total })
        } : {
          fill: critical ? "red" : warnings ? "yellow" : "green",
          shape: "dot",
          text: text(`shelly-admin-monitor.status.${statusKey}${detailedStatus ? "Detailed" : ""}`, {
            online: result.summary.reachable,
            offline: result.summary.unreachable,
            warnings,
            critical,
            anomalies: result.summary.actionableAnomalies ?? result.summary.anomalies ?? 0,
            firmware: result.summary.firmwareUpdates || 0,
            temperature: result.summary.temperatureWarnings || 0,
            warmup: result.summary.warmup || 0
          })
        });
        safeNodeCall(node, "send", [
          output(msg, "shelly-admin/health", result),
          output(msg, "shelly-admin/alerts", {
            schema: "shelly-admin.alerts/2",
            timestamp: result.timestamp,
            runId: result.runId,
            state: result.state,
            lifecycle: result.lifecycle,
            mode: outputMode,
            observations: selectedObservations,
            temperatureEvents: result.safetyEvents,
            actions: result.actions,
            summaryText: result.summaryText,
            summaryTextDe: result.summaryTextDe,
            humanSummary: result.humanSummary,
            findingsSummary: result.findingsSummary,
            cards: result.cards
          }),
          result.errors.length ? output(msg, "shelly-admin/monitor/errors", { schema: "shelly-admin.errors/1", timestamp: result.timestamp, runId: result.runId, errors: result.errors }) : null
        ]);
        return result;
      } catch (error) {
        const serialized = publicError(error, { operation: "monitor" });
        sendError(node, msg, serialized, text);
        return { accepted: false, error: serialized };
      } finally {
        node.running = false;
      }
    }

    node.handleEditorAction = (request = {}) => {
      if (request.action === "finding-ack") {
        if (!node.admin || !node.admin.runtime) throw Object.assign(new Error("Config unavailable"), { code: "ERR_CONFIG" });
        const state = node.admin.runtime.setFindingAcknowledgement(String(request.findingId || ""), String(request.mode || ""));
        // Let a connected dashboard update immediately (same as message API).
        safeNodeCall(node, "send", [{ topic: "shelly-admin/monitor/finding-acks", payload: state }, null, null]);
        return { accepted: false, acknowledgements: state };
      }
      const action = normalizeAction("monitor", request.action, "start");
      if (["refresh-device", "wait-device", "remove-device"].includes(action)) {
        if (!node.admin || !node.admin.runtime) throw Object.assign(new Error(text("shelly-admin-monitor.error.noConfig")), { code: "ERR_CONFIG" });
        const selector = request.device;
        if (!selector) throw Object.assign(new Error("A device ID is required."), { code: "ERR_DEVICE_REQUIRED" });
        if (action === "remove-device") {
          if (request.confirm !== true) throw Object.assign(new Error("Removing an inventory device requires explicit confirmation."), { code: "ERR_CONFIRMATION_REQUIRED" });
          return node.admin.runtime.removeDevice(selector).then((result) => ({ accepted: true, action, ...result }));
        }
        return node.admin.runtime.refreshDevice(selector, {
          wait: action === "wait-device",
          timeoutMs: request.timeoutMs,
          intervalMs: request.intervalMs
        }).then((snapshot) => ({ accepted: true, action, device: selector, snapshot }));
      }
      if (!["cancel", "status", "enable", "disable"].includes(action)) {
        if (node.running) throw Object.assign(new Error(text("shelly-admin-monitor.error.busy")), { code: "ERR_BUSY" });
        setImmediate(() => settleNodeCallback(node, () => execute({ ...request, action, topic: "shelly-admin/editor-action" })));
        return { accepted: true, action, state: "started" };
      }
      return execute({ ...request, action, topic: "shelly-admin/editor-action" });
    };

    node.handleEditorFindings = async () => {
      if (!node.admin || !node.admin.runtime || typeof node.admin.runtime.getCurrentFindings !== "function") {
        return {
          schema: "shelly-admin.findings/1",
          timestamp: new Date().toISOString(),
          empty: true,
          hasInformation: false,
          actionableEmpty: true,
          summaryText: "0 policy-eligible firmware updates • 0 temperature warnings • 0 offline • 0 actionable anomalies • 0 critical",
          summaryTextDe: "0 berechtigte Firmwareupdates • 0 Temperaturwarnungen • 0 offline • 0 handlungsrelevante Anomalien • 0 kritisch",
          findingsSummary: { total: 0, actionable: 0, firmwareUpdates: 0, temperatureWarnings: 0, offlineDevices: 0, anomalies: 0, actionableAnomalies: 0, informational: 0, critical: 0 },
          cards: { firmware: [], temperature: [], recovery: [], trends: [], resources: [], electrical: [], anomalies: [] },
          findings: []
        };
      }
      if (node.admin.runtime.ready) await node.admin.runtime.ready;
      return node.admin.runtime.getCurrentFindings();
    };

    node.handleEditorHistory = async (query = {}) => {
      if (!node.admin || !node.admin.runtime || typeof node.admin.runtime.getFindingHistory !== "function") {
        return { schema: "shelly-admin.finding-history/1", timestamp: new Date().toISOString(), limit: 50, totalAvailable: 0, empty: true, entries: [] };
      }
      if (node.admin.runtime.ready) await node.admin.runtime.ready;
      return node.admin.runtime.getFindingHistory(query.limit);
    };

    node.handleEditorDevices = async (query = {}) => {
      if (!node.admin || !node.admin.runtime || typeof node.admin.runtime.getDeviceDetails !== "function") {
        return { schema: "shelly-admin.device-details/1", timestamp: new Date().toISOString(), empty: true, devices: [], selectedDeviceId: null, details: null };
      }
      if (node.admin.runtime.ready) await node.admin.runtime.ready;
      return node.admin.runtime.getDeviceDetails(query.device);
    };

    node.on("input", (msg, _send, done) => settleNodeCallback(node, () => execute(msg), done));
    schedule(true);
    node.on("close", (_removed, done) => {
      closed = true;
      clearSchedule();
      if (node.running && node.admin && node.admin.runtime) node.admin.runtime.cancel("monitor", "node-close");
      finish(done);
    });
  }

  RED.nodes.registerType("shelly-admin-monitor", ShellyAdminMonitorNode);
};

function output(original, topic, payload) {
  return { ...original, topic, payload, shellyAdmin: { schema: payload.schema, timestamp: payload.timestamp, runId: payload.runId || null, state: payload.state || null } };
}

function normalizeOutputMode(value) {
  return ["current", "transitions", "current-and-transitions"].includes(value)
    ? value
    : "current-and-transitions";
}

function filterObservations(observations, mode) {
  const items = Array.isArray(observations) ? observations : [];
  if (mode === "transitions") return items.filter((item) => ["opened", "updated", "cleared"].includes(item.lifecycle));
  if (mode === "current") return items.filter((item) => !["cleared", "suppressed"].includes(item.lifecycle));
  return items;
}

function sendError(node, msg, error, text) {
  safeNodeCall(node, "status", { fill: "red", shape: "ring", text: text("shelly-admin-monitor.status.error") });
  safeNodeCall(node, "send", [null, null, output(msg, "shelly-admin/monitor/errors", { schema: "shelly-admin.errors/1", timestamp: new Date().toISOString(), errors: [error] })]);
}

module.exports.filterObservations = filterObservations;
module.exports.normalizeOutputMode = normalizeOutputMode;
