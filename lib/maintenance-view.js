"use strict";

/**
 * Projects maintenance state for editor/dashboard consumers and intentionally excludes credentials, keys, and backup payloads.
 */

const { assessFirmware, normalizeFirmwarePolicy } = require("./firmware");
const { iso } = require("./util");
const { scheduledRebootInfo } = require("./scheduled-reboot");
const { deviceUptimeStatus } = require("./uptime");

const MAINTENANCE_HISTORY_SCHEMA = "shelly-admin.maintenance-record/1";
const MAINTENANCE_VIEW_SCHEMA = "shelly-admin.maintenance-view/1";

function appendMaintenanceHistory(existing, result, limit = 100) {
  const maximum = boundedLimit(limit, 100);
  const previous = Array.isArray(existing) ? existing.filter(validRecord) : [];
  const record = maintenanceRecord(result);
  return record ? [...previous, record].slice(-maximum) : previous.slice(-maximum);
}

function maintenanceRecord(result) {
  if (!result || !result.runId) return null;
  const lifecycle = result.lifecycle || {};
  return {
    schema: MAINTENANCE_HISTORY_SCHEMA,
    timestamp: result.timestamp || iso(),
    runId: String(result.runId),
    action: result.action || null,
    deviceClass: result.deviceClass || null,
    trigger: result.trigger || null,
    scheduled: result.scheduled === true,
    scheduledReboot: result.scheduledReboot || null,
    dryRun: typeof result.dryRun === "boolean" ? result.dryRun : null,
    firmwarePolicy: normalizeFirmwarePolicy(result.firmwarePolicy),
    state: result.state || lifecycle.state || null,
    startedAt: lifecycle.startedAt || null,
    completedAt: lifecycle.completedAt || result.timestamp || null,
    durationMs: finiteOrNull(result.durationMs),
    summary: safeSummary(result.summary),
    summaryText: result.summaryText || null,
    summaryTextDe: result.summaryTextDe || null,
    termination: safeTermination(result.completion && result.completion.termination),
    devices: (Array.isArray(result.results) ? result.results : []).map(maintenanceDeviceRecord).filter(Boolean)
  };
}

function maintenanceDeviceRecord(item) {
  if (!item || !item.device || !item.device.id) return null;
  const response = item.response || {};
  const assessment = response.firmware || null;
  const available = assessment && assessment.available || {};
  const check = response.check || response;
  const validation = response.validation || null;
  return {
    device: safeDevice(item.device),
    action: item.action || null,
    status: item.status || null,
    outcome: item.outcome || null,
    reason: item.reason || response.reason || null,
    checkStatus: item.checkStatus || null,
    eligibilityStatus: item.eligibilityStatus || null,
    updateStatus: item.updateStatus || null,
    startedAt: item.startedAt || null,
    completedAt: item.completedAt || null,
    checkedAt: check && check.checkedAt || response.checkedAt || item.completedAt || null,
    firmware: assessment ? {
      policy: normalizeFirmwarePolicy(assessment.policy),
      current: available.current || check && check.current || null,
      stableAvailable: available.stable || null,
      betaAvailable: available.beta || null,
      eligible: typeof assessment.eligible === "boolean" ? assessment.eligible : null,
      selectedChannel: assessment.selectedChannel || null,
      selectedVersion: assessment.selectedVersion || null,
      betaIgnored: typeof assessment.betaIgnored === "boolean" ? assessment.betaIgnored : null
    } : null,
    error: safeError(item.error),
    tls: safeTls(response),
    scheduledReboot: item.scheduledReboot || null,
    recovery: validation ? {
      reachable: typeof validation.reachable === "boolean" ? validation.reachable : null,
      checkedAt: validation.checkedAt || null,
      firmware: validation.firmware && validation.firmware.current || null
    } : null
  };
}

function buildMaintenanceStatus(activeRun, history) {
  const latest = latestRecord(history);
  return clone({
    schema: `${MAINTENANCE_VIEW_SCHEMA}/status`,
    timestamp: iso(),
    active: Boolean(activeRun),
    run: activeRun ? safeActiveRun(activeRun) : null,
    latestRun: latest
  });
}

function buildMaintenanceHistory(history, limit = 50) {
  const maximum = boundedLimit(limit, 50);
  const available = Array.isArray(history) ? history.filter(validRecord) : [];
  const entries = available.slice(-maximum).reverse();
  return clone({
    schema: `${MAINTENANCE_VIEW_SCHEMA}/history`,
    timestamp: iso(),
    limit: maximum,
    totalAvailable: available.length,
    empty: entries.length === 0,
    entries
  });
}

