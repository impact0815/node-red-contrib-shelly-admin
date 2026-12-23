"use strict";

const { iso, sleep, throwIfAborted } = require("./util");

class BackupService {
  constructor(client, repository, options = {}) {
    this.client = client;
    this.repository = repository;
    this.rebootTimeoutMs = Math.max(10000, Number(options.rebootTimeoutMs) || 120000);
    this.chunkSize = Math.max(512, Number(options.chunkSize) || 8192);
    this.freshnessDays = Math.max(1, Number(options.freshnessDays) || 30);
  }

  async capability(device, options = {}) {
    if (Number(device.generation) < 2) return { supported: false, reason: "generation-1" };
    let methods = device.capabilities && device.capabilities.methods || [];
    if (!methods.length) {
      try { methods = await this.client.listMethods(device, options); } catch (error) {
        return { supported: false, reason: "method-discovery-failed", error: { code: error.code || "ERR_METHODS", message: error.message } };
      }
    }
    const available = new Set(methods);
    const supported = available.has("Sys.CreateBackup") && available.has("Sys.DownloadBackup");
    const firmware = currentFirmware(device);
    // The advertised RPC methods stay the only criterion for support. The
    // firmware version merely explains the most common cause: native backups
    // (Sys.CreateBackup) are only offered by Gen2+ firmware 2.x or newer.
    const major = firmwareMajor(firmware);
    const belowMinimum = !supported && major !== null && major < 2;
    return {
      supported,
      restoreSupported: available.has("Sys.UploadBackup") && available.has("Sys.RestoreBackup"),
      methods: [...available].filter((name) => name.includes("Backup")).sort(),
      firmware,
      minimumFirmware: "2.0.0",
      reason: supported ? null : belowMinimum ? "firmware-below-2.0.0" : "methods-not-advertised"
    };
  }

  async plan(device, options = {}) {
    const capability = await this.capability(device, options);
    const status = capability.supported ? await this.client.systemStatus(device, options).catch(() => null) : null;
    return {
      schema: "shelly-admin.backup-plan/1",
      timestamp: iso(),
      device: deviceReference(device),
      eligible: capability.supported && device.reachable !== false && (!status || !status.provisioning || ["complete", "locked"].includes(status.provisioning.state || status.provisioning)),
      capability,
      encrypted: options.encrypt !== false,
      requiresReboot: true,
      rolling: true,
      previousBackupCreated: status && status.backup && status.backup.created || null,
      warnings: [
        "Creating the native backup requires a caller-controlled reboot.",
        "The archive can contain Wi-Fi credentials, cloud tokens, Matter fabric keys, and other sensitive state.",
        "Restoring a backup can restore counters and network/authentication settings."
      ]
    };
  }

  async create(device, options = {}) {
    const plan = await this.plan(device, options);
    // A dry run is also the capability report. Unsupported devices therefore
    // return a complete negative plan instead of turning an expected fleet
    // capability result into an opaque error.
    if (options.dryRun !== false) return { ...plan, dryRun: true, status: plan.eligible ? "planned" : "unsupported" };
    if (!plan.eligible) throw Object.assign(new Error(`Device ${device.id} is not eligible for native backup`), { code: "ERR_BACKUP_UNSUPPORTED", details: plan });
    const before = await this.client.systemStatus(device, options);
    const previousCreated = before && before.backup && before.backup.created || null;
    if (typeof options.onProgress === "function") options.onProgress({ phase: "creating", device: deviceReference(device) });
    const created = await this.client.createBackup(device, { ...options, encrypt: options.encrypt !== false });
    if (created && created.restart_required === false) throw Object.assign(new Error("Device did not request the expected backup reboot"), { code: "ERR_BACKUP_RESTART_STATE" });
    throwIfAborted(options.signal);
    if (typeof options.onProgress === "function") options.onProgress({ phase: "rebooting", device: deviceReference(device) });
    await this.client.reboot(device, options).catch((error) => {
      if (!isRebootLike(error)) throw error;
    });
    const observed = await this.client.waitReachable(device, { ...options, timeoutMs: options.rebootTimeoutMs || this.rebootTimeoutMs, intervalMs: 3000 });
    const status = await this.waitForNewBackup(device, previousCreated, options);
    if (typeof options.onProgress === "function") options.onProgress({ phase: "downloading", device: deviceReference(device) });
    const archive = await this.client.downloadBackup(device, {
      ...options,
      chunkSize: options.chunkSize || this.chunkSize,
      onChunk: (progress) => options.onProgress && options.onProgress({ phase: "downloading", device: deviceReference(device), ...progress })
    });
    const sourceManifest = status && status.backup || null;
    const record = await this.repository.store(device, archive, {
      createdAt: normalizeCreated(sourceManifest && sourceManifest.created) || iso(),
      sourceManifest,
      content: sourceManifest && sourceManifest.contents || null,
      transport: observed.metadata && observed.metadata.transport || null
    }, created && created.key || null);
    return {
      schema: "shelly-admin.backup-result/1",
      timestamp: iso(),
      status: "completed",
      device: deviceReference(device),
      encrypted: record.encrypted,
      keyStoredSeparately: record.keyAvailable,
      backup: record,
      validation: { reachable: true, identityMatched: String(observed.id) === String(device.id), firmware: observed.firmware }
    };
  }

