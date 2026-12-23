"use strict";

/**
 * Persists encrypted backup metadata and payload references. File paths are bounded to the configured repository and secret key material is never projected to editor views.
 */

const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const { iso } = require("./util");
const backupTransfer = require("./backup-transfer");
const recoveryKey = require("./backup-recovery-key");

class BackupRepository {
  constructor(options = {}) {
    if (!options.directory) throw new TypeError("BackupRepository requires a directory");
    this.directory = path.resolve(options.directory);
    this.archiveDirectory = path.join(this.directory, "archives");
    this.keyDirectory = path.join(this.directory, "keys");
    this.indexPath = path.join(this.directory, "index.json");
    this.retentionCount = Math.max(1, Math.min(1000, Number(options.retentionCount) || 10));
    this.retentionDays = Math.max(1, Math.min(3650, Number(options.retentionDays) || 90));
    this.records = [];
  }

  async initialize() {
    await fs.mkdir(this.archiveDirectory, { recursive: true, mode: 0o700 });
    await fs.mkdir(this.keyDirectory, { recursive: true, mode: 0o700 });
    try {
      const parsed = JSON.parse(await fs.readFile(this.indexPath, "utf8"));
      this.records = Array.isArray(parsed.records) ? parsed.records.filter(validRecord) : [];
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      this.records = [];
    }
    await this.prune();
    return this.summary();
  }

