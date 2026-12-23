"use strict";

/** Offline backup transport, deliberately separate from device restore.
 * Never exports repository key files. Import only validates an envelope; a
 * caller must explicitly decide whether/how to register the backup locally.
 */
const crypto = require("node:crypto");
const MAX_BYTES = 16 * 1024 * 1024;
const FORMAT = "shelly-admin.offline-backup/1";
const fail = (code) => { const error = new Error(code); error.code = code; throw error; };
const digest = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
function filename(record) {
  const safe = String(record.deviceName || record.deviceId || "Shelly")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64) || "Shelly";
  const date = new Date(record.capturedAt || record.createdAt);
  const stamp = Number.isFinite(date.getTime()) ? date.toISOString().replace(/[-:]/g, "").slice(0, 13).replace("T", "-") : "unknown-date";
  return `${safe}_${stamp}.shellybackup`;
}
function encode(record, bytes) {
  if (!record || !record.deviceId || !record.id) fail("ERR_BACKUP_MANIFEST");
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_BYTES) fail("ERR_BACKUP_SIZE");
  if (record.sha256 !== digest(bytes)) fail("ERR_BACKUP_CHECKSUM");
  const metadata = Object.fromEntries(["deviceId", "deviceName", "model", "application", "firmware", "createdAt", "capturedAt", "encrypted"].map(k => [k, record[k] ?? null]));
  return Buffer.from(JSON.stringify({ format: FORMAT, metadata, size: bytes.length, sha256: digest(bytes), archiveBase64: bytes.toString("base64") }), "utf8");
}
function decode(input) {
  const data = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (!data.length || data.length > MAX_BYTES * 1.4 + 8192) fail("ERR_BACKUP_SIZE");
  let item;
  try { item = JSON.parse(data.toString("utf8")); } catch { fail("ERR_BACKUP_FORMAT"); }
  if (!item || item.format !== FORMAT || !item.metadata || typeof item.metadata.deviceId !== "string" || !item.metadata.deviceId || !Number.isSafeInteger(item.size) || item.size < 1 || item.size > MAX_BYTES || !/^[a-f0-9]{64}$/.test(item.sha256 || "") || typeof item.archiveBase64 !== "string") fail("ERR_BACKUP_FORMAT");
  if (item.archiveBase64.length !== Math.ceil(item.size / 3) * 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(item.archiveBase64)) fail("ERR_BACKUP_FORMAT");
  const bytes = Buffer.from(item.archiveBase64, "base64");
  if (bytes.length !== item.size || bytes.toString("base64") !== item.archiveBase64 || digest(bytes) !== item.sha256) fail("ERR_BACKUP_CHECKSUM");
  return { metadata: item.metadata, archive: bytes, sha256: item.sha256, requiresKey: item.metadata.encrypted === true };
}
module.exports = { encode, decode, filename, MAX_BYTES };
