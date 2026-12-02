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
  const tls = value.tls && typeof value.tls === "object" ? value.tls : {};
  const protocol = normalizeProtocol(value.protocol ?? fallback.protocol);
  const defaultPort = protocol === "https" ? 443 : 80;
  const requestedPort = value.port ?? fallback.port;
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
    this.profiles = {};
    const profiles = parseObject(options.profiles || options.credentialProfiles);
    for (const [name, profile] of Object.entries(profiles)) {
      if (!profile || typeof profile !== "object" || Array.isArray(profile)) continue;
      this.profiles[String(name)] = normalizeProfile(profile, this.defaultProfile);
    }
    this.assignments = parseObject(options.assignments || options.deviceCredentials);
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
    const assignment = this.assignmentFor(target);
    const reference = typeof assignment === "string"
      ? assignment
      : assignment && (assignment.credentialRef || assignment.profile || assignment.ref);
    const base = reference && this.profiles[String(reference)] || this.defaultProfile;
    const overrides = assignment && typeof assignment === "object" ? assignment : {};
    const resolved = normalizeProfile({ ...base, ...overrides, tls: { ...(base.tls || {}), ...(overrides.tls || {}) } }, base);
    return { ...resolved, credentialRef: reference || "default" };
  }

  publicSummary() {
    return {
      schema: "shelly-admin.credential-summary/1",
      profiles: Object.keys(this.profiles).sort(),
      assignmentCount: Object.keys(this.assignments).length,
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