  async waitForNewBackup(device, previousCreated, options = {}) {
    const deadline = Date.now() + (options.rebootTimeoutMs || this.rebootTimeoutMs);
    let lastStatus = null;
    while (Date.now() < deadline) {
      throwIfAborted(options.signal);
      try {
        lastStatus = await this.client.systemStatus(device, options);
        const backup = lastStatus && lastStatus.backup;
        if (backup && backup.error) throw Object.assign(new Error(String(backup.error)), { code: "ERR_BACKUP_DEVICE" });
        if (backup && isNewer(backup.created, previousCreated)) return lastStatus;
      } catch (error) {
        if (error.code === "ERR_ABORTED" || error.code === "ERR_BACKUP_DEVICE") throw error;
      }
      await sleep(2000, options.signal);
    }
    throw Object.assign(new Error(`Device ${device.id} did not report a newly created backup`), { code: "ERR_BACKUP_NOT_READY", retryable: true });
  }

  async restorePlan(device, backupRef, options = {}) {
    const backup = this.repository.get(backupRef);
    if (!backup) throw Object.assign(new Error(`Unknown backup: ${backupRef}`), { code: "ERR_BACKUP_NOT_FOUND" });
    const capability = await this.capability(device, options);
    const sameModel = Boolean(backup.model && (device.model || device.modelCode) && backup.model === (device.model || device.modelCode));
    const sameApplication = !backup.application || !device.application || backup.application === device.application;
    const keyAvailable = !backup.encrypted || backup.keyAvailable;
    return {
      schema: "shelly-admin.restore-plan/1",
      timestamp: iso(),
      backup,
      source: { deviceId: backup.deviceId, name: backup.deviceName, model: backup.model, application: backup.application, firmware: backup.firmware, createdAt: backup.createdAt },
      target: deviceReference(device),
      capability,
      compatibility: { model: sameModel, application: sameApplication, firmware: "device-validates-on-upload", exactMatch: sameModel && sameApplication },
      encryption: { encrypted: backup.encrypted, keyAvailable },
      eligible: capability.restoreSupported && sameModel && sameApplication && keyAvailable,
      changes: {
        networkAndAuthenticationMayChange: true,
        energyCountersMayChange: true,
        rebootExpected: true,
        expectedLossOfContact: true,
        firmwareRollback: false
      },
      warnings: [
        "This is a preview only; no archive is uploaded and no target state is changed.",
        "A restore wipes the live filesystem before extracting the archive and can change network/authentication settings.",
        "Configuration restore is not firmware rollback."
      ]
    };
  }

  freshness(deviceId) { return this.repository.freshness(deviceId, this.freshnessDays); }
}

/** Current firmware version string of an inventory record, or null. */
function currentFirmware(device) {
  const firmware = device && device.firmware;
  const value = firmware && typeof firmware === "object" ? firmware.current || firmware.version : firmware;
  return value ? String(value) : null;
}

/**
 * Major version of a Shelly firmware string. Accepts plain versions ("1.4.4")
 * and Gen2+ build identifiers ("20241011-114455/1.4.4-g6d2a586"); returns
 * null when no version can be recognized.
 */
function firmwareMajor(value) {
  const match = /(?:^|\/|v)(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(value || ""));
  return match ? Number(match[1]) : null;
}

function deviceReference(device) {
  return { id: device.id, name: device.name || null, ip: device.ip, model: device.model || device.modelCode || null, application: device.application || null, generation: device.generation, firmware: device.firmware && device.firmware.current || null };
}

function isNewer(value, previous) {
  if (previous === null || previous === undefined) return value !== null && value !== undefined;
  const currentNumber = Number(value);
  const previousNumber = Number(previous);
  if (Number.isFinite(currentNumber) && Number.isFinite(previousNumber)) return currentNumber > previousNumber;
  return String(value || "") !== String(previous || "");
}

function normalizeCreated(value) {
  if (Number.isFinite(Number(value))) return iso(Number(value) > 1e12 ? Number(value) : Number(value) * 1000);
  return Number.isFinite(Date.parse(value || "")) ? iso(Date.parse(value)) : null;
}

function isRebootLike(error) {
  return Boolean(error && (["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "ERR_DEVICE_NOT_REACHABLE", "RPC_-109", "RPC_-32900"].includes(error.code) || error.retryable));
}

module.exports = { BackupService, deviceReference, isNewer, normalizeCreated };
