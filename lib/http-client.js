"use strict";

/**
 * Bounded HTTP(S) transport with Basic/Digest challenge handling, retries, TLS
 * verification, fingerprint pinning, response-size limits, and per-device
 * serialization. Authorization values are constructed only for the outgoing
 * request and must never be included in errors, logs, or returned payloads.
 */

const crypto = require("node:crypto");
const http = require("node:http");
const https = require("node:https");
const { abortError } = require("./util");

class HttpError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = "HttpError";
    this.code = options.code || "ERR_HTTP";
    this.statusCode = options.statusCode;
    this.retryable = options.retryable !== undefined ? options.retryable : !options.statusCode || options.statusCode >= 500;
    this.responseBody = options.responseBody;
  }
}

const AUTH_TOKEN = "[!#$%&'*+\\-.^_`|~0-9A-Za-z]+";

function splitChallenges(header) {
  const values = Array.isArray(header) ? header : header === undefined || header === null ? [] : [header];
  const challenges = [];
  for (const value of values) {
    const text = String(value).trim();
    if (!text) continue;
    let start = 0;
    let quoted = false;
    let escaped = false;
    for (let index = 0; index < text.length; index += 1) {
      const character = text[index];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (quoted && character === "\\") {
        escaped = true;
        continue;
      }
      if (character === '"') {
        quoted = !quoted;
        continue;
      }
      if (!quoted && character === ",") {
        const next = text.slice(index + 1).match(new RegExp(`^\\s*(${AUTH_TOKEN})\\s+`));
        if (next) {
          challenges.push(text.slice(start, index).trim());
          start = index + 1;
        }
      }
    }
    challenges.push(text.slice(start).trim());
  }
  return challenges.filter(Boolean);
}