function buildMaintenanceDevices(devices, history, firmwarePolicy, activeRun, scheduledRebootState, scheduledRebootConfig, settingsResolver, requestedPolicy, deviceHistory) {
  const records = Array.isArray(history) ? history.filter(validRecord) : [];
  const policy = normalizeFirmwarePolicy(firmwarePolicy);
  const rows = (Array.isArray(devices) ? devices : []).map((device) => {
    const resolved = typeof settingsResolver === "function" ? settingsResolver(device) : null;
    return maintenanceDeviceOverview(device, records, policy, activeRun, scheduledRebootState, scheduledRebootConfig, resolved, requestedPolicy, deviceHistory);
  });
  return clone({
    schema: `${MAINTENANCE_VIEW_SCHEMA}/devices`,
    timestamp: iso(),
    firmwarePolicy: policy,
    empty: rows.length === 0,
    summary: {
      total: rows.length,
      updateAvailable: rows.filter((row) => row.filters.updateAvailable).length,
      error: rows.filter((row) => row.filters.error).length,
      offline: rows.filter((row) => row.filters.offline).length,
      updated: rows.filter((row) => row.filters.updated).length,
      skipped: rows.filter((row) => row.filters.skipped).length,
      rebootDue: rows.filter((row) => row.filters.rebootDue).length,
      tlsVerified: rows.filter((row) => row.filters.tlsVerified).length,
      tlsMissing: rows.filter((row) => row.filters.tlsMissing).length,
      tlsUnknown: rows.filter((row) => row.filters.tlsUnknown).length
    },
    devices: rows
  });
}

