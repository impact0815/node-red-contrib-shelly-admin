"use strict";

const crypto = require("node:crypto");
const { iso } = require("./util");

class ConfigurationRepository {
  constructor(state, options = {}) {
    this.maxSnapshots = Math.max(2, Math.min(100, Number(options.maxSnapshots) || 20));
    this.state = normalizeState(state);
  }

  import(state) { this.state = normalizeState(state); return true; }
  export() { return JSON.parse(JSON.stringify(this.state)); }

  record(deviceId, snapshot, options = {}) {
    const id = String(deviceId);
    const entry = this.state.devices[id] || { snapshots: [], baselineId: null, activeDrift: null };
    entry.snapshots.push(snapshot);
    entry.snapshots = entry.snapshots.slice(-this.maxSnapshots);
    if (options.setBaseline || !entry.baselineId) entry.baselineId = snapshot.id;
    this.state.devices[id] = entry;
    this.state.updatedAt = iso();
    return snapshot;
  }

  latest(deviceId) {
    const entry = this.state.devices[String(deviceId)];
    return entry && entry.snapshots.at(-1) || null;
  }

  baseline(deviceId) {
    const entry = this.state.devices[String(deviceId)];
    return entry && (entry.snapshots.find((item) => item.id === entry.baselineId) || entry.snapshots[0]) || null;
  }

  setBaseline(deviceId, snapshotId) {
    const entry = this.state.devices[String(deviceId)];
    if (!entry) return false;
    const snapshot = snapshotId ? entry.snapshots.find((item) => item.id === snapshotId) : entry.snapshots.at(-1);
    if (!snapshot) return false;
    entry.baselineId = snapshot.id;
    entry.activeDrift = null;
    this.state.updatedAt = iso();
    return true;
  }

  updateDrift(deviceId, drift) {
    const id = String(deviceId);
    const entry = this.state.devices[id] || { snapshots: [], baselineId: null, activeDrift: null };
    const previous = entry.activeDrift;
    const timestamp = iso();
    let lifecycle;
    if (drift.present && !previous) lifecycle = "opened";
    else if (drift.present) lifecycle = previous.fingerprint === drift.fingerprint ? "present" : "updated";
    else if (previous) lifecycle = "resolved";
    else lifecycle = "none";
    if (drift.present) entry.activeDrift = { fingerprint: drift.fingerprint, openedAt: previous && previous.openedAt || timestamp, updatedAt: timestamp, count: drift.changes.length };
    else entry.activeDrift = null;
    this.state.devices[id] = entry;
    this.state.updatedAt = timestamp;
    return { lifecycle, previous, current: entry.activeDrift };
  }

  remove(deviceId) { delete this.state.devices[String(deviceId)]; }
}

class ConfigurationService {
  constructor(client, repository, options = {}) {
    this.client = client;
    this.repository = repository;
    this.desiredState = parseObject(options.desiredState);
  }