function parseChallenges(header) {
  return splitChallenges(header).map((item) => {
    const match = item.match(new RegExp(`^\\s*(${AUTH_TOKEN})(?:\\s+(.*))?$`));
    if (!match) return null;
    const params = {};
    const regex = /([!#$%&'*+\-.^_`|~0-9A-Za-z]+)=(?:"((?:\\.|[^"])*)"|([^,\s]+))/g;
    let parameter;
    while ((parameter = regex.exec(match[2] || "")) !== null) {
      params[parameter[1].toLowerCase()] = (parameter[2] ?? parameter[3] ?? "").replace(/\\"/g, '"');
    }
    return { scheme: match[1].toLowerCase(), params };
  }).filter(Boolean);
}

function parseChallenge(header) {
  const challenges = parseChallenges(header);
  return challenges.find((item) => item.scheme === "basic" || item.scheme === "digest") || null;
}

function selectChallenge(header) {
  const challenges = parseChallenges(header);
  const digest = challenges.find((item) => item.scheme === "digest" && item.params.realm && item.params.nonce);
  if (digest) return digest;
  const basic = challenges.find((item) => item.scheme === "basic");
  if (basic) return basic;
  if (challenges.some((item) => item.scheme === "digest")) {
    throw authenticationError("ERR_MALFORMED_AUTH_CHALLENGE", "Malformed Digest authentication challenge.");
  }
  if (challenges.length > 0) {
    const schemes = [...new Set(challenges.map((item) => item.scheme))].map(displayScheme).join(", ");
    const label = challenges.length === 1 ? "scheme" : "schemes";
    throw authenticationError("ERR_UNSUPPORTED_AUTH_SCHEME", `Unsupported HTTP authentication ${label}: ${schemes}.`);
  }
  if (header !== undefined && header !== null && String(header).trim()) {
    throw authenticationError("ERR_MALFORMED_AUTH_CHALLENGE", "Malformed WWW-Authenticate challenge.");
  }
  return null;
}

function displayScheme(value) {
  const text = String(value || "unknown");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function authenticationError(code, message) {
  return new HttpError(message, { code, statusCode: 401, retryable: false });
}

function validateDigestChallenge(challenge) {
  if (!challenge || String(challenge.scheme).toLowerCase() !== "digest") {
    throw authenticationError("ERR_AUTH_SCHEME_MISMATCH", "Digest authorization requires a Digest challenge.");
  }
  if (!challenge.params || !challenge.params.realm || !challenge.params.nonce) {
    throw authenticationError("ERR_MALFORMED_AUTH_CHALLENGE", "Malformed Digest authentication challenge.");
  }
}

function digestHeader(challenge, method, url, username, password, state = {}) {
  validateDigestChallenge(challenge);
  const params = challenge.params;
  const algorithm = String(params.algorithm || "MD5").toUpperCase();
  const hashName = algorithm.startsWith("SHA-256") ? "sha256" : "md5";
  const hash = (value) => crypto.createHash(hashName).update(value).digest("hex");
  const uri = `${url.pathname}${url.search}`;
  const cnonce = state.cnonce || crypto.randomBytes(12).toString("hex");
  const ncNumber = Math.max(1, Number(state.nc) || 1);
  const nc = ncNumber.toString(16).padStart(8, "0");
  const qop = String(params.qop || "").split(",").map((value) => value.trim()).find((value) => value === "auth") || "";
  let ha1 = hash(`${username}:${params.realm}:${password}`);
  if (algorithm.endsWith("-SESS")) ha1 = hash(`${ha1}:${params.nonce}:${cnonce}`);
  const ha2 = hash(`${method}:${uri}`);
  const response = qop
    ? hash(`${ha1}:${params.nonce}:${nc}:${cnonce}:${qop}:${ha2}`)
    : hash(`${ha1}:${params.nonce}:${ha2}`);
  const fields = [
    `username="${escapeQuotes(username)}"`,
    `realm="${escapeQuotes(params.realm || "")}"`,
    `nonce="${escapeQuotes(params.nonce || "")}"`,
    `uri="${escapeQuotes(uri)}"`,
    `response="${response}"`,
    `algorithm=${algorithm}`
  ];
  if (params.opaque) fields.push(`opaque="${escapeQuotes(params.opaque)}"`);
  if (qop) fields.push(`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`);
  return `Digest ${fields.join(", ")}`;
}

function escapeQuotes(value) {
  return String(value).replace(/([\\"])/g, "\\$1");
}

function rawRequest(url, options = {}) {
  const target = url instanceof URL ? url : new URL(url);
  const transport = target.protocol === "https:" ? https : http;
  const body = options.body === undefined || options.body === null
    ? null
    : typeof options.body === "string" || Buffer.isBuffer(options.body)
      ? options.body
      : JSON.stringify(options.body);
  const headers = { Accept: "application/json", ...options.headers };
  if (body !== null && !headers["Content-Type"] && !headers["content-type"]) headers["Content-Type"] = "application/json";
  if (body !== null) headers["Content-Length"] = Buffer.byteLength(body);
  const started = process.hrtime.bigint();
  return new Promise((resolve, reject) => {
    if (options.signal && options.signal.aborted) {
      reject(abortError(options.signal));
      return;
    }
    const timeout = Math.max(250, Number(options.timeoutMs) || 2500);
    let settled = false;
    let wallClockTimer;
    let abortHandler;
    const complete = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(wallClockTimer);
      if (options.signal && abortHandler) options.signal.removeEventListener("abort", abortHandler);
      callback(value);
    };
    const requestOptions = {
      method: options.method || "GET",
      headers,
      agent: options.agent,
      rejectUnauthorized: options.rejectUnauthorized !== false,
      ca: options.ca || undefined,
      servername: options.serverName || undefined
    };
    if (options.checkServerIdentity !== undefined) {
      requestOptions.checkServerIdentity = options.checkServerIdentity;
    }
    const request = transport.request(target, requestOptions, (response) => {
      const certificate = target.protocol === "https:" && options.fingerprint256
        && response.socket && response.socket.getPeerCertificate && response.socket.getPeerCertificate();
      const peerFingerprint256 = String(certificate && certificate.fingerprint256 || "").replace(/:/g, "").toLowerCase();
      const chunks = [];
      let size = 0;
      response.on("data", (chunk) => {
        size += chunk.length;
        if (size > (options.maxBytes || 2 * 1024 * 1024)) {
          request.destroy(Object.assign(new Error("Response body limit exceeded"), { code: "ERR_RESPONSE_LIMIT" }));
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => {
        if (target.protocol === "https:" && options.fingerprint256) {
          const expected = String(options.fingerprint256).replace(/:/g, "").toLowerCase();
          if (!peerFingerprint256 || peerFingerprint256 !== expected) {
            complete(reject, Object.assign(new Error("TLS certificate fingerprint mismatch"), { code: "ERR_TLS_FINGERPRINT", retryable: false }));
            return;
          }
        }
        const responseHeaders = { ...response.headers };
        if (response.headersDistinct && response.headersDistinct["www-authenticate"]) {
          responseHeaders["www-authenticate"] = response.headersDistinct["www-authenticate"];
        }
        complete(resolve, {
          statusCode: response.statusCode || 0,
          headers: responseHeaders,
          text: Buffer.concat(chunks).toString("utf8"),
          latencyMs: Number(process.hrtime.bigint() - started) / 1e6
        });
      });
    });
    const timeoutError = () => Object.assign(new Error(`Request timed out after ${timeout} ms`), {
      code: "ETIMEDOUT",
      retryable: true,
      timeoutMs: timeout
    });
    wallClockTimer = setTimeout(() => request.destroy(timeoutError()), timeout);
    request.setTimeout(timeout, () => request.destroy(timeoutError()));
    request.on("error", (error) => complete(reject, error));
    if (options.signal) {
      abortHandler = () => request.destroy(abortError(options.signal));
      options.signal.addEventListener("abort", abortHandler, { once: true });
    }
    if (body !== null) request.write(body);
    request.end();
  });
}

class HttpSession {
  constructor() {
    this.digest = new Map();
    this.queues = new Map();
  }

  requestJson(url, options = {}) {
    const target = url instanceof URL ? url : new URL(url);
    const key = options.requestQueueKey || target.origin;
    if (options.serialize === false) return this.execute(target, options);
    const previous = this.queues.get(key) || Promise.resolve();
    const pending = previous.catch(() => {}).then(() => this.execute(target, options));
    this.queues.set(key, pending);
    pending.finally(() => {
      if (this.queues.get(key) === pending) this.queues.delete(key);
    }).catch(() => {});
    return pending;
  }

  async execute(target, options) {
    const method = options.method || "GET";
    const authKey = `${target.origin}|${options.username || ""}`;
    const maxRetries = Math.max(0, Math.min(5, Number(options.maxRetries) || 0));
    let attempt = 0;
    let authenticationRetries = 0;
    while (true) {
      const cached = this.digest.get(authKey);
      const headers = { ...options.headers };
      if (cached && options.username && Date.now() - cached.updatedAt < 3600000) {
        cached.nc += 1;
        headers.Authorization = digestHeader(cached.challenge, method, target, options.username, options.password || "", cached);
      }
      let response = await rawRequest(target, { ...options, headers });
      if (response.statusCode === 401 && options.username && authenticationRetries < 2) {
        const challenge = selectChallenge(response.headers["www-authenticate"]);
        if (challenge) {
          authenticationRetries += 1;
          const state = { challenge, nc: 1, cnonce: crypto.randomBytes(12).toString("hex"), updatedAt: Date.now() };
          if (challenge.scheme === "digest") this.digest.set(authKey, state);
          else this.digest.delete(authKey);
          const authorization = challenge.scheme === "basic"
            ? `Basic ${Buffer.from(`${options.username}:${options.password || ""}`).toString("base64")}`
            : digestHeader(challenge, method, target, options.username, options.password || "", state);
          response = await rawRequest(target, { ...options, headers: { ...options.headers, Authorization: authorization } });
          if (response.statusCode !== 401 && challenge.scheme === "digest") state.updatedAt = Date.now();
          if (response.statusCode === 401 && challenge.params && String(challenge.params.stale).toLowerCase() === "true") this.digest.delete(authKey);
        }
      }
      if ([408, 429, 500, 502, 503, 504].includes(response.statusCode) && attempt < maxRetries) {
        const retryAfter = Number(response.headers["retry-after"]);
        const delay = Number.isFinite(retryAfter) ? retryAfter * 1000 : Math.max(25, Number(options.retryBaseMs) || 250) * (2 ** attempt);
        attempt += 1;
        await wait(delay, options.signal);
        continue;
      }
      return decodeJsonResponse(target, response);
    }
  }
}

function decodeJsonResponse(target, response) {
  let data = null;
  if (response.statusCode < 200 || response.statusCode >= 300) {
    if (response.text) {
      try {
        data = JSON.parse(response.text);
      } catch (_error) {
        data = response.text.slice(0, 256);
      }
    }
    throw new HttpError(`HTTP ${response.statusCode} from ${target.hostname}`, {
      statusCode: response.statusCode,
      responseBody: data,
      retryable: response.statusCode >= 500 || response.statusCode === 408 || response.statusCode === 429
    });
  }
  if (response.text) {
    try {
      data = JSON.parse(response.text);
    } catch (_error) {
      throw new HttpError(`Invalid JSON from ${target.hostname}`, {
        code: "ERR_INVALID_JSON",
        statusCode: response.statusCode,
        responseBody: response.text.slice(0, 256)
      });
    }
  }
  return { data, latencyMs: response.latencyMs, headers: response.headers, statusCode: response.statusCode };
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(abortError(signal));
    const timer = setTimeout(resolve, ms);
    if (signal) signal.addEventListener("abort", () => { clearTimeout(timer); reject(abortError(signal)); }, { once: true });
  });
}

const defaultSession = new HttpSession();

function requestJson(url, options = {}) {
  return defaultSession.requestJson(url, options);
}

module.exports = {
  HttpError,
  HttpSession,
  decodeJsonResponse,
  digestHeader,
  parseChallenge,
  parseChallenges,
  rawRequest,
  requestJson,
  selectChallenge,
  splitChallenges
};