function maintenanceDeviceOverview(device, history, policy, activeRun, scheduledRebootState, scheduledRebootConfig, resolved, requestedPolicy, deviceHistory) {
  const effective = resolved && resolved.effective || device.effectiveSettings || {};
  const origins = resolved && resolved.origins || device.effectiveSettingOrigins || {};
  const effectivePolicy = origins.firmwarePolicy === "global" && requestedPolicy
    ? normalizeFirmwarePolicy(requestedPolicy)
    : normalizeFirmwarePolicy(effective.firmwarePolicy || policy);
  const related = [];
  for (const run of history) {
    for (const item of run.devices || []) {
      if (item.device && String(item.device.id) === String(device.id)) related.push({ run, item });
    }
  }
  related.sort((a, b) => timeValue(a.item.completedAt || a.item.checkedAt || a.run.completedAt || a.run.timestamp) - timeValue(b.item.completedAt || b.item.checkedAt || b.run.completedAt || b.run.timestamp));
  const latest = related.at(-1) || null;
  const checks = related.filter(({ item }) => item.checkStatus === "checked" || item.firmware || item.action === "check");
  const updates = related.filter(({ run, item }) => run.action === "update" && ["updated", "failed"].includes(item.updateStatus || item.status));
  const successfulUpdates = updates.filter(({ item }) => item.updateStatus === "updated" || item.status === "updated");
  const failedUpdates = updates.filter(({ item }) => item.updateStatus === "failed" || item.status === "failed");
  const skipped = related.filter(({ item }) => item.status === "skipped");
  const latestCheck = checks.at(-1) || null;
  const latestUpdate = updates.at(-1) || null;
  const successfulUpdate = successfulUpdates.at(-1) || null;
  const failedUpdate = failedUpdates.at(-1) || null;
  const latestFirmware = [...related].reverse().find(({ item }) => item.firmware) || null;
  const latestTls = [...related].reverse().find(({ item }) => item.tls) || null;
  const availability = latestFirmware && latestFirmware.item.firmware
    ? {
        stable: latestFirmware.item.firmware.stableAvailable,
        beta: latestFirmware.item.firmware.betaAvailable,
        current: latestFirmware.item.firmware.current
      }
    : device.firmware && device.firmware.available;
  const assessment = assessFirmware(availability, effectivePolicy);
  const currentFirmware = device.firmware && device.firmware.current || assessment.available.current || null;
  const currentActive = activeRun && activeRun.currentDevice && String(activeRun.currentDevice.id) === String(device.id);
  const latestError = latest && latest.item.error || failedUpdate && failedUpdate.item.error || safeError(device.lastError);
  const recovery = successfulUpdate && successfulUpdate.item.recovery || null;
  const lastRun = latest ? runReference(latest.run, latest.item) : null;
  const rebootConfig = Object.keys(effective).length ? {
    ...(scheduledRebootConfig || {}),
    enabled: effective.autoRebootEnabled === true,
    intervalDays: effective.autoRebootIntervalDays,
    mode: effective.autoRebootMode,
    time: effective.autoRebootTime,
    settingOrigins: {
      enabled: origins.autoRebootEnabled || "global",
      intervalDays: origins.autoRebootIntervalDays || "global",
      mode: origins.autoRebootMode || "global",
      time: origins.autoRebootTime || "global"
    }
  } : scheduledRebootConfig || { enabled: false, intervalDays: 7 };
  const scheduledReboot = scheduledRebootInfo(device, scheduledRebootState, rebootConfig);
  const uptime = deviceUptimeStatus(device, deviceHistory);
  return {
    id: device.id || null,
    name: device.name || null,
    displayName: resolved && resolved.displayName || device.displayName || null,
    room: resolved && resolved.room || device.room || null,
    floor: resolved && resolved.floor || device.floor || null,
    hostname: device.hostname || null,
    model: device.model || device.modelCode || null,
    type: device.type || null,
    ip: device.ip || null,
    generation: finiteOrNull(device.generation),
    firmware: typeof device.firmware === "string" ? device.firmware : device.firmware && device.firmware.current || device.fw || null,
    reachable: typeof device.directReachable === "boolean" ? device.directReachable : typeof device.reachable === "boolean" ? device.reachable : null,
    confirmedOffline: device.reachable === false,
    lastScan: device.lastScan || null,
    deviceClass: resolved && resolved.deviceClass || device.deviceClass || "standard",
    categoryName: resolved && resolved.categoryName || device.deviceCategoryName || device.deviceClass || "standard",
    overrides: resolved && resolved.overrides || device.deviceOverrides || {},
    effectiveSettings: effective,
    effectiveSettingOrigins: origins,
    note: effective.deviceNote || null,
    uptimeSec: uptime.currentUptimeSec,
    ...uptime,
    scheduledReboot,
    currentFirmware,
    stableFirmware: assessment.available.stable || null,
    betaFirmware: assessment.available.beta || null,
    firmwarePolicy: effectivePolicy,
    updateEligible: assessment.eligible,
    selectedChannel: assessment.selectedChannel,
    selectedVersion: assessment.selectedVersion,
    lastFirmwareCheck: latestCheck ? eventReference(latestCheck, "check") : null,
    lastFirmwareUpdate: latestUpdate ? eventReference(latestUpdate, "update") : null,
    lastSuccessfulUpdate: successfulUpdate ? eventReference(successfulUpdate, "updated") : null,
    lastFailedUpdate: failedUpdate ? eventReference(failedUpdate, "failed") : null,
    error: latestError,
    recoveryAfterUpdate: recovery,
    tls: latestTls && latestTls.item.tls || null,
    maintenance: currentActive ? {
      active: true,
      runId: activeRun.runId || null,
      action: activeRun.action || null,
      state: activeRun.state || null,
      phase: activeRun.phase || null,
      startedAt: activeRun.startedAt || null
    } : lastRun,
    filters: {
      updateAvailable: assessment.eligible,
      error: Boolean(latestError || failedUpdate),
      offline: device.directReachable === false || device.reachable === false,
      updated: Boolean(successfulUpdate),
      skipped: skipped.length > 0 && (!latest || latest.item.status === "skipped"),
      rebootDue: scheduledReboot.due === true,
      tlsVerified: latestTls && latestTls.item.tls && latestTls.item.tls.verified === true,
      tlsMissing: latestTls && latestTls.item.tls && latestTls.item.tls.status === "missing",
      tlsUnknown: !latestTls || !latestTls.item.tls || !latestTls.item.tls.status || latestTls.item.tls.status === "unknown"
    }
  };
}

function eventReference(entry, fallbackStatus) {
  const { run, item } = entry;
  const status = fallbackStatus === "check"
    ? item.checkStatus || item.status || fallbackStatus
    : item.updateStatus || item.status || item.checkStatus || fallbackStatus || null;
  return {
    runId: run.runId || null,
    status,
    result: item.reason || item.error && item.error.code || item.status || fallbackStatus || null,
    at: item.completedAt || item.checkedAt || run.completedAt || run.timestamp || null,
    error: item.error || null,
    recovery: item.recovery || null
  };
}

