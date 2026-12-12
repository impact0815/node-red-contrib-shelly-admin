"use strict";

/**
 * Resolves connection settings in strict precedence order: device assignment,
 * named credential profile, then general configuration. Returned objects are
 * short-lived request inputs; callers must not persist or expose passwords.
 */

function parseObject(value) {
  if (!value) return {};
  if (value && typeof value === "object" && !Array.isArray(value)) return { ...value };
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (_error) {
    return {};
  }
}

function normalizeProtocol(value) {
  const protocol = String(value || "http").toLowerCase().replace(/:$/, "");
  return ["http", "https", "auto"].includes(protocol) ? protocol : "http";
}

function normalizeProfile(value = {}, fallback = {}) {
  const tls = { ...(fallback.tls || {}), ...(value.tls && typeof value.tls === "object" ? value.tls : {}) };
  const protocol = normalizeProtocol(value.protocol ?? fallback.protocol);
  const defaultPort = protocol === "https" ? 443 : 80;
  // A port inherited from another protocol is not a valid default for this
  // profile (e.g. https on 80 after inheriting a default HTTP profile).
  const requestedPort = value.port ?? (value.protocol !== undefined && protocol !== normalizeProtocol(fallback.protocol) ? undefined : fallback.port);
  return {
    username: String(value.username ?? fallback.username ?? "admin"),
    password: String(value.password ?? fallback.password ?? ""),
    protocol,
    port: Number(requestedPort) || (protocol === "auto" ? null : defaultPort),
    tls: {
      rejectUnauthorized: tls.rejectUnauthorized !== false && value.rejectUnauthorized !== false,
      ca: tls.ca || value.ca || null,
      serverName: tls.serverName || value.serverName || null,
      fingerprint256: tls.fingerprint256 || value.fingerprint256 || null
    },
    maxRetries: Math.max(0, Math.min(5, Number(value.maxRetries ?? fallback.maxRetries) || 2)),
    retryBaseMs: Math.max(25, Math.min(30000, Number(value.retryBaseMs ?? fallback.retryBaseMs) || 250))
  };
}

class CredentialResolver {
  constructor(options = {}) {
    this.defaultProfile = normalizeProfile({
      username: options.username,
      password: options.password,
      protocol: options.protocol,
      port: options.port,
      tls: options.tls,
      maxRetries: options.maxRetries,
      retryBaseMs: options.retryBaseMs
    });
    this.profileDefinitions = parseObject(options.profiles || options.credentialProfiles);
    this.profiles = {};
    for (const [name, profile] of Object.entries(this.profileDefinitions)) {
      if (!profile || typeof profile !== "object" || Array.isArray(profile)) continue;
      this.profiles[String(name)] = normalizeProfile(profile, this.defaultProfile);
    }
    this.assignments = parseObject(options.assignments || options.deviceCredentials);
    // A separate secret-owned map overrides public legacy device assignments.
    this.authOverrides = parseObject(options.authOverrides);
  }

  // Rebuild inherited values rather than retaining a stale snapshot of the
  // original default password. Explicit profile passwords remain untouched.
  setDefaultPassword(password) {
    this.defaultProfile.password = password;
    for (const [name, definition] of Object.entries(this.profileDefinitions)) {
      if (definition && typeof definition === "object" && !Array.isArray(definition)) {
        this.profiles[name] = normalizeProfile(definition, this.defaultProfile);
      }
    }
  }

  assignmentFor(target) {
    const candidates = typeof target === "object" && target !== null
      ? [target.id, target.ip, target.mac, target.hostname]
      : [target];
    for (const candidate of candidates.filter(Boolean)) {
      const exact = this.assignments[String(candidate)];
      if (exact !== undefined) return exact;
      const lower = Object.keys(this.assignments).find((key) => key.toLowerCase() === String(candidate).toLowerCase());
      if (lower) return this.assignments[lower];
    }
    return null;
  }

  resolve(target) {
    const authOverride = this.assignmentFrom(this.authOverrides, target);
    if (authOverride) {
      const normal = this.resolveLegacy(target);
      return { ...normal, username: authOverride.username, password: authOverride.password, credentialRef: "device-auth" };
    }
    return this.resolveLegacy(target);
  }

  // Auth fallback is deliberately restricted to a differing, non-default
  // credential. Never leak the profile name or the secret to public metadata.
  fallbackFor(target) {
    const primary = this.resolve(target);
    const general = this.defaultProfile;
    if (!general.password || primary.password === general.password) return null;
    return { username: general.username, password: general.password };
  }

  assignmentFrom(assignments, target) {
    const candidates = typeof target === "object" && target !== null ? [target.id, target.ip, target.mac, target.hostname] : [target];
    return candidates.filter(Boolean).map((id) => assignments[String(id)]).find((entry) => entry !== undefined) || null;
  }

  resolveLegacy(target) {
    const assignment = this.assignmentFor(target);
    const reference = typeof assignment === "string"
      ? assignment
      : assignment && (assignment.credentialRef || assignment.profile || assignment.ref);
    const base = reference && this.profiles[String(reference)] || this.defaultProfile;
    const overrides = assignment && typeof assignment === "object" ? assignment : {};
    const merged = { ...base, ...overrides, tls: { ...(base.tls || {}), ...(overrides.tls || {}) } };
    if (overrides.protocol !== undefined && normalizeProtocol(overrides.protocol) !== base.protocol && overrides.port === undefined) delete merged.port;
    const resolved = normalizeProfile(merged, overrides.protocol !== undefined && normalizeProtocol(overrides.protocol) !== base.protocol ? { ...base, port: undefined } : base);
    return { ...resolved, credentialRef: reference || "default" };
  }

  publicSummary() {
    return {
      schema: "shelly-admin.credential-summary/1",
      // Profile names can describe private rooms, tenants or users. A public
      // status view needs only the count, never the identifiers themselves.
      profileCount: Object.keys(this.profiles).length,
      assignmentCount: Object.keys(this.assignments).length + Object.keys(this.authOverrides).length,
      defaultProtocol: this.defaultProfile.protocol,
      secretsExposed: false
    };
  }
}

module.exports = {
  CredentialResolver,
  normalizeProfile,
  normalizeProtocol,
  parseObject
};
