"use strict";

/** Auth changes are independent of MQTT. No secret, hash, URL or raw API reply leaves this module. */
const crypto = require("node:crypto");
const { MUTATIONS, validateDeviceAuthPassword } = require("./device-auth-password-policy");
const { isHttpsUnavailableError } = require("./shelly-client");

const ACTIONS = new Set(["auth-audit", "auth-set", "auth-set-default", "auth-rotate", "auth-remove", "auth-verify"]);
const REMOVE_ALL_PHRASE = "REMOVE AUTHENTICATION FROM ALL DEVICES";
function reject(code, message) { return Object.assign(new Error(message), { code }); }
// Compare secrets without returning, logging or storing either secret or its digest.
// Both digests are fixed-size, avoiding a length-dependent equality check.
function sameSecret(left, right) {
  if (typeof left !== "string" || !left.length || typeof right !== "string" || !right.length) return false;
  const digest = (value) => crypto.createHash("sha256").update(value, "utf8").digest();
  return crypto.timingSafeEqual(digest(left), digest(right));
}
function authState(info, generation) {
  const value = generation === 1 ? info.auth : info.auth_en;
  return typeof value === "boolean" ? (value ? "enabled" : "disabled") : "unknown";
}
function publicDevice(device) {
  return { id: device.id, ip: device.ip, name: device.name || null, generation: Number(device.generation) || null };
}
function connectionFor(client, device) {
  const resolved = client.credentials.resolve(device);
  // An ambiguous transport must never silently downgrade during a password change.
  return resolved;
}
function credentialsFor(client, device) {
  const credentials = connectionFor(client, device);
  return { username: credentials.username, password: credentials.password };
}
async function inspect(client, device, options = {}) {
  const path = Number(device.generation) === 1 ? "/shelly" : "/rpc/Shelly.GetDeviceInfo";
  const res = await client.get(device.ip, path, { device, maxRetries: 0, ...options, disableCredentialFallback: true });
  if (Number(device.generation) === 1 && device.mac) {
    const normalizeMac = (value) => String(value || "").replace(/[^a-f0-9]/gi, "").toLowerCase();
    if (!res.data || !res.data.mac || normalizeMac(device.mac) !== normalizeMac(res.data.mac)) {
      throw reject("ERR_AUTH_IDENTITY", "Device MAC identity mismatch; refusing authentication change.");
    }
  }
  if (Number(device.generation) >= 2 && res.data && String(res.data.id || "").toLowerCase() !== String(device.id).toLowerCase()) {
    throw reject("ERR_AUTH_IDENTITY", "Device identity mismatch; refusing authentication change.");
  }
  return { state: authState(res.data || {}, Number(device.generation)), protocol: res.connection && res.connection.protocol };
}
async function access(client, device, credentials, authTransport) {
  const path = Number(device.generation) === 1 ? "/settings" : "/rpc/Sys.GetConfig";
  await client.get(device.ip, path, { device, authOverride: credentials, authTransport, maxRetries: 0, disableCredentialFallback: true });
}
function secureTransport(client, device, allowHttp, fallbackToHttp) {
  const resolved = connectionFor(client, device);
  const observed = device.metadata && device.metadata.transport;
  const verifiedHttps = observed && observed.protocol === "https" && observed.tlsVerified === true && !observed.downgradedFromHttps &&
    Number.isInteger(Number(observed.port)) && Number(observed.port) >= 1 && Number(observed.port) <= 65535;
  if (resolved.protocol === "auto") {
    if (!resolved.tls || resolved.tls.rejectUnauthorized !== true) throw reject("ERR_AUTH_TLS", "Auth changes require TLS certificate verification.");
    if (verifiedHttps && fallbackToHttp !== true) return { protocol: "https", port: Number(observed.port) };
    if (fallbackToHttp !== true) throw reject("ERR_AUTH_TRANSPORT", "Use verified HTTPS or enable the explicit HTTPS-unavailable HTTP fallback on a trusted LAN.");
    // A fresh HTTPS attempt is mandatory even if discovery previously used HTTP.
    return { probeHttps: true, httpsPort: verifiedHttps ? Number(observed.port) : Number(resolved.port) || 443, httpPort: observed && observed.protocol === "http" &&
      Number.isInteger(Number(observed.port)) && Number(observed.port) >= 1 && Number(observed.port) <= 65535 ? Number(observed.port) : 80 };
  }
  if (resolved.protocol === "http" && allowHttp !== true) throw reject("ERR_AUTH_HTTP_CONSENT", "Cleartext local HTTP password transport requires allowHttp: true on a trusted network.");
  if (resolved.protocol === "https" && (!resolved.tls || resolved.tls.rejectUnauthorized !== true)) throw reject("ERR_AUTH_TLS", "Auth changes require TLS certificate verification.");
  if (resolved.protocol === "https" && fallbackToHttp === true) {
    return { probeHttps: true, httpsPort: verifiedHttps ? Number(observed.port) : Number(resolved.port) || 443, httpPort: 80 };
  }
  return null;
}
async function inspectWithTransport(client, device, transport) {
  if (!transport || transport.probeHttps !== true) {
    return { authTransport: transport, before: await inspect(client, device, { authTransport: transport }) };
  }
  const httpsPin = { protocol: "https", port: transport.httpsPort };
  try {
    return { authTransport: httpsPin, before: await inspect(client, device, { authTransport: httpsPin }) };
  } catch (error) {
    // Do not downgrade certificate failures, HTTP status/401, RPC errors,
    // identity mismatches, timeouts caused by an aborted request, etc.
    if (!isHttpsUnavailableError(error)) throw error;
  }
  // One deliberate downgrade decision BEFORE any write. All remaining reads,
  // writes and verification requests are pinned to the same HTTP endpoint.
  const httpPin = { protocol: "http", port: transport.httpPort, allowHttp: true };
  return { authTransport: httpPin, before: await inspect(client, device, { authTransport: httpPin }) };
}
async function verifyAccess(client, device, credentials, expected, authTransport) {
  await access(client, device, credentials, authTransport);
  if (expected === "enabled") {
    let rejected = false;
    try { await access(client, device, { username: "", password: "" }, authTransport); }
    catch (error) { rejected = Number(error && error.statusCode) === 401 || error && error.code === "ERR_DENIED"; }
    if (!rejected) throw reject("ERR_AUTH_VERIFY_ENFORCEMENT", "Unauthenticated access was not reliably denied.");
  }
}
async function writeAuth(client, device, action, password, oldCreds, authTransport) {
  const generation = Number(device.generation);
  if (generation === 1) {
    const params = new URLSearchParams();
    params.set("enabled", action === "auth-remove" ? "false" : "true");
    if (action !== "auth-remove") {
      params.set("username", oldCreds.username || "admin");
      params.set("password", password);
    }
    // Gen1 login endpoint accepts form/query fields; use POST body to avoid
    // passwords in URL, request queues, HTTP access logs and error text.
    return client.get(device.ip, "/settings/login", {
      device, authTransport, method: "POST", body: params.toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" },
      maxRetries: 0, disableCredentialFallback: true
    });
  }
  if (generation < 2 || generation > 4) throw reject("ERR_AUTH_UNSUPPORTED", "Unknown generation.");
  if (action === "auth-remove") return client.rpcPost(device.ip, "Shelly.SetAuth", { user: "admin", realm: device.id, ha1: null }, { device, authTransport, maxRetries: 0, disableCredentialFallback: true });
  if (!/^[\x21-\x7E]+$/.test(String(device.id || ""))) throw reject("ERR_AUTH_REALM", "Cannot derive a safe authentication realm from device ID.");
  const ha1 = crypto.createHash("sha256").update(`admin:${device.id}:${password}`, "utf8").digest("hex");
  return client.rpcPost(device.ip, "Shelly.SetAuth", { user: "admin", realm: device.id, ha1 }, { device, authTransport, maxRetries: 0, disableCredentialFallback: true });
}

