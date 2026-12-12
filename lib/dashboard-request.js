"use strict";

/**
 * Validates bounded Dashboard request messages before using the shared authenticated Shelly client. It rejects unsupported hosts, paths, methods, and bodies.
 */

const REQUEST_KINDS = new Set(["status", "config", "switch"]);

function deviceFrom(runtime, message = {}) {
  const selector = message.deviceId || message.ip;
  const stored = runtime && runtime.inventory && typeof runtime.inventory.find === "function"
    ? runtime.inventory.find(selector)
    : null;
  const supplied = message.device && typeof message.device === "object" ? message.device : {};
  // Resolve the destination separately from all user-supplied identity fields.
  // A deviceId may select inventory credentials only for that inventory IP.
  const requestedIp = message.ip || supplied.ip || (message.url ? (() => {
    try {
      return new URL(String(message.url)).hostname;
    } catch (_error) {
      return null;
    }
  })() : null);
  const ip = requestedIp || (stored && stored.ip);
  if (!ip || typeof ip !== "string") throw codedError("ERR_DEVICE_IP", "msg.ip or an inventory device with an IP address is required.");
  if (stored && stored.ip !== ip) throw codedError("ERR_DEVICE_IDENTITY", "Device identity does not match the requested address.");
  if (message.deviceId && supplied.id && String(message.deviceId) !== String(supplied.id)) {
    throw codedError("ERR_DEVICE_IDENTITY", "Conflicting device identifiers.");
  }
  if (message.deviceId && !stored && runtime.inventory && runtime.inventory.find && runtime.inventory.find(ip)) {
    throw codedError("ERR_DEVICE_IDENTITY", "Device identifier does not match the requested address.");
  }
  // Unverified fields never override a known inventory identity or generation.
  return stored ? { ...stored } : { ip, generation: supplied.generation || supplied.gen, modelCode: supplied.modelCode };
}

function generationFrom(message = {}, device = {}) {
  const requested = Number(message.gen || message.generation || device.generation || device.gen);
  if (requested >= 1) return requested;
  return /^SH/i.test(String(device.modelCode || device.model || "")) ? 1 : 2;
}

async function executeDashboardRequest(runtime, message = {}) {
  if (!runtime || !runtime.client) throw codedError("ERR_CONFIG", "Shelly Admin configuration is unavailable.");
  if (runtime.ready) await runtime.ready;
  const kind = String(message.kind || "status").toLowerCase();
  if (!REQUEST_KINDS.has(kind)) throw codedError("ERR_REQUEST_KIND", `Unsupported dashboard request kind: ${kind}`);
  const device = deviceFrom(runtime, message);
  const generation = generationFrom(message, device);
  const timeoutMs = Math.max(250, Math.min(60000, Number(message.requestTimeout || message.timeoutMs) || 4000));
  const options = { timeoutMs, device };
  let response;

  if (kind === "status") {
    response = generation >= 2
      ? await runtime.client.rpc(device.ip, "Shelly.GetStatus", {}, options)
      : await runtime.client.get(device.ip, "/status", options);
  } else if (kind === "config") {
    response = generation >= 2
      ? await runtime.client.rpc(device.ip, "Shelly.GetConfig", {}, options)
      : await runtime.client.get(device.ip, "/settings", options);
  } else {
    const channel = Number(message.channel);
    if (!Number.isInteger(channel) || channel < 0) throw codedError("ERR_CHANNEL", "msg.channel must be a non-negative integer.");
    if (typeof message.on !== "boolean") throw codedError("ERR_SWITCH_STATE", "msg.on must be true or false.");
    response = generation >= 2
      ? await runtime.client.rpc(device.ip, "Switch.Set", { id: channel, on: message.on }, options)
      : await runtime.client.get(device.ip, `/relay/${channel}?turn=${message.on ? "on" : "off"}`, options);
  }

  return {
    ...safeCorrelation(message),
    deviceId: message.deviceId || device.id || device.ip,
    ip: device.ip,
    gen: generation,
    kind,
    payload: response.data,
    statusCode: response.statusCode,
    shellyConnection: response.connection || null
  };
}

function dashboardRequestError(message, error) {
  // Neither the original message nor an HTTP error body may be echoed:
  // callers can supply passwords in either one, and remote devices can echo
  // submitted input in their error text.
  const statusCode = Number(error && error.statusCode);
  const allowedCodes = new Set(["ERR_CONFIG", "ERR_DEVICE_IP", "ERR_DEVICE_IDENTITY", "ERR_REQUEST_KIND", "ERR_CHANNEL", "ERR_SWITCH_STATE", "ERR_HTTP", "ERR_INVALID_JSON", "ERR_AUTH_TRANSPORT", "ETIMEDOUT"]);
  const code = allowedCodes.has(error && error.code) ? error.code : "ERR_DASHBOARD_REQUEST";
  const serialized = { code, message: statusCode === 401 ? "Authentication failed." : "Dashboard request failed.", retryable: Boolean(error && error.retryable) };
  return {
    ...safeCorrelation(message),
    statusCode: Number.isInteger(statusCode) && statusCode >= 100 && statusCode <= 599 ? statusCode : undefined,
    payload: null,
    error: serialized
  };
}

function safeCorrelation(message) {
  // Node-RED's generated message ID is the only input field we return.
  return message && typeof message._msgid === "string" && /^[a-f0-9]{1,64}$/i.test(message._msgid)
    ? { _msgid: message._msgid } : {};
}

function codedError(code, message) {
  return Object.assign(new Error(message), { code, retryable: false });
}

module.exports = {
  dashboardRequestError,
  deviceFrom,
  executeDashboardRequest,
  generationFrom
};