"use strict";

/**
 * Local Shelly HTTP/RPC client.
 *
 * Security boundary: credentials are resolved immediately before a request and
 * must never be copied into returned device data. Automatic HTTPS-to-HTTP
 * fallback is deliberately limited to transport reachability failures; TLS
 * verification, certificate, authentication, and application errors fail
 * closed so credentials are not silently downgraded to clear-text transport.
 */

const { requestJson } = require("./http-client");
const { CredentialResolver } = require("./credential-resolver");
const { normalizeFirmwareAvailability } = require("./firmware");
const { normalizeDeviceName } = require("./device-identity");
const { finite, iso, sleep, throwIfAborted } = require("./util");

const GEN1_MODELS = {
  "SHBDUO-1": "Shelly Duo",
  "SHBLB-1": "Shelly Bulb",
  "SHDM-1": "Shelly Dimmer",
  "SHDM-2": "Shelly Dimmer 2",
  "SHHT-1": "Shelly H&T",
  "SHMOS-01": "Shelly Motion",
  "SHPLG-1": "Shelly Plug",
  "SHPLG-S": "Shelly Plug S",
  "SHRGBW2": "Shelly RGBW2",
  "SHSW-1": "Shelly 1",
  "SHSW-21": "Shelly 2",
  "SHSW-25": "Shelly 2.5",
  "SHSW-L": "Shelly 1L",
  "SHSW-PM": "Shelly 1PM",
  "SHWT-1": "Shelly Flood"
};

class ShellyClient {
  constructor(options = {}) {
    this.username = options.username || "admin";
    this.password = options.password || "";
    this.timeoutMs = Math.max(250, Number(options.timeoutMs) || 2500);
    this.port = Number(options.port) || 80;
    this.request = options.request || requestJson;
    this.credentials = options.credentialResolver || new CredentialResolver(options);
    this.deviceLookup = options.deviceLookup || null;
    this.onCredentialFallback = options.onCredentialFallback || null;
  }

  targetFor(host, options = {}) {
    // Discovery knows only an IP. Reassociate it with the previously verified
    // inventory ID so encrypted per-device overrides work on rediscovery too.
    const known = this.deviceLookup && this.deviceLookup(host);
    if (known && known.ip === host) return known;
    // The caller controls options.device. Never borrow a stored device-ID
    // credential for a different destination, even when the message claims
    // that ID. For unknown hosts use only the actual network address.
    return host;
  }

  connection(host, options = {}) {
    const resolved = this.credentials.resolve(this.targetFor(host, options));
    const protocol = resolved.protocol === "auto" ? (options.preferHttps ? "https" : "http") : resolved.protocol;
    const port = Number(resolved.port) || (protocol === "https" ? 443 : this.port);
    return { ...resolved, protocol, port };
  }

  baseUrl(host, options = {}) {
    const connection = this.connection(host, options);
    const standard = connection.protocol === "https" ? 443 : 80;
    return `${connection.protocol}://${host}${connection.port === standard ? "" : `:${connection.port}`}`;
  }

