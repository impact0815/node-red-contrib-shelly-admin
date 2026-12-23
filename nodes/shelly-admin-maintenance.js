"use strict";

const { normalizeAction, registerEditorActionRoute } = require("../lib/actions");
const { finish, safeNodeCall, settleNodeCallback, translate } = require("../lib/node-red");
const { resolveFirmwareCheckTimeoutMs } = require("../lib/runtime");
const { publicError } = require("../lib/util");
const { ACTIONS: DEVICE_AUTH_ACTIONS } = require("../lib/device-auth-service");

module.exports = function registerShellyAdminMaintenance(RED) {
  registerEditorActionRoute(RED);

  function ShellyAdminMaintenanceNode(config) {
    RED.nodes.createNode(this, config);
    const node = this;
    const text = (key, parameters, fallback) => translate(RED, node, key, parameters, fallback);
    node.admin = RED.nodes.getNode(config.admin);
    node.running = false;
    node.activeProgress = null;
    node.authRun = null;
    node.authLastResult = null;
    node.interval = null;
    node.scheduledRebootListener = (event) => safeNodeCall(node, "send", [null, output({}, "shelly-admin/maintenance/scheduled-reboot", event), null]);
    if (node.admin && node.admin.runtime && typeof node.admin.runtime.on === "function") node.admin.runtime.on("scheduled-reboot-event", node.scheduledRebootListener);

    async function execute(msg = {}, scheduled = false, oneTimePassword) {
      if (!node.admin || !node.admin.runtime) {
        const error = { code: "ERR_CONFIG", message: text("shelly-admin-maintenance.error.noConfig") };
        sendError(node, msg, error, text);
        return { accepted: false, error };
      }
      if (msg.action === "scheduled-reboot-check") {
        const status = node.admin.runtime.getScheduledRebootStatus();
        safeNodeCall(node, "send", [output(msg, "shelly-admin/maintenance/scheduled-reboot/status", status), null, null]);
        return status;
      }
      if (msg.action === "scheduled-reboot-now") {
        const result = await node.admin.runtime.runScheduledReboots({ onProgress(progress) {
          node.activeProgress = progress;
          setProgressStatus(node, progress, text);
          safeNodeCall(node, "send", [null, output(msg, "shelly-admin/maintenance/progress", progress), null]);
        } });
        safeNodeCall(node, "send", [output(msg, "shelly-admin/maintenance/result", result), null, null]);
        return result;
      }
      // Auth actions are isolated from the existing maintenance flow and never
      // echo message payloads (which may contain unrelated user secrets).
      if (DEVICE_AUTH_ACTIONS.has(String(msg.action || config.action || ""))) {
        if (scheduled) return { accepted: false };
        if (node.running || (node.securityQueued && oneTimePassword === undefined)) {
          const error = { code: "ERR_BUSY", message: "A maintenance operation is active." };
          safeNodeCall(node, "send", [null, null, { topic: "shelly-admin/device-auth/errors", payload: { schema: "shelly-admin.errors/1", errors: [error] } }]);
          return { accepted: false, error };
        }
        node.running = true;
        const action = msg.action || config.action;
        node.authLastResult = null;
        node.authRun = { schema: "shelly-admin.device-auth-status/1", action, state: "running", startedAt: new Date().toISOString(), processed: 0, total: 0, last: null };
        try {
          // Never trust message passwords or payloads. Only the deployed
          // Maintenance credential is permitted, regardless of entry point.
          const forbiddenInlineFields = ["password", "credentials", "authPassword", "newPassword", "confirmPassword", "passwordConfirmation", "passwordConfirm"];
          if (forbiddenInlineFields.some((key) => Object.prototype.hasOwnProperty.call(msg, key) ||
              (msg.payload && typeof msg.payload === "object" && Object.prototype.hasOwnProperty.call(msg.payload, key)))) {
            throw Object.assign(new Error("Inline secrets are forbidden"), { code: "ERR_AUTH_INLINE_SECRET" });
          }
          const result = await node.admin.runtime.manageDeviceAuth({
            action,
            selectors: msg.devices !== undefined ? msg.devices : String(config.deviceSelectors || "").split(/[\n,]+/).map((item) => item.trim()).filter(Boolean),
            allowAll: msg.allowAll === true,
            dryRun: msg.dryRun !== false,
            confirm: msg.confirm === true,
            confirmRemove: msg.confirmRemove === true,
            confirmAllRemove: msg.confirmAllRemove,
            allowHttp: msg.allowHttp === true,
            fallbackToHttp: msg.fallbackToHttp === true,
            updateConfigPassword: msg.updateConfigPassword === true,
            password: oneTimePassword === undefined ? node.credentials && node.credentials.authPassword : oneTimePassword,
            onProgress(progress) {
              node.authRun = { ...node.authRun, state: "running", processed: progress.processed, total: progress.total, last: progress.last };
              safeNodeCall(node, "status", { fill: "blue", shape: "dot", text: `Security ${progress.processed}/${progress.total}` });
              safeNodeCall(node, "send", [null, { topic: "shelly-admin/device-auth/progress", payload: progress }, null]);
            }
          });
          node.authLastResult = result;
          node.authRun = { ...node.authRun, state: result.state, finishedAt: new Date().toISOString() };
          safeNodeCall(node, "status", { fill: result.summary.failed ? "yellow" : "green", shape: "dot", text: `Security ${result.summary.processed}/${result.summary.selected}` });
          safeNodeCall(node, "send", [{ topic: "shelly-admin/device-auth/result", payload: result }, null, null]);
          return result;
        } catch (error) {
          // Error messages from devices must not leak auth material into debug.
          const safe = { code: /^[A-Z0-9_]+$/.test(String(error && error.code || "")) ? error.code : "ERR_DEVICE_AUTH", message: "Device authentication request rejected or failed; check confirmation, credential storage and selection." };
          node.authRun = { ...node.authRun, state: "rejected", finishedAt: new Date().toISOString(), error: safe };
          safeNodeCall(node, "status", { fill: "red", shape: "ring", text: `Security: ${safe.code}` });
          safeNodeCall(node, "send", [null, null, { topic: "shelly-admin/device-auth/errors", payload: { schema: "shelly-admin.errors/1", errors: [safe] } }]);
          return { accepted: false, error: safe };
        } finally { node.running = false; }
      }
      let requestedAction;
      try {
        requestedAction = normalizeAction("maintenance", msg.action, scheduled ? "start" : config.action || "check");
      } catch (error) {
        const serialized = publicError(error, { operation: "maintenance" });
        sendError(node, msg, serialized, text);
        return { accepted: false, error: serialized };
      }
      if (requestedAction === "cancel") {
        const result = node.admin.runtime.cancel("maintenance", msg.reason || "message-action");
        safeNodeCall(node, "status", {
          fill: result.accepted ? "yellow" : "grey",
          shape: "ring",
          text: text(result.accepted ? "shelly-admin-maintenance.status.cancelling" : "shelly-admin-maintenance.status.idle")
        });
        safeNodeCall(node, "send", [null, output(msg, "shelly-admin/maintenance/lifecycle", result), null]);
        return result;
      }
      // Read-only repository overview. Runs even while a maintenance run is
      // active because it neither contacts devices nor changes any state.
      if (requestedAction === "backup-list") {
        try {
          const result = await node.admin.runtime.listBackups({ deviceId: typeof msg.deviceId === "string" ? msg.deviceId : undefined, limit: msg.limit });
          safeNodeCall(node, "send", [output(msg, "shelly-admin/maintenance/backup-list", result), null, null]);
          return result;
        } catch (error) {
          const serialized = publicError(error, { operation: "maintenance" });
          sendError(node, msg, serialized, text);
          return { accepted: false, error: serialized };
        }
      }
      if (requestedAction === "status") {
        const result = node.admin.runtime.operationStatus("maintenance");
        safeNodeCall(node, "send", [output(msg, "shelly-admin/maintenance/status", result), null, null]);
        return result;
      }
      if (node.running) {
        const error = {
          code: "ERR_BUSY",
          message: text("shelly-admin-maintenance.error.busy"),
          retryable: true,
          activeRun: node.activeProgress
        };
        safeNodeCall(node, "send", [null, null, output(msg, "shelly-admin/maintenance/errors", {
          schema: "shelly-admin.errors/1",
          timestamp: new Date().toISOString(),
          activeRun: node.activeProgress,
          errors: [error]
        })]);
        return { accepted: false, error };
      }
      const scheduledAuto = scheduled && config.scheduleMode === "auto" && config.automaticUpdates === true;
      const action = requestedAction === "start" ? scheduled ? scheduledAuto ? "update" : "check" : config.action || "check" : requestedAction;
      const firmwareCheckTimeoutMs = resolveFirmwareCheckTimeoutMs(
        msg.firmwareCheckTimeoutMs,
        node.admin.runtime.config && node.admin.runtime.config.firmwareCheckTimeoutMs
      );
      node.running = true;
      node.activeProgress = {
        action,
        state: "started",
        phase: "starting",
        processed: 0,
        total: 0,
        startedAt: new Date().toISOString(),
        configuredTimeouts: { firmwareCheckMs: firmwareCheckTimeoutMs }
      };
      setProgressStatus(node, node.activeProgress, text);
      try {
        const result = await node.admin.runtime.maintain({
          action,
           selectors: msg.allowAll === true && !Array.isArray(msg.devices) ? [] : msg.devices || config.deviceSelectors,
          deviceClass: msg.deviceClass || config.deviceClass || undefined,
          allowAll: Array.isArray(msg.devices) ? msg.allowAll === true : msg.allowAll === true || config.allowAll === true,
          dryRun: msg.dryRun !== undefined ? msg.dryRun : config.dryRun !== false,
          confirmed: scheduledAuto ? true : msg.confirm === true,
          requireConfirmation: !scheduledAuto,
          firmwarePolicy: msg.firmwarePolicy || config.firmwarePolicy || "stable",
          staggerSeconds: msg.staggerSeconds ?? config.staggerSeconds,
          validationTimeoutSeconds: msg.validationTimeoutSeconds ?? config.validationTimeoutSeconds,
          waitBeforeValidationSeconds: msg.waitBeforeValidationSeconds ?? config.waitBeforeValidationSeconds,
          firmwareCheckTimeoutMs,
          deviceTimeoutMs: (msg.deviceTimeoutSeconds ?? config.deviceTimeoutSeconds) * 1000,
          runTimeoutMs: (msg.runTimeoutSeconds ?? config.runTimeoutSeconds) * 1000,
          condition: msg.condition || conditionFromConfig(config),
          // An explicit message value must override the node setting.  The old
          // boolean OR made msg.failFast:false ineffective when the editor
          // setting was true, which could stop a fleet run after one device.
          failFast: msg.failFast !== undefined ? msg.failFast === true : config.failFast === true,
          encrypt: msg.encrypt !== false,
          // Fleet backup (1.1.0): only evaluated with allowAll and no msg.devices.
          backupScope: msg.backupScope,
          includeCritical: msg.includeCritical === true,
          confirmCritical: msg.confirmCritical === true,
          keepPerDevice: msg.keepPerDevice,
          backupRef: msg.backupRef,
          snapshotId: msg.snapshotId,
          setBaseline: msg.setBaseline === true,
           certificate: msg.certificate,
           planId: msg.planId,
           deploymentMode: msg.deploymentMode || msg.tlsDeploymentMode,
           rebootTimeoutMs: msg.rebootTimeoutSeconds ? Number(msg.rebootTimeoutSeconds) * 1000 : undefined,
          onProgress(progress) {
            node.activeProgress = progress;
            setProgressStatus(node, progress, text);
            safeNodeCall(node, "send", [null, output(msg, "shelly-admin/maintenance/progress", progress), null]);
          }
        });
        const failed = result.summary.errors + result.summary.timeouts;
        const fullyProcessed = result.summary.processed === result.summary.selected;
        safeNodeCall(node, "status", result.state === "cancelled" ? {
          fill: "yellow",
          shape: "ring",
          text: text("shelly-admin-maintenance.status.cancelled", { action: actionLabel(text, action), processed: result.summary.processed, total: result.summary.selected })
        } : {
          fill: failed || !fullyProcessed ? "yellow" : "green",
          shape: "dot",
          text: text(fullyProcessed ? "shelly-admin-maintenance.status.done" : "shelly-admin-maintenance.status.stopped", {
            action: actionLabel(text, action),
            processed: result.summary.processed,
            total: result.summary.selected,
             checked: result.summary.checked || 0,
             eligible: result.summary.eligible || 0,
             skipped: result.summary.skipped || 0,
             updated: result.summary.updated || 0,
             failed: result.summary.failed || 0,
            timeouts: result.summary.timeouts,
            errors: result.summary.errors,
            firmwareTimeoutMs: result.configuredTimeouts.firmwareCheckMs
          })
        });
        safeNodeCall(node, "send", [
          output(msg, "shelly-admin/maintenance/result", result),
          null,
          result.errors.length ? output(msg, "shelly-admin/maintenance/errors", {
            schema: "shelly-admin.errors/1",
            timestamp: result.timestamp,
            runId: result.runId,
            state: result.state,
            configuredTimeouts: result.configuredTimeouts,
            errors: result.errors
          }) : null
        ]);
        return result;
      } catch (error) {
        const serialized = publicError(error, { operation: action });
        if (serialized.code === "ERR_BUSY") {
          safeNodeCall(node, "send", [null, null, output(msg, "shelly-admin/maintenance/errors", {
            schema: "shelly-admin.errors/1",
            timestamp: new Date().toISOString(),
            activeRun: serialized.details && serialized.details.activeRun || node.activeProgress,
            errors: [serialized]
          })]);
        } else {
          sendError(node, msg, serialized, text);
        }
        return { accepted: false, error: serialized };
      } finally {
        node.running = false;
        node.activeProgress = null;
      }
    }

    // The dedicated administrator route keeps the one-time candidate separate
    // from messages and the saved Maintenance node credential.
    node.handleEditorSecurityAction = (request = {}, oneTimePassword) => {
      if (!DEVICE_AUTH_ACTIONS.has(String(request.action || ""))) {
        throw Object.assign(new Error("Unsupported security action"), { code: "ERR_AUTH_ACTION" });
      }
      if (node.running || node.securityQueued) throw Object.assign(new Error("Security operation already active"), { code: "ERR_BUSY" });
      if (["auth-set", "auth-set-default", "auth-rotate"].includes(request.action) && typeof oneTimePassword !== "string") {
        throw Object.assign(new Error("New password is required"), { code: "ERR_AUTH_PASSWORD_REQUIRED" });
      }
      // A reference to the secret only survives in this asynchronous invocation.
      // Never copy it into a Node-RED message, credential property or output.
      node.securityQueued = true;
      setImmediate(() => {
        node.securityQueued = false;
        settleNodeCallback(node, () => execute({ ...request, action: request.action, topic: "shelly-admin/editor-security" }, false, oneTimePassword));
      });
      return { accepted: true, action: request.action, state: "started" };
    };

    node.handleEditorAction = (request = {}) => {
      const action = DEVICE_AUTH_ACTIONS.has(String(request.action || "")) ? request.action : normalizeAction("maintenance", request.action, "start");
      if (!["cancel", "status"].includes(action)) {
        if (node.running || node.securityQueued) throw Object.assign(new Error(text("shelly-admin-maintenance.error.busy")), { code: "ERR_BUSY" });
        setImmediate(() => settleNodeCallback(node, () => execute({ ...request, action, topic: "shelly-admin/editor-action" }, false)));
        return { accepted: true, action, state: "started" };
      }
      return execute({ ...request, action, topic: "shelly-admin/editor-action" }, false);
    };

    node.handleEditorMaintenanceStatus = async () => {
      if (!node.admin || !node.admin.runtime || typeof node.admin.runtime.getMaintenanceStatus !== "function") {
        return { schema: "shelly-admin.maintenance-view/1/status", timestamp: new Date().toISOString(), active: false, run: null, latestRun: null };
      }
      if (node.admin.runtime.ready) await node.admin.runtime.ready;
      return { ...node.admin.runtime.getMaintenanceStatus(), authentication: node.handleEditorAuthStatus() };
    };

    node.handleEditorAuthStatus = () => ({
      schema: "shelly-admin.device-auth-status/1", timestamp: new Date().toISOString(),
      active: Boolean(node.running && node.authRun && node.authRun.state === "running"),
      run: node.authRun, latestResult: node.authLastResult
    });

    node.handleEditorMaintenanceDevices = async () => {
      if (!node.admin || !node.admin.runtime || typeof node.admin.runtime.getMaintenanceDevices !== "function") {
        return {
          schema: "shelly-admin.maintenance-view/1/devices",
          timestamp: new Date().toISOString(),
          firmwarePolicy: config.firmwarePolicy || "stable",
          empty: true,
          summary: { total: 0, updateAvailable: 0, error: 0, offline: 0, updated: 0, skipped: 0 },
          devices: []
        };
      }
      if (node.admin.runtime.ready) await node.admin.runtime.ready;
      return node.admin.runtime.getMaintenanceDevices(config.firmwarePolicy || "stable");
    };

    node.handleEditorMaintenanceHistory = async (query = {}) => {
      if (!node.admin || !node.admin.runtime || typeof node.admin.runtime.getMaintenanceHistory !== "function") {
        return { schema: "shelly-admin.maintenance-view/1/history", timestamp: new Date().toISOString(), limit: 50, totalAvailable: 0, empty: true, entries: [] };
      }
      if (node.admin.runtime.ready) await node.admin.runtime.ready;
      return node.admin.runtime.getMaintenanceHistory(query.limit);
    };

    node.on("input", (msg, _send, done) => settleNodeCallback(node, () => execute(msg, false), done));
    const scheduleHours = Number(config.scheduleHours) || 0;
    if (scheduleHours > 0) {
      node.interval = setInterval(
        () => settleNodeCallback(node, () => execute({ action: "start", topic: "shelly-admin/scheduled-maintenance" }, true)),
        Math.max(0.25, scheduleHours) * 3600000
      );
    }
    node.on("close", (_removed, done) => {
      if (node.interval) clearInterval(node.interval);
      if (node.admin && node.admin.runtime && node.scheduledRebootListener && typeof node.admin.runtime.off === "function") node.admin.runtime.off("scheduled-reboot-event", node.scheduledRebootListener);
      if (node.running && node.admin && node.admin.runtime) node.admin.runtime.cancel("maintenance", "node-close");
      finish(done);
    });
  }

  RED.nodes.registerType("shelly-admin-maintenance", ShellyAdminMaintenanceNode, { credentials: { authPassword: { type: "password" } } });
};

