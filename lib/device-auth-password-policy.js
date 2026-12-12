"use strict";

// Operator-side compatibility policy, NOT a claim about Shelly firmware limits.
// The official Gen1 and Gen2+ API references do not specify universal minimum,
// maximum or character allowlists for local device-auth passwords.
const POLICY_MIN = 8;
const POLICY_MAX = 128;
const MUTATIONS = new Set(["auth-set", "auth-set-default", "auth-rotate"]);
const COMMON = new Set(["password", "password1", "password123", "password1234", "admin123", "admin1234", "letmein", "letmein123", "changeme", "changeme123", "welcome123", "qwerty123", "qwertyuiop", "12345678", "123456789", "1234567890", "abcdefgh", "abcdefghij", "shelly123", "shellyadmin", "123456789a", "abc12345"]);
function error(code) { return { ok: false, code }; }
function validateDeviceAuthPassword(password) {
  if (typeof password !== "string" || !password.length) return error("ERR_AUTH_PASSWORD_REQUIRED");
  // Strict printable ASCII is a deliberately conservative untested-fleet policy:
  // Gen1 POST form encoding and Gen2+ HA1 UTF-8 canonicalization differ. This
  // avoids ambiguous Unicode normalization, controls, and unsafe surrogates.
  if (!/^[\x20-\x7e]+$/.test(password)) return error("ERR_AUTH_PASSWORD_ENCODING");
  if (password.length < POLICY_MIN || password.length > POLICY_MAX) return error("ERR_AUTH_PASSWORD_LENGTH");
  const normalized = password.toLowerCase().replace(/[\s_\-.!@#$%^&*]+/g, "");
  if (COMMON.has(normalized) || /^(.)\1{7,}$/.test(normalized) ||
      /^(?:1234|abcd|qwer|asdf|zxcv){2,}$/.test(normalized) ||
      /^(?:password|admin|shelly|welcome|letmein)(?:[0-9!@#$%^&*]+)?$/.test(normalized)) {
    return error("ERR_AUTH_PASSWORD_WEAK");
  }
  return { ok: true, code: null };
}
function passwordQuality(password) {
  const validity = validateDeviceAuthPassword(password);
  if (!validity.ok) return { ...validity, advice: null };
  const groups = [/[a-z]/.test(password), /[A-Z]/.test(password), /[0-9]/.test(password), /[^\da-zA-Z]/.test(password)].filter(Boolean).length;
  // Missing classes are recommendations, not a rejection: permit long
  // memorable random passphrases even when they consist of only one class.
  return { ok: true, code: null, advice: password.length >= 20 ? "long-passphrase" : groups >= 3 && password.length >= 12 ? "good" : "strengthen" };
}
module.exports = { MUTATIONS, POLICY_MIN, POLICY_MAX, validateDeviceAuthPassword, passwordQuality };
