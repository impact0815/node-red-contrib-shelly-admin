"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { encode, decode, filename, MAX_BYTES } = require("../lib/backup-transfer");
const bytes = Buffer.from("synthetic test archive");
const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
const record = { id: "synthetic-id", deviceId: "synthetic-device", deviceName: "Küche/Plug", capturedAt: "2026-12-19T09:40:49Z", encrypted: true, sha256 };
test("offline transfer round-trip retains encrypted archive without exporting keys", () => {
  const packed = encode(record, bytes);
  const decoded = decode(packed);
  assert.deepEqual(decoded.archive, bytes);
  assert.equal(decoded.requiresKey, true);
  assert.equal(packed.includes(Buffer.from("keyRef")), false);
  assert.equal(filename(record), "Kuche-Plug_20261219-0940.shellybackup");
});
test("rejects modified payload and wrong checksum", () => {
  const obj = JSON.parse(encode(record, bytes)); obj.archiveBase64 = Buffer.from("synthetic test archivE").toString("base64");
  assert.throws(() => decode(Buffer.from(JSON.stringify(obj))), { code: "ERR_BACKUP_CHECKSUM" });
  assert.throws(() => encode({ ...record, sha256: "0".repeat(64) }, bytes), { code: "ERR_BACKUP_CHECKSUM" });
});
test("rejects unknown formats, malformed base64 and oversized files", () => {
  assert.throws(() => decode(Buffer.from("{}")), { code: "ERR_BACKUP_FORMAT" });
  const obj = JSON.parse(encode(record, bytes)); obj.archiveBase64 = "@@@";
  assert.throws(() => decode(Buffer.from(JSON.stringify(obj))), { code: "ERR_BACKUP_FORMAT" });
  assert.throws(() => encode(record, Buffer.alloc(MAX_BYTES + 1)), { code: "ERR_BACKUP_SIZE" });
});
test("repository exports verified archive and inspects without registering", async (t) => {
  const fs = require("node:fs/promises");
  const os = require("node:os");
  const path = require("node:path");
  const { BackupRepository } = require("../lib/backup-repository");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "synthetic-shelly-backup-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const repo = new BackupRepository({ directory: dir });
  await repo.initialize();
  const saved = await repo.store({ id: "synthetic-device", name: "Test" }, bytes, {}, "synthetic-key");
  const count = repo.list().length;
  const exported = await repo.exportOffline(saved.id);
  const inspected = repo.inspectOffline(exported.data);
  assert.equal(inspected.requiresKey, true);
  assert.equal(inspected.restorable, false);
  assert.equal(repo.list().length, count);
  assert.equal(exported.data.includes(Buffer.from("synthetic-key")), false);
});
