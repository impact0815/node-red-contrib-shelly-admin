"use strict";

/**
 * Persists encrypted backup metadata and payload references. File paths are bounded to the configured repository and secret key material is never projected to editor views.
 */

const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const { iso } = require("./util");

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

function validRecord(record) {
  return Boolean(record && record.id && record.deviceId && record.archive && record.sha256);
}

async function atomicWrite(target, data, mode) {
  const temporary = `${target}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  await fs.writeFile(temporary, data, { mode });
  await fs.rename(temporary, target);
}

module.exports = { BackupRepository, atomicWrite };