  async get(host, path, options = {}) {
    const target = this.targetFor(host, options);
    const configured = this.credentials.resolve(target);
    const selected = options.authOverride ? { ...configured, username: options.authOverride.username, password: options.authOverride.password } : configured;
    // Authentication maintenance pins the selected transport for the entire
    // operation. Plain HTTP pins are only accepted with explicit consent.
    const pinned = options.authTransport;
    if (pinned && (!["https", "http"].includes(pinned.protocol) ||
      (pinned.protocol === "https" && selected.tls.rejectUnauthorized !== true) ||
      (pinned.protocol === "http" && pinned.allowHttp !== true) ||
      !Number.isInteger(pinned.port) || pinned.port < 1 || pinned.port > 65535 ||
      (pinned.protocol === "https" && selected.protocol === "http"))) {
      throw Object.assign(new Error("Invalid authenticated transport pin"), { code: "ERR_AUTH_TRANSPORT" });
    }
    const protocols = pinned ? [pinned.protocol] : selected.protocol === "auto" ? ["https", "http"] : [selected.protocol];
    // Explicit auth challenges and credential maintenance verification must
    // always use the exact credentials supplied by their caller.
    const fallback = options.authOverride || options.disableCredentialFallback === true || typeof this.credentials.fallbackFor !== "function" ? null : this.credentials.fallbackFor(target);
    let lastError;
    let httpsFailure = null;
    for (const protocol of protocols) {
      const connection = { ...selected, protocol, port: pinned ? pinned.port : Number(selected.port) || (protocol === "https" ? 443 : 80) };
      const standard = protocol === "https" ? 443 : 80;
      const url = `${protocol}://${host}${connection.port === standard ? "" : `:${connection.port}`}${path}`;
      try {
        const send = (username, password) => this.request(url, {
          timeoutMs: options.timeoutMs || this.timeoutMs,
          username, password,
          method: options.method || "GET",
          body: options.body,
          headers: options.headers,
          signal: options.signal,
          rejectUnauthorized: connection.tls.rejectUnauthorized,
          ca: connection.tls.ca,
          serverName: connection.tls.serverName,
          fingerprint256: connection.tls.fingerprint256,
          maxRetries: options.maxRetries ?? connection.maxRetries,
          retryBaseMs: options.retryBaseMs ?? connection.retryBaseMs,
          requestQueueKey: `${protocol}://${host}:${connection.port}`
        });
        let response;
        let fallbackUsed = false;
        try {
          response = await send(connection.username ?? this.username, connection.password ?? this.password);
        } catch (error) {
          // A real HTTP 401 is the ONLY trigger. In particular, a synthetic
          // ERR_DENIED, 403, TLS error or timeout cannot cause a second request.
          if (Number(error && error.statusCode) !== 401 || !fallback) throw error;
          // Exactly one attempt, on the SAME URL, protocol, port, TLS pin and
          // method. No retry loop, transport downgrade or secret in metadata.
          response = await send(fallback.username, fallback.password);
          fallbackUsed = true;
        }
        let credentialSync = null;
        const credentialSource = fallbackUsed ? "general-config-fallback" : selected.credentialRef === "device-auth" ? "device-auth" : selected.credentialRef === "default" ? "general-config" : "configured-profile";
        if (fallbackUsed && this.onCredentialFallback) {
          // Persistence must finish before reporting success. The callback
          // updates only the verified device, not shared named profiles.
          credentialSync = await this.onCredentialFallback(target, host, fallback, selected) || "saved";
        } else if (fallbackUsed) {
          credentialSync = "not-persisted";
        }
        return {
          ...response,
          connection: {
            protocol,
            port: connection.port,
            tlsVerified: connection.tls.rejectUnauthorized,
            downgradedFromHttps: protocol === "http" && Boolean(httpsFailure),
            downgradeReason: protocol === "http" && httpsFailure ? httpsFailure.code || "ERR_HTTPS_UNAVAILABLE" : null,
            credentialSource,
            credentialSync
          }
        };
      } catch (error) {
        lastError = error;
        if (selected.protocol !== "auto" || protocol !== "https" || !isHttpsUnavailableError(error)) throw error;
        // A reachability-only failure can mean that this legacy/local device has
        // no HTTPS listener. Certificate or TLS failures are never downgraded.
        httpsFailure = error;
      }
    }
    throw lastError;
  }