  async capture(device, options = {}) {
    if (Number(device.generation) < 2) throw Object.assign(new Error("Configuration snapshots require a Gen2+ RPC device"), { code: "ERR_CONFIG_SNAPSHOT_UNSUPPORTED" });
    const methods = new Set(device.capabilities && device.capabilities.methods && device.capabilities.methods.length
      ? device.capabilities.methods
      : await this.client.listMethods(device, options).catch(() => []));
    const call = async (method, params = {}) => {
      if (methods.size && !methods.has(method)) return null;
      try { return (await this.client.rpc(device.ip, method, params, { ...options, device })).data; } catch (error) {
        if (error && (error.statusCode === 404 || String(error.code || "").startsWith("RPC_-"))) return null;
        throw error;
      }
    };
    const [config, schedules, webhooks, kvs, scripts] = await Promise.all([
      call("Shelly.GetConfig").then((value) => value || call("Sys.GetConfig")),
      call("Schedule.List"),
      call("Webhook.List"),
      call("KVS.GetMany"),
      this.captureScripts(device, methods, options)
    ]);
    const value = canonicalize(redactSecrets({ config, schedules, webhooks, kvs: hashKvs(kvs), scripts }));
    const serialized = JSON.stringify(value);
    const snapshot = {
      schema: "shelly-admin.configuration-snapshot/1",
      id: `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
      deviceId: String(device.id),
      capturedAt: iso(),
      firmware: device.firmware && device.firmware.current || null,
      configRevision: device.metadata ? (device.metadata.configRevision ?? null) : null,
      sha256: sha256(serialized),
      redacted: true,
      value
    };
    this.repository.record(device.id, snapshot, { setBaseline: options.setBaseline === true });
    return snapshot;
  }

  async captureScripts(device, methods, options) {
    if (methods.size && !methods.has("Script.List")) return null;
    let listed;
    try { listed = (await this.client.rpc(device.ip, "Script.List", {}, { ...options, device })).data; } catch (_error) { return null; }
    const scripts = Array.isArray(listed) ? listed : listed && (listed.scripts || listed.items) || [];
    const result = [];
    for (const script of scripts) {
      if (!script || script.id === undefined) continue;
      let offset = 0;
      const chunks = [];
      if (!methods.size || methods.has("Script.GetCode")) {
        while (true) {
          const response = (await this.client.rpc(device.ip, "Script.GetCode", { id: script.id, offset }, { ...options, device })).data || {};
          const data = String(response.data || "");
          chunks.push(data);
          offset += Buffer.byteLength(data);
          if (Number(response.left) <= 0 || !data) break;
        }
      }
      const code = chunks.join("");
      result.push({ id: script.id, name: script.name || null, enable: script.enable === true, bytes: Buffer.byteLength(code), sha256: sha256(code) });
    }
    return result;
  }

  desiredFor(device) {
    return this.desiredState[String(device.id)] || this.desiredState[device.deviceClass || "standard"] || this.desiredState.default || null;
  }

  evaluate(device, snapshot) {
    const desired = this.desiredFor(device);
    const baseline = desired ? { value: canonicalize(redactSecrets(desired)), id: `desired:${device.deviceClass || "standard"}` } : this.repository.baseline(device.id);
    if (!baseline) return { present: false, source: "none", changes: [], fingerprint: null };
    // cfg_rev is an operational revision counter. It changes after every
    // configuration write and is therefore useful as a cheap capture trigger,
    // but it is not a semantic configuration difference by itself.
    const ignoredPaths = ["config.sys.cfg_rev"];
    const changes = diffValues(baseline.value, snapshot.value, { partial: Boolean(desired), ignoredPaths });
    const fingerprint = changes.length ? sha256(JSON.stringify(changes)) : null;
    const baselineRevision = readPath(baseline.value, "config.sys.cfg_rev") ?? baseline.configRevision ?? null;
    const currentRevision = readPath(snapshot.value, "config.sys.cfg_rev") ?? snapshot.configRevision ?? null;
    return {
      present: changes.length > 0,
      source: desired ? "desired-state" : "baseline",
      baselineId: baseline.id,
      snapshotId: snapshot.id,
      changes,
      fingerprint,
      ignoredPaths,
      revision: {
        path: "config.sys.cfg_rev",
        baseline: baselineRevision,
        current: currentRevision,
        changed: JSON.stringify(baselineRevision) !== JSON.stringify(currentRevision),
        usableAsTrigger: true,
        semanticDrift: false
      }
    };
  }

  observation(device, drift) {
    const transition = this.repository.updateDrift(device.id, drift);
    if (transition.lifecycle === "none") return null;
    const resolved = transition.lifecycle === "resolved";
    const timestamp = iso();
    return {
      schema: "shelly-admin.observation/2",
      id: `${device.id}:configuration-drift`,
      kind: "configuration-drift",
      category: "configuration",
      notify: !resolved,
      deviceClass: device.deviceClass || "standard",
      prediction: false,
      device: { id: device.id, name: device.name || null, hostname: device.hostname || null, ip: device.ip, model: device.model || null, generation: device.generation },
      metric: "configuration",
      observedAt: timestamp,
      severity: resolved ? "cleared" : "warning",
      lifecycle: resolved ? "cleared" : transition.lifecycle,
      openedAt: transition.current && transition.current.openedAt || transition.previous && transition.previous.openedAt || timestamp,
      presentAt: !resolved ? timestamp : null,
      updatedAt: timestamp,
      clearedAt: resolved ? timestamp : null,
      observation: { state: resolved ? "compliant" : "drift", source: drift.source, baselineId: drift.baselineId, snapshotId: drift.snapshotId, changeCount: drift.changes.length, changes: drift.changes.slice(0, 100), revision: drift.revision || null, ignoredPaths: drift.ignoredPaths || [] },
      confidence: "high",
      dataQuality: { source: "canonical-secret-redacted-rpc-snapshot", sampleCount: 1 },
      reasons: resolved ? ["The current secret-redacted configuration matches the selected baseline or desired state."] : ["The current secret-redacted configuration differs from the selected baseline or desired state."],
      disclaimer: "A configuration difference is not proof of malfunction; verify whether it was an intentional local or application change."
    };
  }
}

function normalizeState(value) {
  const devices = value && value.schema === "shelly-admin.configuration-state/1" && value.devices && typeof value.devices === "object" ? value.devices : {};
  return { schema: "shelly-admin.configuration-state/1", updatedAt: value && value.updatedAt || iso(), devices: JSON.parse(JSON.stringify(devices)) };
}

function parseObject(value) {
  if (!value) return {};
  if (typeof value === "object" && !Array.isArray(value)) return value;
  try { const parsed = JSON.parse(String(value)); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {}; } catch (_error) { return {}; }
}

function sha256(value) { return crypto.createHash("sha256").update(value).digest("hex"); }

function redactSecrets(value, key = "") {
  if (Array.isArray(value)) return value.map((item) => redactSecrets(item, key));
  if (!value || typeof value !== "object") {
    if (/(pass(word)?|token|secret|auth|private|fabric.?key|credential)/i.test(key) && value !== null && value !== undefined && value !== "") return { redacted: true, sha256: sha256(String(value)) };
    return value;
  }
  return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, redactSecrets(item, name)]));
}

function hashKvs(value) {
  if (!value) return null;
  const source = value.items || value;
  if (Array.isArray(source)) return source.map((item) => ({ key: item.key || item.id || null, valueHash: sha256(JSON.stringify(item.value ?? item.val ?? null)) }));
  if (typeof source === "object") return Object.fromEntries(Object.entries(source).map(([key, item]) => {
    const raw = item && typeof item === "object" ? (item.value ?? item.val ?? item) : item;
    return [key, { valueHash: sha256(JSON.stringify(raw)) }];
  }));
  return null;
}

function canonicalize(value) {
  if (Array.isArray(value)) {
    const items = value.map(canonicalize);
    return items.every((item) => item && typeof item === "object")
      ? items.sort((a, b) => String(a.id ?? a.key ?? a.name ?? JSON.stringify(a)).localeCompare(String(b.id ?? b.key ?? b.name ?? JSON.stringify(b))))
      : items;
  }
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
}

function diffValues(expected, actual, options = {}, path = "") {
  const changes = [];
  if (path && Array.isArray(options.ignoredPaths) && options.ignoredPaths.includes(path)) return changes;
  if (expected && typeof expected === "object" && !Array.isArray(expected)) {
    const keys = options.partial ? Object.keys(expected) : [...new Set([...Object.keys(expected), ...Object.keys(actual || {})])];
    for (const key of keys.sort()) changes.push(...diffValues(expected[key], actual && actual[key], options, path ? `${path}.${key}` : key));
    return changes;
  }
  if (Array.isArray(expected)) {
    if (JSON.stringify(expected) !== JSON.stringify(actual)) changes.push({ path, expected, actual: actual === undefined ? null : actual });
    return changes;
  }
  if (JSON.stringify(expected) !== JSON.stringify(actual)) changes.push({ path, expected: expected === undefined ? null : expected, actual: actual === undefined ? null : actual });
  return changes;
}

function readPath(value, path) {
  let current = value;
  for (const part of String(path || "").split(".")) {
    if (!part || !current || typeof current !== "object" || !Object.prototype.hasOwnProperty.call(current, part)) return undefined;
    current = current[part];
  }
  return current;
}

module.exports = {
  ConfigurationRepository,
  ConfigurationService,
  canonicalize,
  diffValues,
  hashKvs,
  normalizeState,
  readPath,
  redactSecrets,
  sha256
};
