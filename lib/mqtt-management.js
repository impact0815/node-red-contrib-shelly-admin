"use strict";

/** MQTT fleet standardization: Gen2+ RPC, selected Gen1 HTTP. No secrets persisted/returned. */
const crypto = require("node:crypto");
const { sleep } = require("./util");
const { isTrustedBroker } = require("./mqtt-broker-trust");

const FIELDS = Object.freeze(["enable", "server", "topic_prefix", "client_id", "enable_control", "enable_rpc", "rpc_ntf", "status_ntf"]);
const BOOLEAN = new Set(["enable", "enable_control", "enable_rpc", "rpc_ntf", "status_ntf"]);
const PRESETS = Object.freeze({
  standard: { enable: true, enable_control: true, enable_rpc: true, rpc_ntf: false, status_ntf: true },
  monitoring: { enable: true, enable_control: false, enable_rpc: false, rpc_ntf: false, status_ntf: true }
});
// Restricted to known Gen1 product codes with common /settings MQTT fields.
// Unknown variants remain visible for diagnosis but never become write targets.
const GEN1_MODELS = new Set(["SHSW-1", "SHSW-PM", "SHSW-21", "SHSW-25", "SHSW-L", "SHPLG-1", "SHPLG-S", "SHDM-1", "SHDM-2", "SHRGBW2", "SHBLB-1", "SHBDUO-1"]);
const GEN1_FIELDS = Object.freeze(["enable", "server", "client_id"]);
const ERROR = (code, message, issue) => Object.assign(new Error(message), { code, ...(issue ? { issue } : {}) });
function isGen1(device) { return !!device && (device.generation === 1 || device.generation === "1"); }
function isGen1ModelSupported(device) { return isGen1(device) && GEN1_MODELS.has(String(device.modelCode || "").toUpperCase()); }
function supportedGeneration(device) {
  // Only inventory-confirmed Gen2/3/4 implement the RPC API used here.
  return !!device && (typeof device.generation === "number" && [2, 3, 4].includes(device.generation) ||
    typeof device.generation === "string" && /^[234]$/.test(device.generation));
}
function allowedGeneration(device) { return supportedGeneration(device) || isGen1(device); }
function parseJson(value) {
  if (!value) return {};
  try { const parsed = typeof value === "string" ? JSON.parse(value) : value; return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}; }
  catch { throw ERROR("ERR_MQTT_PROFILE", "Invalid MQTT settings JSON."); }
}
function normalizeSlug(value) {
  return String(value || "").replace(/ß/g, "ss").replace(/ẞ/g, "ss").replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/Ä/g, "Ae").replace(/Ö/g, "Oe").replace(/Ü/g, "Ue").normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}