  async rpc(host, method, params = {}, options = {}) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params || {})) {
      query.set(key, typeof value === "object" ? JSON.stringify(value) : String(value));
    }
    const suffix = query.size ? `?${query}` : "";
    const response = await this.get(host, `/rpc/${method}${suffix}`, options);
    return assertRpcResponse(method, response);
  }

  async rpcPost(host, method, params = {}, options = {}) {
    const response = await this.get(host, `/rpc/${method}`, {
      ...options,
      method: "POST",
      body: params
    });
    return assertRpcResponse(method, response);
  }

  async probe(host, options = {}) {
    const startedAt = Date.now();
    const root = await this.get(host, "/shelly", options);
    const generation = Number(root.data && root.data.gen) >= 2 ? Number(root.data.gen) : 1;
    const device = generation >= 2
      ? await this.probeGen2(host, root, options)
      : await this.probeGen1(host, root, options);
    device.ip = host;
    device.reachable = true;
    device.lastSeen = iso();
    device.health.reachable = true;
    device.health.latencyMs = Math.round((Date.now() - startedAt) * 10) / 10;
    device.metadata = { ...(device.metadata || {}), transport: root.connection || null };
    return device;
  }

  async probeGen2(host, root, options) {
    const [infoResult, statusResult, configResult, methodsResult] = await Promise.allSettled([
      this.rpc(host, "Shelly.GetDeviceInfo", {}, options),
      this.rpc(host, "Shelly.GetStatus", {}, options),
      this.rpc(host, "Sys.GetConfig", {}, options),
      this.rpc(host, "Shelly.ListMethods", {}, options)
    ]);
    const info = infoResult.status === "fulfilled" ? infoResult.value.data : root.data;
    const status = statusResult.status === "fulfilled" ? statusResult.value.data : {};
    const config = configResult.status === "fulfilled" ? configResult.value.data : {};
    const methods = methodsResult.status === "fulfilled" ? normalizeMethods(methodsResult.value.data) : [];
    const type = inferType(status, info);
    return {
      id: stableDeviceId(info, host),
      name: normalizeDeviceName(info.name) || normalizeDeviceName(config.device && config.device.name),
      hostname: normalizeDeviceName(config.device && config.device.hostname),
      mac: normalizeMac(info.mac),
      generation: Number(info.gen || root.data.gen || 2),
      model: info.model || info.app || "Shelly Gen2+",
      application: info.app || null,
      profile: info.profile || null,
      type: type.primary,
      identification: {
        confidence: info.model && info.gen ? "high" : "medium",
        evidence: compact([info.model && "device-info.model", info.app && "device-info.app", info.profile && "device-info.profile", ...type.evidence])
      },
      firmware: {
        current: info.ver || info.fw_id || null,
        buildId: info.fw_id || null,
        available: firmwareAvailableGen2(status)
      },
      capabilities: { ...capabilitiesFromGen2(status), ...capabilitiesFromMethods(methods), methods },
      health: healthFromGen2(status, info),
      metadata: {
        authEnabled: Boolean(info.auth_en),
        configRevision: finite(status.sys && status.sys.cfg_rev)
      }
    };
  }

  async probeGen1(host, root, options) {
    const [settingsResult, statusResult] = await Promise.allSettled([
      this.get(host, "/settings", options),
      this.get(host, "/status", options)
    ]);
    const settings = settingsResult.status === "fulfilled" ? settingsResult.value.data : {};
    const status = statusResult.status === "fulfilled" ? statusResult.value.data : {};
    const code = root.data.type || settings.device && settings.device.type || "Shelly Gen1";
    const model = GEN1_MODELS[code] || settings.device && (settings.device.hostname || settings.device.type) || code;
    const type = inferType(status, { app: code });
    const currentFirmware = root.data.fw || settings.fw || status.update && status.update.old_version || null;
    return {
      id: stableDeviceId(root.data, host),
      name: normalizeDeviceName(settings.name),
      hostname: normalizeDeviceName(settings.device && settings.device.hostname),
      mac: normalizeMac(root.data.mac || settings.device && settings.device.mac),
      generation: 1,
      model,
      modelCode: code,
      application: code,
      profile: settings.mode || null,
      type: type.primary,
      identification: {
        confidence: root.data.type && root.data.mac ? "high" : "medium",
        evidence: compact([root.data.type && "shelly.type", root.data.mac && "shelly.mac", settings.mode && "settings.mode", ...type.evidence])
      },
      firmware: {
        current: currentFirmware,
        buildId: root.data.fw || null,
        available: firmwareAvailableGen1(status)
      },
      capabilities: capabilitiesFromGen1(status),
      health: healthFromGen1(status, currentFirmware),
      metadata: {
        authEnabled: Boolean(root.data.auth),
        configRevision: null
      }
    };
  }

  async checkForUpdate(device, options = {}) {
    if (device.generation >= 2) {
      const result = await this.rpc(device.ip, "Shelly.CheckForUpdate", {}, options);
      return { checkedAt: iso(), generation: device.generation, available: normalizeFirmwareAvailability(result.data) };
    }
    const check = await this.get(device.ip, "/ota/check", options);
    const status = await this.get(device.ip, "/status", options);
    return { checkedAt: iso(), generation: 1, response: check.data, available: normalizeFirmwareAvailability(firmwareAvailableGen1(status.data)) };
  }

  async updateFirmware(device, options = {}) {
    const stage = options.stage || "stable";
    if (device.generation >= 2) {
      const result = await this.rpc(device.ip, "Shelly.Update", { stage }, options);
      return { requestedAt: iso(), stage, response: result.data };
    }
    const result = await this.get(device.ip, "/ota?update=true", options);
    return { requestedAt: iso(), stage: "stable", response: result.data };
  }

  async reboot(device, options = {}) {
    const result = device.generation >= 2
      ? await this.rpc(device.ip, "Shelly.Reboot", {}, options)
      : await this.get(device.ip, "/reboot", options);
    return { requestedAt: iso(), response: result.data };
  }

  async systemStatus(device, options = {}) {
    return (await this.rpc(device.ip, "Sys.GetStatus", {}, { ...options, device })).data;
  }

  async listMethods(device, options = {}) {
    if (Number(device.generation) < 2) return [];
    const result = await this.rpc(device.ip, "Shelly.ListMethods", {}, { ...options, device });
    return normalizeMethods(result.data);
  }

  async createBackup(device, options = {}) {
    return (await this.rpc(device.ip, "Sys.CreateBackup", { encrypt: options.encrypt !== false }, { ...options, device })).data;
  }

  async downloadBackup(device, options = {}) {
    const chunkSize = Math.max(512, Math.min(32768, Number(options.chunkSize) || 8192));
    let offset = 0;
    const chunks = [];
    while (true) {
      throwIfAborted(options.signal);
      const result = await this.rpc(device.ip, "Sys.DownloadBackup", { offset, len: chunkSize }, { ...options, device });
      const data = Buffer.from(String(result.data && result.data.data || ""), "base64");
      if (!data.length && Number(result.data && result.data.left) > 0) throw Object.assign(new Error("Backup download made no progress"), { code: "ERR_BACKUP_DOWNLOAD_STALLED" });
      chunks.push(data);
      offset += data.length;
      if (typeof options.onChunk === "function") options.onChunk({ offset, left: Number(result.data && result.data.left) || 0 });
      if (!result.data || Number(result.data.left) <= 0) break;
    }
    return Buffer.concat(chunks);
  }

  async uploadBackup(device, buffer, options = {}) {
    const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    const chunkSize = Math.max(256, Math.min(4096, Number(options.chunkSize) || 1024));
    let manifest = null;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      throwIfAborted(options.signal);
      const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize));
      const final = offset + chunk.length >= bytes.length;
      const result = await this.rpc(device.ip, "Sys.UploadBackup", { offset, data: chunk.toString("base64"), final }, { ...options, device });
      if (final) manifest = result.data && result.data.manifest || null;
      if (typeof options.onChunk === "function") options.onChunk({ offset: offset + chunk.length, total: bytes.length, final });
    }
    return { manifest };
  }

  async restoreBackup(device, key, options = {}) {
    return (await this.rpc(device.ip, "Sys.RestoreBackup", key ? { key } : {}, { ...options, device })).data;
  }

  async turnOffOutputs(device, requestedOutputs, options = {}) {
    const available = Array.isArray(device.capabilities && device.capabilities.switches)
      ? device.capabilities.switches
      : [];
    const outputs = Array.isArray(requestedOutputs) && requestedOutputs.length
      ? requestedOutputs.map(Number).filter((id) => available.includes(id))
      : available;
    if (outputs.length === 0) {
      const error = new Error("No explicitly addressable switch output is available");
      error.code = "ERR_NO_SWITCH_OUTPUT";
      throw error;
    }
    const results = [];
    for (const id of outputs) {
      const response = device.generation >= 2
        ? await this.rpc(device.ip, "Switch.Set", { id, on: false }, options)
        : await this.get(device.ip, `/relay/${id}?turn=off`, options);
      results.push({ id, response: response.data });
    }
    return { requestedAt: iso(), action: "off", outputs: results, automaticReenable: false };
  }

  async waitReachable(device, options = {}) {
    const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 180000);
    const intervalMs = Math.max(500, Number(options.intervalMs) || 3000);
    const start = Date.now();
    let lastError;
    while (Date.now() - start < timeoutMs) {
      throwIfAborted(options.signal);
      try {
        return await this.probe(device.ip, { timeoutMs: Math.min(this.timeoutMs, intervalMs), signal: options.signal, device });
      } catch (error) {
        if (error && error.code === "ERR_ABORTED") throw error;
        lastError = error;
        await sleep(intervalMs, options.signal);
      }
    }
    const error = new Error(`Device ${device.id} did not become reachable within ${timeoutMs} ms`);
    error.code = "ERR_DEVICE_NOT_REACHABLE";
    error.cause = lastError;
    throw error;
  }
}

