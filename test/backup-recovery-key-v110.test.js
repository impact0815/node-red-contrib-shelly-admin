"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { wrap, unwrap } = require("../lib/backup-recovery-key");
const binding = { deviceId: "synthetic-device", sha256: crypto.createHash("sha256").update("synthetic-archive").digest("hex") };
const syntheticPhrase = "synthetic recovery phrase with 32 characters";
test("recovery key survives export and re-import with correct password and archive binding", () => {
  const envelope = wrap("synthetic-archive-key", syntheticPhrase, binding);
  assert.equal(unwrap(envelope, syntheticPhrase, binding), "synthetic-archive-key");
  assert.equal(JSON.stringify(envelope).includes("synthetic-archive-key"), false);
  assert.notDeepEqual(wrap("synthetic-archive-key", syntheticPhrase, binding), envelope);
});
test("wrong password, tampered ciphertext and changed archive binding fail closed", () => {
  const envelope = wrap("synthetic-archive-key", syntheticPhrase, binding);
  assert.throws(() => unwrap(envelope, "another synthetic recovery phrase", binding), { code: "ERR_RECOVERY_AUTH_FAILED" });
  assert.throws(() => unwrap(envelope, syntheticPhrase, { ...binding, deviceId: "other-device" }), { code: "ERR_RECOVERY_AUTH_FAILED" });
  assert.throws(() => unwrap({ ...envelope, ciphertext: Buffer.from("tampered").toString("base64") }, syntheticPhrase, binding), { code: "ERR_RECOVERY_AUTH_FAILED" });
  assert.throws(() => unwrap({ ...envelope, cost: { N: 1, r: 1, p: 1 } }, syntheticPhrase, binding), { code: "ERR_RECOVERY_FORMAT" });
});
test("weak recovery passwords and missing bindings are rejected", () => {
  assert.throws(() => wrap("synthetic-key", "short", binding), { code: "ERR_RECOVERY_PASSWORD_POLICY" });
  assert.throws(() => wrap("synthetic-key", syntheticPhrase, { deviceId: "synthetic-device" }), { code: "ERR_RECOVERY_BINDING" });
});