function runReference(run, item) {
  return {
    active: false,
    runId: run.runId || null,
    action: run.action || null,
    state: run.state || null,
    phase: null,
    startedAt: run.startedAt || null,
    completedAt: run.completedAt || run.timestamp || null,
    deviceStatus: item.status || null
  };
}

function safeActiveRun(run) {
  return {
    runId: run.runId || null,
    operation: "maintenance",
    action: run.action || null,
    state: run.state || null,
    phase: run.phase || null,
    dryRun: typeof run.dryRun === "boolean" ? run.dryRun : null,
    deploymentMode: run.deploymentMode || null,
    firmwarePolicy: run.firmwarePolicy || null,
    startedAt: run.startedAt || null,
    cancelRequestedAt: run.cancelRequestedAt || null,
    processed: finiteOrNull(run.processed),
    total: finiteOrNull(run.total),
    checked: finiteOrNull(run.checked),
    eligible: finiteOrNull(run.eligible),
    skipped: finiteOrNull(run.skipped),
    updated: finiteOrNull(run.updated),
    failed: finiteOrNull(run.failed),
    timeouts: finiteOrNull(run.timeouts),
    currentDevice: safeDevice(run.currentDevice),
    configuredTimeouts: safeTimeouts(run.configuredTimeouts)
  };
}

function safeDevice(device) {
  if (!device || typeof device !== "object") return null;
  return {
    id: device.id || null,
    name: device.name || null,
    displayName: device.displayName || null,
    room: device.room || null,
    floor: device.floor || null,
    hostname: device.hostname || null,
    model: device.model || device.modelCode || null,
    ip: device.ip || null,
    generation: finiteOrNull(device.generation),
    deviceClass: device.deviceClass || "standard",
    categoryName: device.deviceCategoryName || device.deviceClass || "standard",
    note: device.note || null
  };
}

function safeError(error) {
  if (!error || typeof error !== "object") return null;
  return {
    code: error.code || null,
    message: error.message || null,
    retryable: typeof error.retryable === "boolean" ? error.retryable : null,
    timeoutMs: finiteOrNull(error.timeoutMs),
    operation: error.operation || null
  };
}