function assertRpcResponse(method, response) {
  if (response.data && response.data.error) {
    const error = new Error(response.data.error.message || `RPC ${method} failed`);
    error.code = `RPC_${response.data.error.code || "ERROR"}`;
    error.rpc = response.data.error;
    throw error;
  }
  return response;
}

const HTTPS_UNAVAILABLE_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "EPIPE",
  "ERR_SOCKET_CLOSED"
]);

function isHttpsUnavailableError(error) {
  if (!error || error.statusCode || error.code === "ERR_ABORTED") return false;
  if (HTTPS_UNAVAILABLE_CODES.has(String(error.code || "").toUpperCase())) return true;
  return error.cause && error.cause !== error ? isHttpsUnavailableError(error.cause) : false;
}

function normalizeMethods(value) {
  const source = Array.isArray(value) ? value : value && Array.isArray(value.methods) ? value.methods : [];
  return [...new Set(source.map((item) => typeof item === "string" ? item : item && (item.name || item.method)).filter(Boolean).map(String))].sort();
}

function capabilitiesFromMethods(methods) {
  const available = new Set(methods || []);
  const has = (name) => available.has(name);
  return {
    backup: has("Sys.CreateBackup") && has("Sys.DownloadBackup"),
    restore: has("Sys.UploadBackup") && has("Sys.RestoreBackup"),
    scripts: has("Script.List"),
    schedules: has("Schedule.List"),
    webhooks: has("Webhook.List"),
    kvs: has("KVS.GetMany") || has("KVS.Get")
  };
}