// Name and transport identity are distinct. Prefer the live Shelly-configured
// name; local display names are only a fallback, never the canonical identity.
function nameFor(device) {
  const id = String(device.id || "");
  for (const [field, candidate] of [["configuredName", device.configuredName], ["name", device.name],
    ["displayName", device.displayName], ["shortName", device.shortName], ["hostname", device.hostname]]) {
    const text = String(candidate || "").trim();
    const slug = normalizeSlug(text);
    if (!slug || slug === normalizeSlug(id) || slug === `ip-${normalizeSlug(device.ip)}` ||
        /^(?:unknown|unbekannt|device|geraet|shelly)$/.test(slug) ||
        /^(?:shelly(?:plus|pro|pm|1|2|3|4)?|bkw|device)-?[0-9a-f]{8,}$/.test(slug) ||
        (id && slug.endsWith(`-${normalizeSlug(id)}`))) continue;
    return { slug, source: field, fallback: false };
  }
  return { slug: normalizeSlug(safeId(device.id)), source: "id", fallback: true };
}
function sameNamedPrefix(actual, generated) {
  // Only preserve an existing spelling when its complete normalized path is
  // the same as the named target. MQTT topics are case-sensitive; preserving
  // actual bytes avoids silently migrating subscribers to a new topic.
  return typeof actual === "string" && actual.split("/").length === generated.split("/").length &&
    actual.split("/").every((part, index) => normalizeSlug(part) === normalizeSlug(generated.split("/")[index]));
}
function possiblySameBroker(actual, desired) {
  if (typeof actual !== "string" || typeof desired !== "string" || actual === desired) return false;
  const a = actual.match(/^([^:]+):([0-9]+)$/); const b = desired.match(/^([^:]+):([0-9]+)$/);
  if (!a || !b || a[2] !== b[2]) return false;
  const ipv4 = (host) => /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host);
  return ipv4(a[1]) !== ipv4(b[1]); // potential alias, never asserted equal
}
function safeId(value) {
  const id = String(value || "");
  if (!id || id.length > 120 || /[\x00-\x20\x7f# +%?$]/.test(id)) throw ERROR("ERR_MQTT_DEVICE_ID", "Invalid stable device ID.");
  return id;
}
function hostPort(server, port) {
  const hostname = String(server || "").trim();
  if (!hostname) return null;
  // Accept host or IP, no URL schemes, credentials, embedded port, path or control bytes.
  if (!/^(?:[a-z0-9][a-z0-9.-]*|\[[a-f0-9:]+\])$/i.test(hostname) || hostname.length > 253) throw ERROR("ERR_MQTT_SERVER", "Enter a hostname or IP without port or URL scheme.", { field: "host", reason: "invalid-host", scope: "global" });
  const number = Number(port);
  if (!Number.isInteger(number) || number < 1 || number > 65535) throw ERROR("ERR_MQTT_PORT", "MQTT port must be between 1 and 65535.", { field: "port", reason: "invalid-port", scope: "global" });
  return `${hostname}:${number}`;
}
function validatePrefix(prefix) {
  if (typeof prefix !== "string" || !prefix || prefix.length > 300 || /^[\$]/.test(prefix) || /[#+%?\x00-\x1f\x7f]/.test(prefix) || prefix.split("/").some((part) => !part)) throw ERROR("ERR_MQTT_PREFIX", "MQTT topic prefix is invalid or unsafe.");
  return prefix;
}
function validateValue(field, value) {
  if (!FIELDS.includes(field)) throw ERROR("ERR_MQTT_FIELD", "Unknown or experimental MQTT field.");
  if (BOOLEAN.has(field)) {
    if (typeof value !== "boolean") throw ERROR("ERR_MQTT_VALUE", `Expected boolean: ${field}`);
    return value;
  }
  if (field === "topic_prefix") return validatePrefix(value);
  if (field === "client_id") return safeId(value);
  if (field === "server") {
    if (typeof value !== "string" || !value || !/^(?:[a-z0-9][a-z0-9.-]*|\[[a-f0-9:]+\]):([0-9]{1,5})$/i.test(value)) throw ERROR("ERR_MQTT_SERVER", "Expected host:port.", { field: "server", reason: "invalid-server-format", scope: "device" });
    const last = value.lastIndexOf(":");
    return hostPort(value.slice(0, last), value.slice(last + 1));
  }
}
function profile(raw) {
  const source = parseJson(raw);
  if (Object.keys(source).some((key) => !["preset", "syntax", "base", "host", "port", "values", "customPrefix", "source"].includes(key))) throw ERROR("ERR_MQTT_PROFILE", "Unsupported or sensitive MQTT profile property.");
  const preset = source.preset || "standard";
  if (!["standard", "monitoring", "custom"].includes(preset)) throw ERROR("ERR_MQTT_PRESET", "Unknown MQTT preset.");
  const syntax = source.syntax || "name";
  if (!["name", "id", "floor-name", "id-only", "custom"].includes(syntax)) throw ERROR("ERR_MQTT_SYNTAX", "Unknown MQTT prefix syntax.");
  const base = source.base === undefined ? "shellies" : String(source.base).replace(/\/+$/, "");
  if (syntax !== "id-only") validatePrefix(base);
  const server = hostPort(source.host, source.port === undefined ? 1883 : source.port);
  const userValues = parseJson(source.values);
  const values = preset === "monitoring" ? { ...PRESETS.monitoring } : { ...PRESETS.standard, ...userValues };
  for (const [key, value] of Object.entries(values)) validateValue(key, value);
  // Generated identity and selected broker always own these keys, never user-entered raw values.
  for (const key of ["topic_prefix", "client_id", "server"]) delete values[key];
  return { preset, syntax, base, server, values, customPrefix: source.customPrefix || "", source: source.source === "node-red" ? "node-red" : "manual" };
}
function prefixFor(device, config) {
  const id = safeId(device.id);
  const name = nameFor(device).slug;
  const floor = normalizeSlug(device.floor) || "unknown";
  switch (config.syntax) {
    case "id-only": return validatePrefix(id);
    case "id": return validatePrefix(`${config.base}/${id}`);
    case "floor-name": return validatePrefix(`${config.base}/${floor}/${name}`);
    case "custom": return validatePrefix(String(config.customPrefix || "").replace(/\{deviceName\}/g, name).replace(/\{deviceId\}/g, id).replace(/\{floor\}/g, floor));
    default: return validatePrefix(`${config.base}/${name}`);
  }
}
function resolveFleet(devices, globalRaw, overridesRaw) {
  const global = profile(globalRaw);
  const overrides = parseJson(overridesRaw);
  const rows = (devices || []).map((device) => {
    const id = safeId(device.id);
    const entry = overrides[id] || {};
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw ERROR("ERR_MQTT_OVERRIDE", "Invalid device MQTT override.");
    const origins = {};
    const values = { ...global.values };
    for (const key of Object.keys(values)) origins[key] = "global";
    if (global.server) { values.server = global.server; origins.server = global.source === "node-red" ? "node-red/global" : "global"; }
    values.client_id = id; origins.client_id = "stable-id";
    values.topic_prefix = prefixFor(device, global); origins.topic_prefix = nameFor(device).fallback ? "id-fallback" : "automatic";
    // Explicit per-field overrides win. Empty or unsupported values are rejected.
    for (const [key, value] of Object.entries(entry)) {
      if (isGen1(device) && !GEN1_FIELDS.includes(key)) {
        // Older saved Gen2-only overrides are safely ignored on Gen1, never
        // converted to an arbitrary Gen1 HTTP query parameter.
        if (!FIELDS.includes(key)) throw ERROR("ERR_MQTT_FIELD", "Unknown Gen1 MQTT override.");
        continue;
      }
      try { values[key] = validateValue(key, value); origins[key] = "device"; }
      catch (error) { if (error.issue) error.issue = { ...error.issue, scope: "device", deviceId: id }; throw error; }
    }
    if (isGen1(device)) {
      // Gen1 HTTP /settings has no Gen2 RPC/control/notification switches.
      // Its MQTT client ID is also the natural topic identity; do not try to
      // write a Gen2 topic_prefix to a Gen1 endpoint.
      for (const key of Object.keys(values)) if (!GEN1_FIELDS.includes(key)) { delete values[key]; delete origins[key]; }
    }
    if (values.enable && !values.server) throw ERROR("ERR_MQTT_SERVER", "MQTT server is required when MQTT is enabled.", { field: "host", reason: "missing-server", scope: "global", deviceId: id });
    return { id, device, desired: values, origins, nameResolution: nameFor(device) };
  });
  // The same human name can appear more than once. Deterministic stable-ID suffix,
  // not inventory order, prevents collision while preserving the readable stem.
  const counts = new Map();
  for (const row of rows) if (row.desired.topic_prefix) counts.set(row.desired.topic_prefix, (counts.get(row.desired.topic_prefix) || 0) + 1);
  for (const row of rows) {
    if (row.desired.topic_prefix && counts.get(row.desired.topic_prefix) > 1 && row.origins.topic_prefix !== "device") {
      row.desired.topic_prefix = validatePrefix(`${row.desired.topic_prefix}-${normalizeSlug(row.id)}`);
      row.origins.topic_prefix = "automatic-unique";
    }
  }
  const seenPrefix = new Set(); const seenClient = new Set();
  for (const row of rows) {
    if (row.desired.topic_prefix && seenPrefix.has(row.desired.topic_prefix) || seenClient.has(row.desired.client_id)) throw ERROR("ERR_MQTT_COLLISION", "Duplicate MQTT prefix or client ID; adjust device overrides.");
    if (row.desired.topic_prefix) seenPrefix.add(row.desired.topic_prefix);
    seenClient.add(row.desired.client_id);
  }
  return rows;
}
function visibleConfig(config) {
  const data = {};
  for (const key of FIELDS) if (Object.prototype.hasOwnProperty.call(config || {}, key)) data[key] = config[key];
  // No user/password/ssl_ca/cert/tls material in preview, saved snapshots, or logs.
  return data;
}
function diff(current, desired) {
  const differences = {};
  for (const [key, value] of Object.entries(desired)) if (current[key] !== value) differences[key] = { current: current[key] ?? null, desired: value };
  return differences;
}
function token(rows) { return crypto.createHash("sha256").update(JSON.stringify(rows)).digest("hex"); }
function extract(response) { return response && response.data !== undefined ? response.data : response; }
async function readDevice(client, device) {
  if (isGen1ModelSupported(device)) return readGen1(client, device);
  if (!supportedGeneration(device)) throw ERROR("ERR_MQTT_UNSUPPORTED_GENERATION", "Unsupported or unknown MQTT generation/model.");
  // An unavailable MQTT.GetStatus must not erase a successful MQTT.GetConfig.
  // Still fail closed for writes, because broker verification is incomplete.
  const config = await client.rpc(device.ip, "MQTT.GetConfig");
  const received = extract(config);
  let connected = null; let statusError = null;
  try {
    const status = extract(await client.rpc(device.ip, "MQTT.GetStatus"));
    connected = status && typeof status.connected === "boolean" ? status.connected : null;
    if (connected === null) statusError = "ERR_MQTT_STATUS";
  } catch (error) { statusError = error.code || "ERR_MQTT_STATUS"; }
  let configuredName = null;
  // The inventory may predate a name change. Failure of either auxiliary
  // read must never hide the already successful MQTT.GetConfig response.
  // Live Sys.GetConfig has precedence over inventory and local display names.
  // A stale inventory must not redefine the user's deployed topic identity.
  try {
    const sys = extract(await client.rpc(device.ip, "Sys.GetConfig"));
    configuredName = sys && sys.device && sys.device.name || null;
  } catch (_error) { /* inventory remains available */ }
  if (!configuredName) try {
    const info = extract(await client.rpc(device.ip, "Shelly.GetDeviceInfo"));
    configuredName = info && info.name || null;
  } catch (_error) { /* inventory remains available */ }
  return { actual: visibleConfig(received), connected, statusError, configuredName };
}
function gen1Identity(info, device) {
  if (!info || typeof info !== "object" || Number(info.gen || 1) !== 1) return false;
  if (String(info.type || "").toUpperCase() !== String(device.modelCode || "").toUpperCase()) return false;
  const normalized = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const id = normalized(info.id || info.mac || info.device_id);
  // Refuse IP-derived inventory identities: they cannot authenticate a unit.
  return !!id && !String(device.id).startsWith("ip-") && id === normalized(device.id);
}
async function readGen1(client, device) {
  // Authenticated device-client transport is shared with Discovery/Auth; no
  // unauthenticated fetch or request body with secrets is introduced here.
  const identity = extract(await client.get(device.ip, "/shelly"));
  if (!gen1Identity(identity, device)) throw ERROR("ERR_MQTT_TARGET_CHANGED", "Gen1 device identity or generation changed.");
  const settings = extract(await client.get(device.ip, "/settings"));
  if (!settings || !settings.mqtt || typeof settings.mqtt.enable !== "boolean" || typeof settings.mqtt.server !== "string" || !settings.mqtt.server || typeof settings.mqtt.id !== "string" || !settings.mqtt.id) throw ERROR("ERR_MQTT_GEN1_SETTINGS", "Gen1 MQTT settings unavailable.");
  const mqtt = settings.mqtt;
  const actual = visibleConfig({ enable: mqtt.enable, ...(typeof mqtt.server === "string" ? { server: mqtt.server } : {}), ...(typeof mqtt.id === "string" && mqtt.id ? { client_id: mqtt.id } : {}) });
  let connected = null; let statusError = null;
  try {
    const status = extract(await client.get(device.ip, "/status"));
    connected = status && status.mqtt && typeof status.mqtt.connected === "boolean" ? status.mqtt.connected : null;
    if (connected === null) statusError = "ERR_MQTT_STATUS";
  } catch (error) { statusError = error.code || "ERR_MQTT_STATUS"; }
  return { actual, connected, statusError, configuredName: settings.name || null };
}
function gen1Query(changes) {
  const mapped = { enable: "mqtt_enable", server: "mqtt_server", client_id: "mqtt_id" };
  const query = new URLSearchParams();
  for (const [field, value] of Object.entries(changes)) {
    if (!mapped[field]) throw ERROR("ERR_MQTT_GEN1_FIELD", "Unsupported Gen1 MQTT field.");
    validateValue(field, value);
    query.set(mapped[field], typeof value === "boolean" ? String(value) : value);
  }
  return `/settings?${query}`;
}
class MqttManagement {
  constructor(runtime, options = {}) { this.runtime = runtime; this.pending = null; this.wait = options.wait || sleep; }
  devices(ids) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 200 || ids.some((id) => typeof id !== "string")) throw ERROR("ERR_MQTT_SELECTION", "Select 1–200 inventory devices explicitly.");
    if (new Set(ids).size !== ids.length) throw ERROR("ERR_MQTT_SELECTION", "Duplicate devices selected.");
    return ids.map((id) => {
      const device = this.runtime.inventory.get(id);
      if (!device || device.id !== id) throw ERROR("ERR_MQTT_SELECTION", "Unrecognized stable device ID.");
      if (!allowedGeneration(device)) throw ERROR("ERR_MQTT_UNSUPPORTED_GENERATION", "Only inventory-confirmed Gen1–Gen4 devices can be selected for MQTT management.");
      return device;
    });
  }
  async preview(ids, options = {}) {
    // A new read always revokes the preceding one-time write authorization.
    this.pending = null;
    const devices = this.devices(ids);
    // Read actual values first: the configured Shelly name is part of device
    // configuration and is more authoritative than a stale inventory label.
    // Independent read errors do not prevent the other devices being shown.
    const observations = new Map();
    for (const device of devices) {
      if (!device.ip || isGen1(device) && !isGen1ModelSupported(device)) continue;
      try { observations.set(device.id, { observed: await readDevice(this.runtime.client, device) }); }
      catch (error) { observations.set(device.id, { error: error.code || "ERR_MQTT_READ" }); }
    }
    const enriched = (device) => {
      const observed = observations.get(device.id)?.observed;
      const mqttId = observed?.actual?.client_id;
      const mqttPrefix = observed?.actual?.topic_prefix;
      // Recover an existing identity when live name reads fail and inventory
      // only knows a generic/short name. Require matching MQTT ID and final
      // topic segment; never treat a technical or unrelated prefix as a name.
      const suffix = typeof mqttPrefix === "string" ? mqttPrefix.split("/").pop() : null;
      const recovered = !observed?.configuredName && suffix && mqttId && normalizeSlug(suffix) === normalizeSlug(mqttId)
        && !/^[0-9a-f]{8,}$/i.test(suffix) && !/^(?:bkw|shelly|device)-[0-9a-f]{8,}$/i.test(suffix)
        ? suffix : null;
      return { ...device, configuredName: observed?.configuredName || recovered || null };
    };
    let desired = new Map(); let desiredError = null; let desiredIssue = null;
    try {
      let resolved;
      try { resolved = resolveFleet(this.runtime.inventory.list().filter((item) => supportedGeneration(item) || isGen1ModelSupported(item)).map(enriched), this.runtime.mqttGlobal, this.runtime.mqttOverrides); }
      catch (_unrelated) { resolved = resolveFleet(devices.map(enriched), this.runtime.mqttGlobal, this.runtime.mqttOverrides); }
      desired = new Map(resolved.map((row) => [row.id, row]));
    } catch (error) {
      desiredError = error.code || "ERR_MQTT_PROFILE";
      if (error.issue && ["missing-server", "invalid-host", "invalid-server-format", "invalid-port"].includes(error.issue.reason)) {
        desiredIssue = Object.fromEntries(Object.entries(error.issue).filter(([key]) => ["field", "reason", "scope", "deviceId"].includes(key)));
      }
    }
    let overrides = {};
    try { overrides = parseJson(this.runtime.mqttOverrides); }
    catch (_error) { /* invalid target is already represented by desiredError */ }
    const rows = [];
    for (const device of devices) {
      const row = desired.get(device.id);
      if (!device.ip || isGen1(device) && !isGen1ModelSupported(device)) {
        rows.push({ id: device.id, supported: false, state: "unsupported", generation: device.generation, reason: isGen1(device) ? "ERR_MQTT_GEN1_MODEL_UNSUPPORTED" : "ERR_MQTT_NO_ADDRESS" }); continue;
      }
      const reading = observations.get(device.id);
      if (!reading || reading.error) {
        rows.push({ id: device.id, ip: device.ip, supported: true, state: "read-error", error: reading?.error || "ERR_MQTT_READ" }); continue;
      }
      const observed = reading.observed;
      let cautions = [];
      if (row) {
        const manual = overrides[device.id] || {};
        // An existing MQTT client ID is an operational identity, not a name
        // template. Never replace it by the inventory ID without an explicit
        // per-device override. Gen1's mqtt_id remains its topic suffix.
        if (!Object.prototype.hasOwnProperty.call(manual, "client_id") && typeof observed.actual.client_id === "string" && observed.actual.client_id) {
          row.desired.client_id = observed.actual.client_id;
          row.origins.client_id = "existing";
        }
        if (!isGen1(device) && !Object.prototype.hasOwnProperty.call(manual, "topic_prefix") &&
            sameNamedPrefix(observed.actual.topic_prefix, row.desired.topic_prefix)) {
          row.desired.topic_prefix = observed.actual.topic_prefix;
          row.origins.topic_prefix = "existing";
        }
        if (!isGen1(device) && row.nameResolution.fallback) cautions.push("name-id-fallback");
        if (possiblySameBroker(observed.actual.server, row.desired.server)) cautions.push("broker-alias-unverified");
      }
      const changes = row ? diff(observed.actual, row.desired) : null;
      const shared = { id: device.id, ip: device.ip, generation: device.generation, supported: true,
        actual: observed.actual, connected: observed.connected,
        ...(row ? { desired: row.desired, origins: row.origins, nameResolution: row.nameResolution, configuredName: enriched(device).configuredName, liveConfiguredName: observed.configuredName || null, cautions, changes } : {}) };
      if (!row || observed.statusError) {
        rows.push({ ...shared, state: observed.statusError ? "status-unavailable" : "actual-only",
          ...(observed.statusError ? { error: observed.statusError } : {}) });
        continue;
      }
      rows.push({ ...shared, state: Object.keys(changes).length ? "different" : row.desired.enable && observed.connected === false ? "broker-disconnected" : "synchronized",
        restartMayBeRequired: Object.keys(changes).length > 0 });
    }
    // Only an entirely readable, supported, validated selection may issue a
    // write token; the UI must never offer Apply for a partial/error result.
    const canApply = options.readOnly !== true && !desiredError && rows.length > 0 && rows.every((row) =>
      row.supported && ["different", "broker-disconnected", "synchronized"].includes(row.state) &&
      !(row.cautions || []).includes("name-id-fallback"));
    // Broker trust is required only where this preview would point a device at
    // a broker: switching MQTT on, or changing the server. `changes` holds
    // { current, desired } objects, so the enable check must look at the
    // desired value. Rows without a desired target (actual-only, unsupported)
    // are already blocked by canApply and must not be reported as a trust issue.
    const trustAllowed = rows.every((row) => {
      if (!row.supported || !row.desired) return true;
      const changes = row.changes || {};
      const enabling = Object.prototype.hasOwnProperty.call(changes, "enable") && row.desired.enable === true;
      const sensitive = enabling || Object.prototype.hasOwnProperty.call(changes, "server");
      return !sensitive || isTrustedBroker(row.desired.server, this.runtime.mqttTrustedBrokers);
    });
    const blockedReasons = [];
    if (options.readOnly === true) blockedReasons.push("read-only-request");
    if (desiredError) blockedReasons.push("desired-configuration-invalid");
    if (!rows.length) blockedReasons.push("no-devices");
    for (const row of rows) {
      if (!row.supported) blockedReasons.push("unsupported-generation");
      if (!["different", "broker-disconnected", "synchronized"].includes(row.state)) blockedReasons.push("device-state-unavailable");
      if ((row.cautions || []).includes("name-id-fallback")) blockedReasons.push("device-name-fallback");
    }
    if (!trustAllowed) blockedReasons.push("broker-not-trusted");
    const authorized = canApply && trustAllowed;
    const fingerprint = authorized ? token(rows) : null;
    this.pending = authorized ? { fingerprint, ids: ids.slice(), rows, expires: Date.now() + 5 * 60000 } : null;
    // Expose only availability/provenance, not broker credentials or hostnames.
    // These fields describe DEPLOYED runtime settings, not the unsaved editor.
    let deployed = { globalBrokerConfigured: false, source: "manual" };
    try {
      const saved = profile(this.runtime.mqttGlobal);
      deployed = { globalBrokerConfigured: Boolean(saved.server), source: saved.source };
    } catch (_error) { /* desiredError already records invalid saved configuration */ }
    try {
      const savedOverrides = parseJson(this.runtime.mqttOverrides);
      deployed.selectedServerOverrides = Object.fromEntries(ids.map((id) => [id, typeof (savedOverrides[id] || {}).server === "string" && Boolean(savedOverrides[id].server)]));
    } catch (_error) { deployed.selectedServerOverrides = {}; }
    return { schema: "shelly-admin.mqtt-preview/1", timestamp: new Date().toISOString(), fingerprint, canApply: authorized, desiredError, desiredIssue, deployed, expiresInSeconds: authorized ? 300 : 0, brokerTrustRequired: !trustAllowed, blockedReasons: [...new Set(blockedReasons)], rows, previewOnly: true, experimental: ["user", "password", "ssl_ca", "use_client_cert"] };
  }
  async apply({ ids, fingerprint, confirm, confirmReboot, confirmBrokerChange }) {
    if (confirm !== true) throw ERROR("ERR_MQTT_CONFIRM", "A separate write confirmation is required.");
    if (!this.pending || this.pending.expires < Date.now() || fingerprint !== this.pending.fingerprint || JSON.stringify(ids) !== JSON.stringify(this.pending.ids)) throw ERROR("ERR_MQTT_STALE", "Preview expired or no longer matches selection. Read again.");
    // A changed or manipulated inventory generation must fail before device RPC.
    this.devices(ids);
    const plan = this.pending; this.pending = null; // single-use, even on error
    if (plan.rows.some((row) => row.changes && Object.prototype.hasOwnProperty.call(row.changes, "server")) && confirmBrokerChange !== true) {
      throw ERROR("ERR_MQTT_BROKER_CHANGE_CONFIRM", "Confirm the broker change separately. Different hostnames are not assumed equivalent.");
    }
    const coordinator = this.runtime.operationCoordinator;
    const gate = coordinator.begin("mqtt", { action: "apply", devices: ids.length });
    const rows = [];
    try {
      for (const entry of plan.rows) {
        const device = this.runtime.inventory.get(entry.id);
        if (!entry.supported || entry.state === "read-error") { rows.push({ id: entry.id, state: entry.state }); continue; }
        if (!device || !allowedGeneration(device) || isGen1(device) && !isGen1ModelSupported(device) || device.ip !== entry.ip || Number(device.generation) !== Number(entry.generation)) { rows.push({ id: entry.id, state: "error", code: "ERR_MQTT_TARGET_CHANGED" }); continue; }
        if (!Object.keys(entry.changes).length) { rows.push({ id: entry.id, state: entry.state, connected: entry.connected }); continue; }
        try {
          // Fresh read closes TOCTOU after the preview; never apply to a changed device/IP.
          const before = await readDevice(this.runtime.client, device);
          if (before.statusError || before.connected === null) throw ERROR("ERR_MQTT_STATUS", "Cannot verify MQTT broker status before writing.");
          if ((before.configuredName || null) !== (entry.liveConfiguredName || null)) throw ERROR("ERR_MQTT_STALE", "Configured device name changed since preview.");
          if (JSON.stringify(before.actual) !== JSON.stringify(entry.actual)) throw ERROR("ERR_MQTT_STALE", "Device configuration changed since preview.");
          const changed = Object.fromEntries(Object.keys(entry.changes).map((key) => [key, entry.desired[key]]));
          // Mandatory server-side check, repeated at apply time. Editor-only checks
          // can be bypassed, and trust can be revoked after a preview.
          if (changed.enable === true || Object.prototype.hasOwnProperty.call(changed, "server")) {
            if (!isTrustedBroker(entry.desired.server, this.runtime.mqttTrustedBrokers)) {
              throw ERROR("ERR_MQTT_BROKER_NOT_TRUSTED", "Approve the MQTT broker in Trusted Brokers and deploy before writing.");
            }
          }
          let written;
          if (isGen1(device)) {
            // /settings is a GET-style Gen1 configuration endpoint. Verify the
            // inventory identity again immediately before its mutating request.
            const identity = extract(await this.runtime.client.get(device.ip, "/shelly"));
            if (!gen1Identity(identity, device)) throw ERROR("ERR_MQTT_TARGET_CHANGED", "Gen1 identity changed before write.");
            written = extract(await this.runtime.client.get(device.ip, gen1Query(changed), { maxRetries: 0 }));
          } else written = extract(await this.runtime.client.rpcPost(device.ip, "MQTT.SetConfig", { config: changed }, { maxRetries: 0 }));
          const restartRequired = written && (written.restart_required === true || written.restartRequired === true);
          if (restartRequired && confirmReboot !== true) { rows.push({ id: entry.id, state: "restart-required", changes: Object.keys(changed), previous: entry.actual }); continue; }
          if (restartRequired) {
            await this.runtime.client.reboot(device);
            // Boot can take time; retry read only. Never resend SetConfig.
            let awake = false;
            for (let attempt = 0; attempt < 12; attempt++) {
              await this.wait(2500);
              try { await readDevice(this.runtime.client, device); awake = true; break; } catch (_error) { /* restarting */ }
            }
            if (!awake) { rows.push({ id: entry.id, state: "verification-pending", reason: "device-unreachable-after-reboot" }); continue; }
          }
          const after = await readDevice(this.runtime.client, device);
          const mismatch = diff(after.actual, entry.desired);
          rows.push({ id: entry.id, state: Object.keys(mismatch).length ? "drift" : after.statusError ? "verification-pending" : entry.desired.enable && !after.connected ? "broker-disconnected" : "verified", connected: after.connected, ...(after.statusError ? { code: after.statusError } : {}), mismatchedFields: Object.keys(mismatch), previous: entry.actual });
        } catch (error) { rows.push({ id: entry.id, state: "error", code: error.code || "ERR_MQTT_WRITE" }); }
      }
    } finally { coordinator.end("mqtt", gate); }
    return { schema: "shelly-admin.mqtt-apply/1", timestamp: new Date().toISOString(), rows, previewFingerprint: fingerprint };
  }
}
module.exports = { FIELDS, PRESETS, GEN1_FIELDS, hostPort, normalizeSlug, nameFor, sameNamedPrefix, possiblySameBroker, profile, prefixFor, resolveFleet, visibleConfig, diff, supportedGeneration, isGen1, isGen1ModelSupported, gen1Query, MqttManagement };