function setProgressStatus(node, progress, text) {
  const action = actionLabel(text, progress.action);
  const firmwareTimeoutMs = progress.configuredTimeouts && progress.configuredTimeouts.firmwareCheckMs;
  if (progress.phase === "starting") {
    safeNodeCall(node, "status", {
      fill: "blue",
      shape: "dot",
      text: text("shelly-admin-maintenance.status.starting", { action, total: progress.total, firmwareTimeoutMs })
    });
    return;
  }
  const phase = text(`shelly-admin-maintenance.phase.${progress.phase}`, {}, progress.phase);
  const summary = progress.summary || {};
  safeNodeCall(node, "status", {
    fill: ["failed", "timedOut", "aborted", "cancelRequested"].includes(progress.phase) ? "yellow" : "blue",
    shape: progress.phase === "cancelRequested" ? "ring" : "dot",
    text: text("shelly-admin-maintenance.status.progress", {
      action,
      processed: progress.processed,
      total: progress.total,
       checked: summary.checked || progress.checked || 0,
       eligible: summary.eligible || progress.eligible || 0,
       skipped: summary.skipped || progress.skipped || 0,
       updated: summary.updated || progress.updated || 0,
       failed: summary.failed || progress.failed || 0,
      timeouts: summary.timeouts || 0,
      errors: summary.errors || 0,
      firmwareTimeoutMs,
      phase
    })
  });
}

function actionLabel(text, action) {
  return text(`shelly-admin-maintenance.action.${action}`, {}, action);
}

function conditionFromConfig(config) {
  return { type: config.conditionType || "always", value: config.conditionValue === "" ? undefined : Number(config.conditionValue) };
}

function output(original, topic, payload) {
  return { ...original, topic, payload, shellyAdmin: { schema: payload.schema, timestamp: payload.timestamp, runId: payload.runId || null, state: payload.state || null } };
}

function sendError(node, msg, error, text) {
  safeNodeCall(node, "status", { fill: "red", shape: "ring", text: text("shelly-admin-maintenance.status.error") });
  safeNodeCall(node, "send", [null, null, output(msg, "shelly-admin/maintenance/errors", { schema: "shelly-admin.errors/1", timestamp: new Date().toISOString(), errors: [error] })]);
}