function stableDeviceId(info, host) {
  const value = info && (info.id || info.mac || info.device_id);
  return String(value || `ip-${host}`).toLowerCase().replace(/[^a-z0-9_.:-]/g, "-");
}

function normalizeMac(value) {
  if (!value) return null;
  const compacted = String(value).replace(/[^a-fA-F0-9]/g, "").toUpperCase();
  return compacted.length === 12 ? compacted.match(/.{2}/g).join(":") : String(value);
}

function compact(values) {
  return values.filter(Boolean);
}

function componentEntries(status) {
  return Object.entries(status || {}).filter(([key, value]) => key.includes(":") && value && typeof value === "object");
}

function inferType(status, info = {}) {
  const components = componentEntries(status).map(([key]) => key.split(":")[0]);
  const legacyKeys = ["relays", "rollers", "lights", "meters", "emeters", "thermostats", "temperature", "humidity"]
    .filter((key) => status && status[key] !== undefined);
  const evidence = [...new Set([...components, ...legacyKeys])];
  const preference = ["smoke", "thermostat", "cover", "switch", "light", "em", "temperature", "humidity", "input"];
  let primary = preference.find((name) => components.includes(name));
  if (!primary && status.relays) primary = "switch";
  if (!primary && status.rollers) primary = "cover";
  if (!primary && status.lights) primary = "light";
  if (!primary && status.emeters) primary = "energy-meter";
  if (!primary && (status.temperature || status.hum || status.humidity)) primary = "sensor";
  if (!primary) primary = String(info.profile || info.app || "device").toLowerCase();
  return { primary, evidence: evidence.map((name) => `status.${name}`) };
}

function capabilitiesFromGen2(status) {
  const capabilities = { components: [], switches: [], covers: [], lights: [], inputs: [], meters: [] };
  for (const [key] of componentEntries(status)) {
    const [type, rawId] = key.split(":");
    const id = Number(rawId);
    capabilities.components.push(key);
    if (type === "switch" && Number.isInteger(id)) capabilities.switches.push(id);
    if (type === "cover" && Number.isInteger(id)) capabilities.covers.push(id);
    if (type === "light" && Number.isInteger(id)) capabilities.lights.push(id);
    if (type === "input" && Number.isInteger(id)) capabilities.inputs.push(id);
    if (["em", "em1", "pm1"].includes(type) && Number.isInteger(id)) capabilities.meters.push(id);
  }
  return capabilities;
}

function capabilitiesFromGen1(status) {
  const indexes = (value) => Array.isArray(value) ? value.map((_, index) => index) : [];
  return {
    components: Object.keys(status || {}),
    switches: indexes(status.relays),
    covers: indexes(status.rollers),
    lights: indexes(status.lights),
    inputs: indexes(status.inputs),
    meters: indexes(status.meters || status.emeters)
  };
}

function firmwareAvailableGen2(status) {
  const updates = status && status.sys && status.sys.available_updates;
  return updates && typeof updates === "object" ? normalizeFirmwareAvailability(updates) : null;
}

