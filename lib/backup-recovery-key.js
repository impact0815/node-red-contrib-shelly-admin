"use strict";

/** Password-protected export of a Shelly backup's locally held recovery key.
 * Never persist the password or the derived encryption key. This module does
 * not import credentials, register archives or perform device restoration.
 */
const crypto = require("node:crypto");
const FORMAT = "shelly-admin.recovery-key/1";
const KDF = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const fail = (code) => { const error = new Error(code); error.code = code; throw error; };
function validatePassword(password) {
  if (typeof password !== "string" || password.length < 16 || password.length > 1024 || Buffer.byteLength(password, "utf8") > 4096) fail("ERR_RECOVERY_PASSWORD_POLICY");
}
function wrap(secret, password, binding) {
  validatePassword(password);
  if (typeof secret !== "string" || !secret || Buffer.byteLength(secret, "utf8") > 4096) fail("ERR_RECOVERY_KEY_INVALID");
  if (!binding || typeof binding.deviceId !== "string" || !binding.deviceId || !/^[a-f0-9]{64}$/.test(binding.sha256 || "")) fail("ERR_RECOVERY_BINDING");
  const salt = crypto.randomBytes(32);
  const nonce = crypto.randomBytes(12);
  const key = crypto.scryptSync(password, salt, 32, KDF);
  const aad = Buffer.from(JSON.stringify({ deviceId: binding.deviceId, sha256: binding.sha256 }), "utf8");
  try {
    const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
    return { format: FORMAT, algorithm: "aes-256-gcm", kdf: "scrypt", cost: { N: KDF.N, r: KDF.r, p: KDF.p }, salt: salt.toString("base64"), nonce: nonce.toString("base64"), ciphertext: ciphertext.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
  } finally { key.fill(0); }
}
function strictBase64(value, length) {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) fail("ERR_RECOVERY_FORMAT");
  const bytes = Buffer.from(value, "base64");
  if ((length !== undefined && bytes.length !== length) || bytes.toString("base64") !== value) fail("ERR_RECOVERY_FORMAT");
  return bytes;
}
function unwrap(envelope, password, binding) {
  validatePassword(password);
  if (!envelope || envelope.format !== FORMAT || envelope.algorithm !== "aes-256-gcm" || envelope.kdf !== "scrypt" || !envelope.cost || envelope.cost.N !== KDF.N || envelope.cost.r !== KDF.r || envelope.cost.p !== KDF.p || !binding || !binding.deviceId || !/^[a-f0-9]{64}$/.test(binding.sha256 || "")) fail("ERR_RECOVERY_FORMAT");
  const salt = strictBase64(envelope.salt, 32);
  const nonce = strictBase64(envelope.nonce, 12);
  const tag = strictBase64(envelope.tag, 16);
  if (typeof envelope.ciphertext !== "string" || envelope.ciphertext.length > 8192) fail("ERR_RECOVERY_FORMAT");
  const ciphertext = strictBase64(envelope.ciphertext, undefined);
  if (!ciphertext.length || ciphertext.length > 4096) fail("ERR_RECOVERY_FORMAT");
  const key = crypto.scryptSync(password, salt, 32, KDF);
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, nonce);
    decipher.setAAD(Buffer.from(JSON.stringify({ deviceId: binding.deviceId, sha256: binding.sha256 }), "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch { fail("ERR_RECOVERY_AUTH_FAILED"); }
  finally { key.fill(0); }
}
module.exports = { wrap, unwrap, FORMAT };