function safeTls(response) {
  if (!response || typeof response !== "object") return null;
  const plan = /tls-plan/.test(String(response.schema || "")) ? response : response.plan || response.recheck;
  const observed = response.tlsStatus || plan && plan.observed || response.verification || null;
  const certificate = response.certificate || null;
  if (!observed && !certificate && !plan) return null;
  return {
    kind: /tls-deployment-result/.test(String(response.schema || "")) ? "deployment" : /tls-preparation-result/.test(String(response.schema || "")) ? "preparation" : "plan",
    checkedAt: observed && observed.checkedAt || plan && plan.timestamp || response.completedAt || response.timestamp || null,
    status: observed && observed.status || null,
    verified: observed && observed.verified === true,
    caTrusted: observed && observed.caTrusted === true,
    hostnameMatched: observed && observed.hostnameMatched === true,
    dnsSanMatched: observed && observed.dnsSanMatched === true,
    ipSanMatched: observed && observed.ipSanMatched === true,
    fingerprintMatched: observed && observed.fingerprintMatched === true,
    identityMatched: observed && observed.identityMatched === true,
    fingerprintSha256: observed && observed.fingerprintSha256 || certificate && certificate.fingerprintSha256 || null,
    notAfter: observed && observed.notAfter || certificate && certificate.notAfter || null,
    remainingDays: finiteOrNull(observed && observed.remainingDays),
    subjectAltName: observed && observed.subjectAltName || null,
    dnsSans: certificate && Array.isArray(certificate.dnsSans) ? certificate.dnsSans.slice(0, 20).map(String) : plan && plan.desired && Array.isArray(plan.desired.dnsSans) ? plan.desired.dnsSans.slice(0, 20).map(String) : [],
    ipSans: certificate && Array.isArray(certificate.ipSans) ? certificate.ipSans.slice(0, 20).map(String) : plan && plan.desired && Array.isArray(plan.desired.ipSans) ? plan.desired.ipSans.slice(0, 20).map(String) : [],
    eligible: plan && typeof plan.eligible === "boolean" ? plan.eligible : null,
    preparationEligible: plan && typeof plan.preparationEligible === "boolean" ? plan.preparationEligible : null,
    reasons: plan && Array.isArray(plan.reasons) ? plan.reasons.slice(0, 10).map(String) : [],
    preparationReasons: plan && Array.isArray(plan.preparationReasons) ? plan.preparationReasons.slice(0, 10).map(String) : [],
    capability: plan && plan.capability ? {
      supported: plan.capability.supported === true,
      certificatePreparationSupported: plan.capability.certificatePreparationSupported === true,
      reason: plan.capability.reason || null,
      message: plan.capability.message || null,
      generation: finiteOrNull(plan.capability.generation),
      firmware: plan.capability.firmware || null,
      minimumFirmware: plan.capability.minimumFirmware || null,
      firmwareBelowMinimum: plan.capability.firmwareBelowMinimum === true,
      requiredMethods: Array.isArray(plan.capability.requiredMethods) ? plan.capability.requiredMethods.slice(0, 10).map(String) : [],
      missingMethods: Array.isArray(plan.capability.missingMethods) ? plan.capability.missingMethods.slice(0, 10).map(String) : [],
      nextAction: plan.capability.nextAction || null
    } : null,
    dnsGate: (response.dnsGate || plan && plan.dnsGate) ? {
      matched: (response.dnsGate || plan.dnsGate).matched === true,
      reason: (response.dnsGate || plan.dnsGate).reason || null,
      hostname: (response.dnsGate || plan.dnsGate).hostname || null,
      inventoryIp: (response.dnsGate || plan.dnsGate).inventoryIp || null,
      resolvedAddresses: Array.isArray((response.dnsGate || plan.dnsGate).resolvedAddresses) ? (response.dnsGate || plan.dnsGate).resolvedAddresses.slice(0, 20).map(String) : []
    } : null,
    manualUpload: response.manualUpload ? {
      required: response.manualUpload.required === true,
      storage: response.manualUpload.storage || null,
      pkiName: response.manualUpload.pkiName || null,
      certificateFile: response.manualUpload.certificateFile || null,
      privateKeyFile: response.manualUpload.privateKeyFile || null,
      caCertificateFile: response.manualUpload.caCertificateFile || null,
      exportCommand: response.manualUpload.exportCommand || null,
      privateKeyIncludedInMessage: response.manualUpload.privateKeyIncludedInMessage === true,
      nextAction: response.manualUpload.nextAction || null
    } : null
  };
}

function safeSummary(summary) {
  if (!summary || typeof summary !== "object") return null;
  const keys = ["selected", "processed", "completed", "checked", "eligible", "skipped", "unsupported", "alreadySecure", "rechecked", "verified", "updated", "prepared", "manualUploadRequired", "failed", "errors", "timeouts", "dryRun", "plannedUpdates", "unprocessed", "unprocessedUpdates", "dnsGateFailed", "stableUpdatesAvailable", "betaUpdatesAvailable", "outcome"];
  return Object.fromEntries(keys.filter((key) => summary[key] !== undefined).map((key) => [key, typeof summary[key] === "number" ? finiteOrNull(summary[key]) : summary[key]]));
}

function safeTermination(value) {
  if (!value || typeof value !== "object") return null;
  return {
    code: value.code || null,
    reason: value.reason || null,
    phase: value.phase || null,
    device: safeDevice(value.device)
  };
}

function safeTimeouts(value) {
  if (!value || typeof value !== "object") return null;
  return {
    firmwareCheckMs: finiteOrNull(value.firmwareCheckMs),
    deviceMs: finiteOrNull(value.deviceMs),
    runMs: finiteOrNull(value.runMs)
  };
}

function latestRecord(history) {
  const available = Array.isArray(history) ? history.filter(validRecord) : [];
  return available.length ? available[available.length - 1] : null;
}

function validRecord(record) {
  return Boolean(record && record.schema === MAINTENANCE_HISTORY_SCHEMA && record.runId);
}

function finiteOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function boundedLimit(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(1, Math.min(200, Math.floor(number))) : fallback;
}

function timeValue(value) {
  const parsed = Date.parse(value || "");
  return Number.isFinite(parsed) ? parsed : 0;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

module.exports = {
  MAINTENANCE_HISTORY_SCHEMA,
  MAINTENANCE_VIEW_SCHEMA,
  appendMaintenanceHistory,
  buildMaintenanceDevices,
  buildMaintenanceHistory,
  buildMaintenanceStatus,
  maintenanceDeviceRecord,
  maintenanceRecord
};
