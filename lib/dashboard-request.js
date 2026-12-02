"use strict";

/**
 * Validates bounded Dashboard request messages before using the shared authenticated Shelly client. It rejects unsupported hosts, paths, methods, and bodies.
 */

const { publicError } = require("./util");

const REQUEST_KINDS = new Set(["status", "config", "switch"]);

function deviceFrom(runtime, message = {}) {
  const selector = message.deviceId || message.ip;
  const stored = runtime && runtime.inventory && typeof runtime.inventory.find === "function"
    ? runtime.inventory.find(selector)
    : null;
  const supplied = message.device && typeof message.device === "object" ? message.device : {};
  const device = { ...(stored || {}), ...supplied };
  if (!device.id && message.deviceId) device.id = String(message.deviceId);
  if (!device.ip && message.ip) device.ip = String(message.ip);
  if (!device.ip && message.url) {
    try {
      device.ip = new URL(String(message.url)).hostname;
    } catch (_error) {
      // A readable validation error is raised below.
    }
  }
  if (!device.ip) throw codedError("ERR_DEVICE_IP", "msg.ip or an inventory device with an IP address is required.");
  return device;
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
    ...message,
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
  const serialized = publicError(error, {
    operation: `dashboard-${message && message.kind || "status"}`,
    deviceId: message && message.deviceId || null
  });
  return {
    ...(message || {}),
    statusCode: Number(error && error.statusCode) || undefined,
    payload: error && error.responseBody !== undefined ? error.responseBody : null,
    error: serialized
  };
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