function firmwareAvailableGen1(status) {
  const update = status && status.update;
  if (!update) return null;
  const hasUpdate = Boolean(update.has_update || update.new_version && update.new_version !== update.old_version);
  return normalizeFirmwareAvailability({
    has_update: hasUpdate,
    new_version: hasUpdate ? update.new_version : null,
    old_version: update.old_version,
    status: update.status
  });
}

function healthFromGen2(status, info) {
  const sys = status.sys || {};
  const wifi = status["wifi:0"] || {};
  const components = componentEntries(status).map(([, value]) => value);
  const temperatures = collectFields([sys, ...components], ["tC", "temperature.tC", "temp.tC", "temperature"]);
  const powers = collectFields(components, ["apower", "act_power", "total_act_power"]);
  const currents = collectFields(components, ["current"]);
  const voltages = collectFields(components, ["voltage"]);
  const energy = collectNestedEnergy(components);
  return {
    reachable: true,
    latencyMs: null,
    temperatureC: maximum(temperatures),
    overtemperature: findFault(components, "overtemp") || findBoolean(components, "overtemperature"),
    rssi: finite(wifi.rssi),
    uptimeSec: finite(sys.uptime),
    ramSize: finite(sys.ram_size),
    ramFree: finite(sys.ram_free),
    fsSize: finite(sys.fs_size),
    fsFree: finite(sys.fs_free),
    restartRequired: Boolean(sys.restart_required),
    powerW: sumOrNull(powers),
    currentA: sumOrNull(currents),
    voltageV: average(voltages),
    energyWh: sumOrNull(energy),
    firmwareCurrent: info.ver || info.fw_id || null,
    firmwareAvailable: firmwareAvailableGen2(status)
  };
}

function healthFromGen1(status, firmware) {
  const meters = [...(status.meters || []), ...(status.emeters || [])];
  const power = collectFields(meters, ["power", "total_power"]);
  const current = collectFields(meters, ["current"]);
  const voltage = collectFields(meters, ["voltage"]);
  const energy = collectFields(meters, ["total", "total_returned"]);
  return {
    reachable: true,
    latencyMs: null,
    temperatureC: maximum(collectFields([status], ["temperature", "tmp.tC"])),
    overtemperature: Boolean(status.overtemperature || findFault([status], "overtemp")),
    rssi: finite(status.wifi_sta && status.wifi_sta.rssi),
    uptimeSec: finite(status.uptime),
    ramSize: finite(status.ram_total),
    ramFree: finite(status.ram_free),
    fsSize: finite(status.fs_size),
    fsFree: finite(status.fs_free),
    restartRequired: false,
    powerW: sumOrNull(power),
    currentA: sumOrNull(current),
    voltageV: average(voltage),
    energyWh: sumOrNull(energy),
    firmwareCurrent: firmware,
    firmwareAvailable: firmwareAvailableGen1(status)
  };
}

function collectFields(objects, names) {
  const result = [];
  for (const object of objects) {
    for (const name of names) {
      const path = name.split(".");
      let value = object;
      for (const part of path) value = value && value[part];
      const number = finite(value);
      if (number !== null) result.push(number);
    }
  }
  return result;
}

function collectNestedEnergy(components) {
  const result = [];
  for (const component of components) {
    for (const key of ["aenergy", "ret_aenergy"]) {
      const value = finite(component[key] && component[key].total);
      if (value !== null) result.push(value);
    }
  }
  return result;
}

function findFault(objects, fragment) {
  return objects.some((object) => Array.isArray(object.errors) && object.errors.some((value) => String(value).toLowerCase().includes(fragment)));
}

function findBoolean(objects, key) {
  return objects.some((object) => object && object[key] === true);
}

function sumOrNull(values) {
  return values.length ? values.reduce((total, value) => total + value, 0) : null;
}

function average(values) {
  return values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;
}

function maximum(values) {
  return values.length ? Math.max(...values) : null;
}

module.exports = {
  GEN1_MODELS,
  ShellyClient,
  capabilitiesFromGen1,
  capabilitiesFromGen2,
  capabilitiesFromMethods,
  firmwareAvailableGen1,
  firmwareAvailableGen2,
  healthFromGen1,
  healthFromGen2,
  inferType,
  isHttpsUnavailableError,
  normalizeMac,
  normalizeMethods,
  stableDeviceId
};