async function runDeviceAuth({ client, inventory, action, selectors, allowAll = false, dryRun = true, confirm = false, confirmRemove = false, confirmAllRemove = "", allowHttp = false, fallbackToHttp = false, password, persist, onProgress }) {
  if (!ACTIONS.has(action)) throw reject("ERR_AUTH_ACTION", "Unsupported device authentication action.");
  const devices = inventory.list();
  if (selectors !== undefined && !Array.isArray(selectors)) throw reject("ERR_AUTH_SELECTION", "Device selectors must be an array.");
  const requested = Array.isArray(selectors) ? selectors : [];
  if (requested.some((item) => typeof item !== "string" || !item.trim() || item !== item.trim() || item.length > 256)) throw reject("ERR_AUTH_SELECTION", "Device selectors must be exact non-empty IDs/IPs.");
  if (requested.length === 0 && allowAll !== true) throw reject("ERR_AUTH_SELECTION", "Select device IDs/IPs or explicitly set allowAll: true.");
  const selected = requested.length
    ? requested.map((id) => devices.find((d) => d.id === id || d.ip === id))
    : devices;
  if (selected.some((d) => !d) || new Set(selected.map((d) => d.id)).size !== selected.length || !selected.length) {
    throw reject("ERR_AUTH_SELECTION", "Unknown or duplicate device selector (or empty inventory).");
  }
  if (!dryRun && !["auth-audit", "auth-verify"].includes(action)) {
    if (confirm !== true) throw reject("ERR_AUTH_CONFIRMATION", "Device authentication mutation requires confirm: true.");
    if (action === "auth-remove" && confirmRemove !== true) throw reject("ERR_AUTH_REMOVE_CONFIRMATION", "Removal requires confirmRemove: true.");
    if (action === "auth-remove" && requested.length === 0 && confirmAllRemove !== REMOVE_ALL_PHRASE) {
      throw reject("ERR_AUTH_REMOVE_ALL_CONFIRMATION", "Removal from all devices requires the exact additional confirmation phrase.");
    }

    if (typeof persist !== "function") throw reject("ERR_AUTH_CREDENTIAL_STORE", "Node-RED encrypted credential storage must be available before changes.");
  }
  // Exact same password policy for UI and message entry points, including
  // dry-runs. Only the encrypted, deployed node credential reaches here.
  if (MUTATIONS.has(action)) {
    const validity = validateDeviceAuthPassword(password);
    if (!validity.ok) throw reject(validity.code, "New device authentication credential does not meet the compatibility/security policy.");
  }
  // Always compare against the actual general configuration, not whichever
  // named/device credential profile happened to win resolution.
  const generalPassword = client.credentials.defaultProfile.password;
  const matchesGeneral = MUTATIONS.has(action) && sameSecret(password, generalPassword);
  const results = [];
  for (const device of selected) {
    const row = { device: publicDevice(device), outcome: "error", before: "unknown", after: "unknown", verified: false, credentialSaved: false };
    try {
      if (![1, 2, 3, 4].includes(Number(device.generation))) throw reject("ERR_AUTH_UNSUPPORTED", "Device generation is not supported.");
      // All auth probes (including dry-run/audit) carry credentials. Require
      // explicit transport to prevent HTTPS-to-HTTP fallback on any route.
      const selectedTransport = secureTransport(client, device, allowHttp, fallbackToHttp);
      let inspected;
      try { inspected = await inspectWithTransport(client, device, selectedTransport); }
      catch (error) {
        if (action === "auth-rotate" && (Number(error && error.statusCode) === 401 || error && error.code === "ERR_DENIED")) {
          row.notices = ["AUTH_CURRENT_PASSWORD_UNKNOWN"];
          throw reject("ERR_AUTH_CURRENT_CREDENTIAL", "Current device credential could not be verified.");
        }
        throw error;
      }
      const { authTransport, before } = inspected;
      row.transport = authTransport && authTransport.protocol || connectionFor(client, device).protocol;
      row.httpFallback = Boolean(selectedTransport && selectedTransport.probeHttps && authTransport.protocol === "http");
      row.before = before.state;
      if (before.state === "unknown") throw reject("ERR_AUTH_UNKNOWN", "Authentication state cannot be determined safely.");
      if (action === "auth-audit") { row.outcome = "audited"; row.after = before.state; }
      else if (action === "auth-verify") {
        // Verification is strictly read-only; it checks access and enforcement.
        // When unprotected, anonymous access must work.
        await verifyAccess(client, device, before.state === "enabled" ? credentialsFor(client, device) : { username: "", password: "" }, before.state, authTransport);
        row.verified = true; row.after = before.state; row.outcome = "verified";
      }
      else {
        const requiresProtected = action === "auth-rotate" || action === "auth-remove";
        if (action === "auth-rotate" && before.state !== "enabled") row.outcome = "skipped-not-protected";
        else if ((action === "auth-set" || action === "auth-set-default") && before.state !== "disabled") row.outcome = "skipped-already-protected";
        else if (action === "auth-remove" && before.state !== "enabled") row.outcome = "skipped-already-unprotected";
        else {
          // Public comparison metadata contains only stable codes, no profile
          // names, passwords, hashes or portions thereof.
          const current = credentialsFor(client, device);
          let currentVerified = false;
          if (requiresProtected) {
            // A stored profile is not proof that the device still accepts it.
            // Validate access even on dry runs, before deciding to skip a
            // rotation. A missing/invalid current secret must never be called
            // reused simply because its configured text matches.
            if (!current.password) {
              row.notices = ["AUTH_CURRENT_PASSWORD_UNKNOWN"];
              throw reject("ERR_AUTH_CURRENT_CREDENTIAL", "Current device credential is unavailable.");
            }
            try { await verifyAccess(client, device, current, "enabled", authTransport); }
            catch (error) {
              if (Number(error && error.statusCode) === 401 || error && error.code === "ERR_DENIED") {
                row.notices = ["AUTH_CURRENT_PASSWORD_UNKNOWN"];
                throw reject("ERR_AUTH_CURRENT_CREDENTIAL", "Current device credential could not be verified.");
              }
              throw error;
            }
            currentVerified = true;
          }
          const unchanged = action === "auth-rotate" && currentVerified && sameSecret(current.password, password);
          if (unchanged) {
            row.outcome = "skipped-unchanged";
            row.after = before.state;
            row.notices = ["AUTH_PASSWORD_UNCHANGED"];
          } else {
            if (matchesGeneral) row.notices = ["AUTH_PASSWORD_CONFIG_MATCH"];
            row.outcome = dryRun ? "planned" : "mutating";
          }
          if (!dryRun && !unchanged) {
            await writeAuth(client, device, action, password, current, authTransport);
            // Even an HTTP 200 cannot prove success: check state AND actual access.
            const newCredentials = action === "auth-remove" ? null : { username: Number(device.generation) === 1 ? (current.username || "admin") : "admin", password };
            const after = await inspect(client, device, { authTransport, ...(newCredentials ? { authOverride: newCredentials } : {}) });
            const expected = action === "auth-remove" ? "disabled" : "enabled";
            if (after.state !== expected) throw reject("ERR_AUTH_VERIFY_STATE", "Authentication state did not match the requested change.");
            await verifyAccess(client, device, newCredentials || { username: "", password: "" }, expected, authTransport);
            if (action !== "auth-remove") {
              // Verification of enforcement happens inside verifyAccess.
            }
            if (action === "auth-rotate") {
              let rejected = false;
              try { await access(client, device, current, authTransport); }
              catch (error) { rejected = Number(error && error.statusCode) === 401 || error && error.code === "ERR_DENIED"; }
              if (!rejected) throw reject("ERR_AUTH_VERIFY_OLD", "Previous credentials may still be accepted.");
            }
            row.verified = true;
            row.after = expected;
            // Never claim full success if the credential update was not durably stored.
            await persist(device, newCredentials);
            row.credentialSaved = true;
            row.outcome = "updated";
          }
        }
      }
    } catch (error) {
      row.outcome = row.verified ? "verified-credential-save-failed" : "error";
      row.error = { code: /^[A-Z0-9_]+$/.test(String(error && error.code || "")) ? error.code : "ERR_AUTH_DEVICE", message: "Device authentication operation failed; check device state and credentials manually." };
    }
    results.push(row);
    if (typeof onProgress === "function") onProgress({ schema: "shelly-admin.device-auth-progress/1", action, processed: results.length, total: selected.length, last: row });
  }
  const summary = {
    selected: selected.length, processed: results.length, updated: results.filter((r) => r.outcome === "updated").length,
    audited: results.filter((r) => r.outcome === "audited").length, verified: results.filter((r) => r.verified === true).length, planned: results.filter((r) => r.outcome === "planned").length,
    skipped: results.filter((r) => r.outcome.startsWith("skipped")).length,
    failed: results.filter((r) => ["error", "verified-credential-save-failed"].includes(r.outcome)).length
  };
  return { schema: "shelly-admin.device-auth/1", action, dryRun: dryRun !== false, timestamp: new Date().toISOString(), state: summary.failed ? "completed-with-issues" : "completed", summary, results };
}
module.exports = { ACTIONS, REMOVE_ALL_PHRASE, authState, inspect, runDeviceAuth, writeAuth };