  async store(device, archive, metadata = {}, key = null) {
    const bytes = Buffer.isBuffer(archive) ? archive : Buffer.from(archive);
    const createdAt = metadata.createdAt || iso();
    const id = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}`;
    const archiveName = `${id}.zip`;
    const archivePath = path.join(this.archiveDirectory, archiveName);
    const checksum = crypto.createHash("sha256").update(bytes).digest("hex");
    await atomicWrite(archivePath, bytes, 0o600);
    let keyRef = null;
    if (key) {
      keyRef = `${id}.key`;
      await atomicWrite(path.join(this.keyDirectory, keyRef), Buffer.from(String(key), "utf8"), 0o600);
    }
    const record = {
      schema: "shelly-admin.backup-manifest/1",
      id,
      deviceId: String(device.id),
      deviceName: device.name || null,
      model: device.model || device.modelCode || null,
      application: device.application || null,
      firmware: device.firmware && device.firmware.current || null,
      createdAt,
      capturedAt: iso(),
      size: bytes.length,
      sha256: checksum,
      encrypted: Boolean(key),
      archive: archiveName,
      keyRef,
      content: metadata.content || null,
      sourceManifest: metadata.sourceManifest || null,
      transport: metadata.transport || null
    };
    this.records.push(record);
    await this.prune();
    await this.writeIndex();
    return { ...record, keyAvailable: Boolean(keyRef) };
  }

  list(deviceId) {
    return this.records.filter((record) => !deviceId || String(record.deviceId) === String(deviceId))
      .sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt))
      .map(publicRecord);
  }

  get(reference) {
    const record = this.records.find((item) => item.id === reference || item.archive === reference);
    return record ? publicRecord(record) : null;
  }

  latestForDevice(deviceId) {
    return this.list(deviceId)[0] || null;
  }

  async readArchive(reference) {
    const record = this.records.find((item) => item.id === reference || item.archive === reference);
    if (!record) throw Object.assign(new Error(`Unknown backup: ${reference}`), { code: "ERR_BACKUP_NOT_FOUND" });
    const data = await fs.readFile(path.join(this.archiveDirectory, record.archive));
    const checksum = crypto.createHash("sha256").update(data).digest("hex");
    if (checksum !== record.sha256) throw Object.assign(new Error("Backup checksum mismatch"), { code: "ERR_BACKUP_CHECKSUM" });
    return data;
  }

  /** Export the archive without the locally stored key. An encrypted backup
   * remains encrypted and is not independently restorable without its key.
   */
  async exportOffline(reference) {
    const record = this.get(reference);
    if (!record) throw Object.assign(new Error("Unknown backup"), { code: "ERR_BACKUP_NOT_FOUND" });
    const archive = await this.readArchive(reference);
    return { filename: backupTransfer.filename(record), data: backupTransfer.encode(record, archive), requiresKey: record.encrypted === true };
  }

  /** Explicit password-protected recovery-key export. The password is supplied
   * per request, never persisted; the plaintext key is never returned.
   * A separately archived offline backup is needed alongside this envelope.
   */
  async exportRecoveryKey(reference, password) {
    const record = this.get(reference);
    if (!record) throw Object.assign(new Error("Unknown backup"), { code: "ERR_BACKUP_NOT_FOUND" });
    if (!record.encrypted || !record.keyAvailable) throw Object.assign(new Error("Recovery key unavailable"), { code: "ERR_RECOVERY_KEY_UNAVAILABLE" });
    // Re-verify the archive to bind the key to its exact SHA-256 digest.
    await this.readArchive(reference);
    const secret = await this.readKey(reference);
    if (!secret) throw Object.assign(new Error("Recovery key unavailable"), { code: "ERR_RECOVERY_KEY_UNAVAILABLE" });
    return recoveryKey.wrap(secret, password, { deviceId: record.deviceId, sha256: record.sha256 });
  }

  /** Validate password and archive binding without registering or restoring. */
  verifyRecoveryKey(envelope, password, offlineBackup) {
    const inspected = backupTransfer.decode(offlineBackup);
    if (!inspected.requiresKey) throw Object.assign(new Error("Backup is not encrypted"), { code: "ERR_RECOVERY_NOT_REQUIRED" });
    const secret = recoveryKey.unwrap(envelope, password, { deviceId: inspected.metadata.deviceId, sha256: inspected.sha256 });
    return { verified: Boolean(secret), deviceId: inspected.metadata.deviceId, sha256: inspected.sha256, requiresRestoreConfirmation: true };
  }

  /** Validate an offline backup but never restore or register it implicitly.
   * A separate, reviewed import operation is required before registration.
   */
  inspectOffline(input) {
    const inspected = backupTransfer.decode(input);
    return { metadata: inspected.metadata, sha256: inspected.sha256, size: inspected.archive.length, requiresKey: inspected.requiresKey, restorable: !inspected.requiresKey };
  }

  /** Explicitly register a validated offline backup. The imported archive
   * always receives a new local ID; no existing record is overwritten.
   * For encrypted backups the authenticated recovery envelope is mandatory.
   */
  async importOffline(input, options = {}) {
    const inspected = backupTransfer.decode(input);
    const { metadata, archive, sha256, requiresKey } = inspected;
    if (requiresKey && (!options.recoveryEnvelope || !options.passphrase)) {
      throw Object.assign(new Error("Recovery key required"), { code: "ERR_RECOVERY_KEY_REQUIRED" });
    }
    const key = requiresKey ? recoveryKey.unwrap(options.recoveryEnvelope, options.passphrase, { deviceId: metadata.deviceId, sha256 }) : null;
    // Reject duplicate archive content for the same device.
    if (this.records.some(record => record.deviceId === metadata.deviceId && record.sha256 === sha256)) {
      throw Object.assign(new Error("Backup already present"), { code: "ERR_BACKUP_DUPLICATE" });
    }
    const device = { id: metadata.deviceId, name: metadata.deviceName, model: metadata.model, application: metadata.application, firmware: { current: metadata.firmware } };
    const result = await this.store(device, archive, { createdAt: metadata.createdAt || undefined, content: { importedOffline: true } }, key);
    return { ...result, importedOffline: true, requiresRestoreConfirmation: true };
  }

  async readKey(reference) {
    const record = this.records.find((item) => item.id === reference || item.archive === reference);
    if (!record || !record.keyRef) return null;
    return fs.readFile(path.join(this.keyDirectory, record.keyRef), "utf8");
  }

  freshness(deviceId, maxAgeDays = 30, now = Date.now()) {
    const latest = this.latestForDevice(deviceId);
    if (!latest) return { state: "missing", fresh: false, ageDays: null, latest: null };
    const ageDays = Math.max(0, (now - Date.parse(latest.capturedAt)) / 86400000);
    return { state: ageDays <= maxAgeDays ? "fresh" : "stale", fresh: ageDays <= maxAgeDays, ageDays: Math.round(ageDays * 10) / 10, latest };
  }

  async deleteBackups(ids, options = {}) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 1000 || ids.some(id => typeof id !== "string" || id.length > 200)) throw Object.assign(new Error("Invalid selection"), { code: "ERR_BACKUP_SELECTION" });
    if (new Set(ids).size !== ids.length) throw Object.assign(new Error("Duplicate selection"), { code: "ERR_BACKUP_SELECTION" });
    const selected = ids.map(id => this.records.find(record => record.id === id));
    if (selected.some(record => !record)) throw Object.assign(new Error("Backup missing"), { code: "ERR_BACKUP_NOT_FOUND" });
    const remaining = this.records.filter(record => !ids.includes(record.id));
    if (options.keepOnePerDevice !== false && selected.some(record => !remaining.some(other => other.deviceId === record.deviceId))) throw Object.assign(new Error("Last backup protected"), { code: "ERR_BACKUP_LAST_PROTECTED" });
    // Remove metadata first: a partial file removal cannot leave an indexed
    // archive that is advertised as restorable. Orphans are harmless.
    const previous = this.records;
    this.records = remaining;
    try { await this.writeIndex(); } catch (error) { this.records = previous; throw error; }
    const errors = [];
    for (const record of selected) {
      for (const [directory, name] of [[this.archiveDirectory, record.archive], [this.keyDirectory, record.keyRef]]) {
        if (!name) continue;
        if (!/^[a-zA-Z0-9._-]+$/.test(name) || name.includes("..")) { errors.push(record.id); continue; }
        try { await fs.rm(path.join(directory, name), { force: true }); } catch { errors.push(record.id); }
      }
    }
    return { deleted: selected.length, remaining: remaining.length, cleanupIncomplete: errors.length > 0 };
  }

  /**
   * Optional cleanup after a verified fleet backup (1.1.0): keep only the
   * newest `keep` locally created backups of one device.
   *
   * Safety rules:
   * - imported offline backups are never removed;
   * - `protectIds` (the backup that was just created and verified) are never
   *   removed and always count towards `keep`;
   * - the last backup of a device is never removed (deleteBackups guard).
   */
  async pruneDevice(deviceId, keep, options = {}) {
    const limit = Number(keep);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw Object.assign(new Error("Invalid retention"), { code: "ERR_BACKUP_KEEP" });
    const protect = new Set((options.protectIds || []).map(String));
    const own = this.records
      .filter((record) => String(record.deviceId) === String(deviceId) && !isImportedOffline(record))
      .sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt));
    const kept = own.filter((record) => protect.has(record.id));
    for (const record of own) {
      if (kept.length >= limit) break;
      if (!kept.includes(record)) kept.push(record);
    }
    const remove = own.filter((record) => !kept.includes(record)).map((record) => record.id);
    if (!remove.length) return { deleted: 0, kept: kept.length, cleanupIncomplete: false };
    const result = await this.deleteBackups(remove, { keepOnePerDevice: true });
    return { deleted: result.deleted, kept: kept.length, cleanupIncomplete: result.cleanupIncomplete };
  }

  async prune(now = Date.now()) {
    const keep = [];
    const remove = [];
    const grouped = new Map();
    for (const record of this.records.sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt))) {
      const group = grouped.get(record.deviceId) || [];
      const expired = now - Date.parse(record.capturedAt) > this.retentionDays * 86400000;
      if (expired || group.length >= this.retentionCount) remove.push(record);
      else { group.push(record); grouped.set(record.deviceId, group); keep.push(record); }
    }
    this.records = keep;
    for (const record of remove) {
      await fs.rm(path.join(this.archiveDirectory, record.archive), { force: true });
      if (record.keyRef) await fs.rm(path.join(this.keyDirectory, record.keyRef), { force: true });
    }
    if (remove.length) await this.writeIndex();
    return remove.length;
  }

  async writeIndex() {
    await atomicWrite(this.indexPath, Buffer.from(`${JSON.stringify({ schema: "shelly-admin.backup-index/1", updatedAt: iso(), records: this.records }, null, 2)}\n`), 0o600);
  }

  summary() {
    return { schema: "shelly-admin.backup-repository/1", directory: this.directory, count: this.records.length, retentionCount: this.retentionCount, retentionDays: this.retentionDays };
  }
}

function publicRecord(record) {
  return { ...record, keyAvailable: Boolean(record.keyRef), keyRef: record.keyRef ? "stored-separately" : null };
}

function isImportedOffline(record) {
  return Boolean(record && record.content && record.content.importedOffline === true);
}

function validRecord(record) {
  return Boolean(record && record.id && record.deviceId && record.archive && record.sha256);
}

async function atomicWrite(target, data, mode) {
  const temporary = `${target}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  await fs.writeFile(temporary, data, { mode });
  await fs.rename(temporary, target);
}

module.exports = { BackupRepository, atomicWrite };
