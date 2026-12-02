"use strict";

/**
 * Narrow Unix-socket client for the local Easy-RSA broker. The client exposes
 * only health, CA-certificate, and constrained issuance operations; responses
 * are size-bounded and certificate/private-key material is contract-validated
 * before it reaches the TLS deployment service.
 */

const http = require("node:http");

class PkiBrokerError extends Error {
  constructor(message, options = {}) {
    super(message, { cause: options.cause });
    this.name = "PkiBrokerError";
    this.statusCode = options.statusCode;
    this.code = options.code || "ERR_PKI_BROKER";
    this.retryable = options.retryable !== false;
  }
}

function requestJson({ socketPath, method = "GET", path, body, timeoutMs = 15000, maxBytes = 262144 }) {
  if (!socketPath || !path) throw new TypeError("socketPath and path are required");
  const encoded = body === undefined ? null : Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      callback(value);
    };
    const request = http.request({
      socketPath,
      method,
      path,
      headers: encoded ? { "content-type": "application/json", "content-length": String(encoded.length) } : undefined
    });
    request.setTimeout(timeoutMs, () => request.destroy(Object.assign(new Error("PKI broker timeout"), { code: "ETIMEDOUT" })));
    request.on("error", (cause) => finish(reject, new PkiBrokerError("PKI broker request failed", {
      code: cause.code || "ERR_PKI_BROKER_TRANSPORT",
      cause,
      retryable: true
    })));
    request.on("response", (response) => {
      const chunks = [];
      let size = 0;
      response.on("data", (chunk) => {
        size += chunk.length;
        if (size > maxBytes) {
          response.destroy(Object.assign(new Error("PKI broker response too large"), { code: "ERR_PKI_BROKER_RESPONSE_LIMIT" }));
          return;
        }
        chunks.push(chunk);
      });
      response.on("error", (cause) => finish(reject, new PkiBrokerError("PKI broker response failed", {
        code: cause.code || "ERR_PKI_BROKER_RESPONSE",
        cause
      })));
      response.on("end", () => {
        let value;
        try {
          value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch (cause) {
          finish(reject, new PkiBrokerError("PKI broker returned invalid JSON", {
            statusCode: response.statusCode,
            code: "ERR_PKI_BROKER_JSON",
            cause,
            retryable: false
          }));
          return;
        }
        if ((response.statusCode || 500) >= 400) {
          finish(reject, new PkiBrokerError(value && value.error || "PKI broker rejected request", {
            statusCode: response.statusCode,
            code: response.statusCode === 409 ? "ERR_PKI_BROKER_CONFLICT" : response.statusCode === 400 ? "ERR_PKI_BROKER_VALIDATION" : "ERR_PKI_BROKER_FAILURE",
            retryable: (response.statusCode || 500) >= 500
          }));
          return;
        }
        finish(resolve, value);
      });
    });
    if (encoded) request.end(encoded); else request.end();
  });
}

function assertIssueResponse(value) {
  const required = [
    "request_id", "pki_name", "certificate_pem", "private_key_pem",
    "ca_certificate_pem", "sha256_fingerprint", "not_after"
  ];
  if (!value || typeof value !== "object" || required.some((key) => typeof value[key] !== "string" || !value[key])) {
    throw new PkiBrokerError("PKI broker returned an incomplete issuance response", { code: "ERR_PKI_BROKER_CONTRACT", retryable: false });
  }
  const hasPrivateKeyPem = /-----BEGIN (?:EC |RSA )?PRIVATE KEY-----/.test(value.private_key_pem);
  if (!value.certificate_pem.includes("BEGIN CERTIFICATE") || !hasPrivateKeyPem || !value.ca_certificate_pem.includes("BEGIN CERTIFICATE")) {
    throw new PkiBrokerError("PKI broker returned invalid PEM material", { code: "ERR_PKI_BROKER_CONTRACT", retryable: false });
  }
  return value;
}

class PkiBrokerClient {
  constructor(options = {}) {
    this.socketPath = options.socketPath || process.env.SHELLY_PKI_SOCKET || "/run/shelly-pki/broker.sock";
    this.timeoutMs = Math.max(1000, Number(options.timeoutMs) || 15000);
  }

  health() {
    return requestJson({ socketPath: this.socketPath, path: "/v1/health", timeoutMs: this.timeoutMs });
  }

  async caCertificate() {
    const result = await requestJson({ socketPath: this.socketPath, path: "/v1/ca", timeoutMs: this.timeoutMs });
    if (!result || typeof result.ca_certificate_pem !== "string" || !result.ca_certificate_pem.includes("BEGIN CERTIFICATE")) {
      throw new PkiBrokerError("PKI broker returned an invalid CA certificate", { code: "ERR_PKI_BROKER_CONTRACT", retryable: false });
    }
    return result.ca_certificate_pem;
  }

  async issueCertificate(request) {
    const response = await requestJson({
      socketPath: this.socketPath,
      method: "POST",
      path: "/v1/certificates",
      body: request,
      timeoutMs: this.timeoutMs
    });
    return assertIssueResponse(response);
  }
}

module.exports = { PkiBrokerClient, PkiBrokerError, assertIssueResponse, requestJson };
