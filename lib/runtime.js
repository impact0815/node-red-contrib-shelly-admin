"use strict";

/**
 * Backward-compatible orchestration facade used by all published Node-RED
 * nodes. Focused repositories/services perform persistence, probing, backup,
 * configuration, maintenance, and TLS work; this facade preserves the public
 * message contracts, lifecycle events, config-node references, and migrations.
 * Mutating paths must continue to use the shared safety and operation gates.
 */

const EventEmitter = require("node:events");
const path = require("node:path");
const { createRun, lifecycle, snapshot, stateForPhase } = require("./actions");
const { AnomalyDetector } = require("./anomaly");
const { BackupRepository } = require("./backup-repository");
const { BackupService } = require("./backup-service");
const { ConfigurationRepository, ConfigurationService } = require("./configuration-service");
const { CredentialResolver, parseObject } = require("./credential-resolver");
const { runDeviceAuth } = require("./device-auth-service");
const { DeviceProbeService } = require("./device-probe-service");
const { DiscoveryService } = require("./discovery-service");
const { DeviceSettingsResolver, decorateDeviceRecord } = require("./device-settings");
const { assessFirmware, firmwareObservation, normalizeFirmwarePolicy } = require("./firmware");
const { appendFindingHistory, buildFindings, summarizeFindings } = require("./findings");
const firmwareNotifications = require("./firmware-notification-policy");
const { DeviceHistory } = require("./history");
const { Inventory } = require("./inventory");
const { InventoryRepository } = require("./inventory-repository");
const { MaintenanceService } = require("./maintenance-service");
const { MqttManagement } = require("./mqtt-management");
const {
  appendMaintenanceHistory,
  buildMaintenanceDevices,
  buildMaintenanceHistory,
  buildMaintenanceStatus,
  maintenanceRecord
} = require("./maintenance-view");
const { resolveTargets, parseTargetList } = require("./network");
const { ContextPersistence } = require("./persistence");
const { PersistenceQueue } = require("./persistence-queue");

/** Scheduler jitter tolerance for "device is due" decisions (ms). */
const MONITOR_SCHEDULE_TOLERANCE_MS = 1000;
const { PkiBrokerClient } = require("./pki-broker-client");
const { OperationCoordinator } = require("./operation-coordinator");
const { MonitorService } = require("./monitor-service");
const { TemperatureSafety } = require("./safety");
const { ShellyClient } = require("./shelly-client");
const { TlsCertificateService } = require("./tls-certificate-service");
const { applyScheduledRebootResult, markDue, normalizeScheduledRebootState, scheduledRebootEvents, scheduledRebootInfo } = require("./scheduled-reboot");
const { deviceUptimeStatus, enrichSeverityUptime } = require("./uptime");
const { finite, iso, mad, mapLimit, median, percentile, publicError, sleep, throwIfAborted, withTimeout } = require("./util");

class ShellyAdminRuntime extends EventEmitter {
  constructor(RED, node, config = {}, credentials = {}) {
    super();
    this.RED = RED;
    this.node = node;
    this.config = normalizeConfig(config);
    this.mqttGlobal = config.mqttGlobal || "{}";
    this.mqttOverrides = config.mqttOverrides || "{}";
    this.mqttTrustedBrokers = config.mqttTrustedBrokers || "[]";
    this.deviceSettings = new DeviceSettingsResolver(this.config, config.deviceClassSettings, config.deviceSettings, config.deviceCategories);
    this.authCredentials = credentials;
    const authOverrides = parseObject(credentials.deviceAuthOverrides);
    this.credentialResolver = new CredentialResolver({
      username: credentials.username || "admin",
      password: credentials.password || "",
      protocol: config.protocol || "http",
      port: config.port,
      tls: { rejectUnauthorized: config.tlsRejectUnauthorized !== false && config.tlsRejectUnauthorized !== "false", ca: credentials.tlsCa || null, fingerprint256: config.tlsFingerprint256 || null },
      credentialProfiles: credentials.credentialProfiles,
      authOverrides,
      deviceCredentials: config.deviceCredentials
    });
    this.client = new ShellyClient({
      username: credentials.username || "admin",
      password: credentials.password || "",
      timeoutMs: this.config.timeoutMs,
      credentialResolver: this.credentialResolver,
      deviceLookup: (host) => this.inventory && this.inventory.find(host),
      onCredentialFallback: (target, host, fallback, primary) => this.reconcileCredentialFallback(target, host, fallback, primary)
    });
    this.inventory = new Inventory();
    this.inventoryRepository = new InventoryRepository(this.inventory);
    this.probeService = new DeviceProbeService(this.client);
    this.discoveryService = new DiscoveryService(this.probeService, this.inventoryRepository);
    this.monitorService = new MonitorService(this.probeService, this.inventoryRepository);
    this.history = new DeviceHistory(this.config.history);
    this.anomalies = new AnomalyDetector(this.config.anomaly);
    this.temperatureSafety = new TemperatureSafety(this.config.temperature);
    this.persistence = new ContextPersistence(RED, node, { store: this.config.contextStore });
    this.persistenceQueue = new PersistenceQueue((state) => this.persistence.save(state));
    this.operationCoordinator = new OperationCoordinator();
    this.mqttManagement = new MqttManagement(this);
    const userDir = RED && RED.settings && RED.settings.userDir || process.cwd();
    this.backupRepository = new BackupRepository({
      directory: this.config.backup.directory || path.join(userDir, "shelly-admin", "backups"),
      retentionCount: this.config.backup.retentionCount,
      retentionDays: this.config.backup.retentionDays
    });
    this.backupService = new BackupService(this.client, this.backupRepository, this.config.backup);
    this.pkiBrokerClient = new PkiBrokerClient({
      socketPath: this.config.tlsAutomation.socketPath,
      timeoutMs: this.config.tlsAutomation.brokerTimeoutMs
    });
    this.tlsCertificateService = new TlsCertificateService({
      client: this.client,
      backupService: this.backupService,
      brokerClient: this.pkiBrokerClient,
      options: this.config.tlsAutomation
    });
    this.configurationRepository = new ConfigurationRepository(null, { maxSnapshots: this.config.configuration.maxSnapshots });
    this.configurationService = new ConfigurationService(this.client, this.configurationRepository, { desiredState: config.desiredState });
    this.maintenanceService = new MaintenanceService({ client: this.client, backupService: this.backupService, configurationService: this.configurationService });
    this.persistenceInfo = null;
    this.saveTimer = null;
    this.closed = false;
    this.activeDiscoveryRun = null;
    this.discoveryAbortController = null;
    this.activeMonitorRun = null;
    this.monitorAbortController = null;
    this.activeMaintenanceRun = null;
    this.maintenanceAbortController = null;
    this.progressCallbacks = new Map();
    this.stateWarnings = [];
    this.currentFindings = buildFindings([]);
    this.findingHistory = [];
    this.findingAcknowledgements = {};
    this.maintenanceHistory = [];
    this.scheduledRebootState = normalizeScheduledRebootState();
    this.betaFirmwareNoticeState = normalizeBetaFirmwareNoticeState();
    this.firmwareNotificationState = firmwareNotifications.normalizeState();
    this.monitorScheduleState = { schema: "shelly-admin.monitor-schedule-state/1", devices: {} };
    this.policies = parsePolicies(config.policies);
    this.ready = this.initialize();
    // Mark initialization rejection as observed even when the runtime is used outside
    // the Node-RED wrapper. Callers can still await this.ready and receive the error.
    this.ready.catch(() => {});
  }

  async initialize() {
    try {
      this.persistenceInfo = await this.persistence.initialize();
      await this.backupRepository.initialize();
      try {
        const state = await this.persistence.load();
        if (state) this.importStateSections(state);
      } catch (error) {
        this.emitSafely("runtime-error", publicError(error, { operation: "persistence-load" }));
      }
      this.inventory.applyPolicies(this.policies);
      this.inventory.applyDeviceSettings(this.getDeviceSettingsResolver());
      const status = this.status();
      this.emitSafely("ready", status);
      return status;
    } catch (error) {
      this.emitSafely("runtime-error", publicError(error, { operation: "initialize" }));
      throw error;
    }
  }

  importStateSections(state) {
    const sections = [
      ["inventory", () => this.inventory.import(state.inventory)],
      ["history", () => this.history.import(state.history)],
      ["anomalies", () => { this.anomalies = new AnomalyDetector(this.config.anomaly, state.anomalies); return true; }],
      ["temperatureSafety", () => { this.temperatureSafety = new TemperatureSafety(this.config.temperature, state.temperatureSafety); return true; }]
    ];
    for (const [section, importer] of sections) {
      try {
        if (state[section] === undefined || importer() === false) {
          throw Object.assign(new Error(`Persisted ${section} section is missing or invalid; that section starts clean.`), { code: "ERR_STATE_SECTION" });
        }
      } catch (error) {
        const warning = publicError(error, { operation: "persistence-migration", section });
        this.stateWarnings.push(warning);
        this.emitSafely("runtime-error", warning);
      }
    }
    if (state.currentFindings && state.currentFindings.schema === "shelly-admin.findings/1") {
      this.currentFindings = decorateStoredFindings(state.currentFindings, (id) => this.resolveDeviceSettings(id));
    }
    this.findingAcknowledgements = state.findingAcknowledgements && typeof state.findingAcknowledgements === "object" && !Array.isArray(state.findingAcknowledgements) ? state.findingAcknowledgements : {};
    if (Array.isArray(state.findingHistory)) {
      this.findingHistory = state.findingHistory.filter((item) => item && item.id && item.category)
        .map((item) => decorateDeviceRecord(item, this.resolveDeviceSettings(item.device && item.device.id)))
        .slice(-200);
    }
    if (Array.isArray(state.maintenanceHistory)) {
      this.maintenanceHistory = state.maintenanceHistory
        .filter((item) => item && item.schema === "shelly-admin.maintenance-record/1" && item.runId)
        .slice(-100);
    }
    this.scheduledRebootState = normalizeScheduledRebootState(state.scheduledRebootState);
    this.betaFirmwareNoticeState = normalizeBetaFirmwareNoticeState(state.betaFirmwareNoticeState);
    this.firmwareNotificationState = firmwareNotifications.normalizeState(state.firmwareNotificationState);
    this.monitorScheduleState = normalizeMonitorScheduleState(state.monitorScheduleState);
    if (state.configurationState) this.configurationRepository.import(state.configurationState);
  }

  emitSafely(eventName, payload) {
    try {
      super.emit(eventName, payload);
    } catch (error) {
      const serialized = publicError(error, { operation: `runtime-event:${eventName}` });
      if (eventName !== "runtime-error") {
        try {
          super.emit("runtime-error", serialized);
        } catch (_listenerError) {
          // Runtime event consumers must not be able to crash the Node-RED process.
        }
      }
      try {
        if (this.node && typeof this.node.error === "function") this.node.error(serialized.message);
      } catch (_reportingError) {
        // Error reporting is deliberately best-effort.
      }
    }
  }

  status() {
    const devices = this.inventory.list();
    return {
      schema: "shelly-admin.runtime-status/2",
      timestamp: iso(),
      inventoryCount: devices.length,
      reachableCount: devices.filter(directReachable).length,
      unreachableCount: devices.filter((device) => !directReachable(device)).length,
      anomalyCount: Object.values(this.anomalies.state.devices || {}).filter((state) => Object.values(state.metrics || {}).some((item) => item.active)).length,
      warmupCount: devices.filter((device) => {
        const entry = this.history.get(device.id);
        return entry && (entry.meta.samplesSinceChange || 0) < this.config.anomaly.warmupSamples;
      }).length,
      persistence: this.persistenceInfo,
      persistenceQueue: this.persistenceQueue && this.persistenceQueue.status ? this.persistenceQueue.status() : null,
      credentials: this.credentialResolver && this.credentialResolver.publicSummary ? this.credentialResolver.publicSummary() : null,
      backups: this.backupRepository && this.backupRepository.summary ? this.backupRepository.summary() : null,
      coordinatedOperations: this.operationCoordinator && this.operationCoordinator.status ? this.operationCoordinator.status() : [],
      stateWarnings: [...(this.stateWarnings || [])],
      lastFullScanAt: this.inventory.meta.lastFullScanAt,
      lastIncrementalScanAt: this.inventory.meta.lastIncrementalScanAt,
      scheduledReboot: this.getScheduledRebootStatus(),
      activeRuns: {
        discovery: this.activeDiscoveryRun ? lifecycle(this.activeDiscoveryRun, stateForPhase(this.activeDiscoveryRun.phase)) : null,
        monitor: this.activeMonitorRun ? lifecycle(this.activeMonitorRun, stateForPhase(this.activeMonitorRun.phase)) : null,
        maintenance: this.activeMaintenanceRun ? lifecycle(this.activeMaintenanceRun, stateForPhase(this.activeMaintenanceRun.phase)) : null
      }
    };
  }

  operationStatus(operation) {
    return snapshot(operation, this[`active${capitalize(operation)}Run`] || null);
  }

  /**
   * Read-only overview of the local backup repository for dashboards.
   *
   * Returns metadata only: no archive bytes, no key material, no file paths
   * and no repository directory. Every inventory device is classified as
   * `fresh`, `stale` or `missing` using the configured freshness window, so a
   * dashboard can show which devices still need a backup. Imported offline
   * backups appear here as well (`importedOffline: true`).
   *
   * Deliberately carries neither `state` nor `runId`: it is not a maintenance
   * run and must not replace the run banner of an active maintenance action.
   */
  async listBackups(options = {}) {
    await this.ready;
    const freshnessDays = this.backupService && this.backupService.freshnessDays || 30;
    const limit = Math.max(1, Math.min(500, Number(options.limit) || 200));
    const deviceFilter = options.deviceId ? String(options.deviceId) : null;
    const records = this.backupRepository ? this.backupRepository.list(deviceFilter || undefined) : [];
    const backups = records.slice(0, limit).map((record) => ({
      id: record.id,
      deviceId: record.deviceId,
      deviceName: record.deviceName || null,
      model: record.model || null,
      application: record.application || null,
      firmware: record.firmware || null,
      createdAt: record.createdAt || null,
      capturedAt: record.capturedAt || null,
      size: Number(record.size) || 0,
      sha256: record.sha256 || null,
      encrypted: record.encrypted === true,
      keyAvailable: record.keyAvailable === true,
      importedOffline: Boolean(record.content && record.content.importedOffline)
    }));
    if (this.inventory && typeof this.inventory.applyDeviceSettings === "function") this.inventory.applyDeviceSettings(this.getDeviceSettingsResolver());
    const inventory = this.inventory && typeof this.inventory.list === "function" ? this.inventory.list() : [];
    const fleet = inventory
      .filter((device) => device && device.id && (!deviceFilter || String(device.id) === deviceFilter))
      .map((device) => {
        const freshness = this.backupRepository ? this.backupRepository.freshness(device.id, freshnessDays) : { state: "missing", ageDays: null, latest: null };
        return {
          deviceId: String(device.id),
          name: device.displayName || device.name || null,
          generation: Number(device.generation || device.gen) || null,
          state: freshness.state,
          ageDays: freshness.ageDays,
          latestBackupId: freshness.latest ? freshness.latest.id : null
        };
      });
    const count = (state) => fleet.filter((entry) => entry.state === state).length;
    return {
      schema: "shelly-admin.backup-list/1",
      action: "backup-list",
      timestamp: new Date().toISOString(),
      freshnessDays,
      summary: { backups: records.length, shown: backups.length, devices: fleet.length, fresh: count("fresh"), stale: count("stale"), missing: count("missing") },
      fleet,
      backups
    };
  }

  getDeviceSettingsResolver() {
    if (!this.deviceSettings) {
      const legacyCompatible = { ...(this.config || {}) };
      if (!Object.prototype.hasOwnProperty.call(legacyCompatible, "offlineFailureThreshold")) legacyCompatible.offlineFailureThreshold = 1;
      if (!Object.prototype.hasOwnProperty.call(legacyCompatible, "recoveryMinOfflineMinutes")) legacyCompatible.recoveryMinOfflineMinutes = 0;
      this.deviceSettings = new DeviceSettingsResolver(legacyCompatible);
    }
    return this.deviceSettings;
  }

  resolveDeviceSettings(deviceId) {
    return this.getDeviceSettingsResolver().resolve(deviceId);
  }

  getProbeService() {
    if (!this.probeService) this.probeService = new DeviceProbeService(this.client);
    else this.probeService.client = this.client;
    return this.probeService;
  }

  /**
   * Central acknowledgement store for findings ("warnings").
   *
   * Shared by the Monitor editor and the dashboard (message action
   * `finding-ack`), persisted with the runtime state. An acknowledgement only
   * changes how a finding is *presented*: the finding itself, its history and
   * all safety checks remain unchanged.
   *
   * Both modes cover exactly the current episode (`openedAt`) at the
   * acknowledged severity. A new episode (the finding cleared and occurred
   * again) or a higher severity (e.g. warning -> critical) is reported as an
   * active warning again. Acknowledgements are pruned once their finding is
   * gone, so no stale acknowledgement can hide a future event.
   *
   * Modes (the runtime treats them alike; presentation differs):
   * - `seen`: no global warning and no warning counter; dashboards still list
   *   the finding in the device details ("I know about it").
   * - `accepted`: the current occurrence is removed from all active views.
   * - `clear`: removes the acknowledgement; the finding is active again.
   */
  /**
   * Condenses per-device firmware observations into one fleet summary.
   *
   * Per-device observations stay in the result (editor findings, device
   * details) but are marked `aggregatedInto` and `notify: false`; the
   * configured frequency (always | daily | once) decides whether the summary
   * itself carries `notify: true`. Devices whose firmware notifications are
   * disabled in their settings are not part of the summary. Opt-in
   * beta-only notices are not aggregated (they already notify once per
   * beta version).
   */
  updateFirmwareSummary(observations, evaluatedDevices, devices, now = Date.now()) {
    this.firmwareNotificationState = firmwareNotifications.normalizeState(this.firmwareNotificationState);
    const knownIds = new Set((devices || []).map((device) => String(device.id)));
    const refreshedIds = new Set((evaluatedDevices || []).filter(directReachable).map((device) => String(device.id)));
    const firmwareItems = (observations || []).filter((item) => item && item.kind === "firmware-update");
    const notifiable = firmwareItems.filter((item) => item.notify !== false);
    const deviceOffers = firmwareNotifications.mergeDeviceOffers(this.firmwareNotificationState.deviceOffers, notifiable, refreshedIds, knownIds);
    const evaluation = firmwareNotifications.evaluate(deviceOffers, this.firmwareNotificationState, this.config && this.config.firmwareNotificationFrequency, now);
    this.firmwareNotificationState = evaluation.state;
    // Opt-in beta-only notices keep their own once-per-version behaviour.
    for (const item of firmwareItems.filter((entry) => { const offer = firmwareNotifications.offerFromObservation(entry); return offer && offer.stable; })) {
      item.aggregatedInto = firmwareNotifications.SUMMARY_ID;
      item.notify = false;
    }
    return firmwareNotifications.summaryObservation(evaluation, now);
  }

  /** Pseudo-finding for the fleet firmware summary (acknowledgements only). */
  firmwareSummaryFinding() {
    const state = this.firmwareNotificationState;
    if (!state || !state.active) return null;
    return { id: firmwareNotifications.SUMMARY_ID, kind: firmwareNotifications.SUMMARY_KIND, severity: "warning", openedAt: state.episodeStartedAt || null, device: null };
  }

  findingById(id) {
    const finding = ((this.currentFindings && this.currentFindings.findings) || []).find((item) => item && item.id === id);
    if (finding) return finding;
    const summary = this.firmwareSummaryFinding();
    return summary && summary.id === id ? summary : null;
  }

  setFindingAcknowledgement(id, mode, options = {}) {
    if (typeof id !== "string" || !/^[\x20-\x7e]{1,200}$/.test(id) || !["seen", "accepted", "clear"].includes(mode)) {
      throw Object.assign(new Error("Invalid acknowledgement"), { code: "ERR_FINDING_ACK" });
    }
    if (!this.findingAcknowledgements || typeof this.findingAcknowledgements !== "object") this.findingAcknowledgements = {};
    if (mode === "clear") {
      delete this.findingAcknowledgements[id];
    } else {
      const finding = this.findingById(id);
      // The dashboard may still show a finding the runtime no longer holds.
      // Such an acknowledgement is stored with the caller's severity and is
      // pruned like any other acknowledgement on the next monitor run.
      const severity = finding ? finding.severity : normalizeAckSeverity(options.severity);
      if (!finding && mode === "seen" && options.allowMissing !== true) {
        throw Object.assign(new Error("Finding not found"), { code: "ERR_FINDING_NOT_FOUND" });
      }
      const ids = Object.keys(this.findingAcknowledgements);
      if (!this.findingAcknowledgements[id] && ids.length >= 1000) throw Object.assign(new Error("Too many acknowledgements"), { code: "ERR_FINDING_ACK_LIMIT" });
      this.findingAcknowledgements[id] = {
        mode,
        timestamp: new Date().toISOString(),
        severity: severity || "warning",
        episode: finding && finding.openedAt || null,
        kind: finding && finding.kind || (typeof options.kind === "string" ? options.kind.slice(0, 80) : null),
        deviceId: finding && finding.device && finding.device.id || (typeof options.deviceId === "string" ? options.deviceId.slice(0, 120) : null)
      };
    }
    this.scheduleSave();
    return this.getFindingAcknowledgementState();
  }

  /** True when the acknowledgement still covers the current finding. */
  findingIsAcknowledged(finding) {
    const ack = finding && this.findingAcknowledgements && this.findingAcknowledgements[finding.id];
    if (!ack) return false;
    if (ackSeverityRank(finding.severity) > ackSeverityRank(ack.severity)) return false;
    // Same episode only: a recurrence must be reported again (both modes).
    return !ack.episode || !finding.openedAt || ack.episode === finding.openedAt;
  }

  /** Drops acknowledgements (`seen` and `accepted`) whose finding is gone (episode ended). */
  pruneFindingAcknowledgements() {
    if (!this.findingAcknowledgements) return 0;
    const present = new Set(((this.currentFindings && this.currentFindings.findings) || []).map((item) => item && item.id));
    const summary = this.firmwareSummaryFinding();
    if (summary) present.add(summary.id);
    let removed = 0;
    for (const [id, ack] of Object.entries(this.findingAcknowledgements)) {
      // A new firmware episode (new offer) must be shown again.
      const staleSummary = summary && id === summary.id && ack && ack.episode && summary.openedAt && ack.episode !== summary.openedAt;
      if (ack && (ack.mode === "seen" || ack.mode === "accepted") && (!present.has(id) || staleSummary)) { delete this.findingAcknowledgements[id]; removed += 1; }
    }
    return removed;
  }

  /** Secret-free snapshot for dashboards: which findings are hidden and why. */
  getFindingAcknowledgementState() {
    const findings = [...((this.currentFindings && this.currentFindings.findings) || [])];
    const summary = this.firmwareSummaryFinding();
    if (summary) findings.push(summary);
    const byId = new Map(findings.map((item) => [item.id, item]));
    const acknowledgements = {};
    for (const [id, ack] of Object.entries(this.findingAcknowledgements || {})) {
      const finding = byId.get(id);
      acknowledgements[id] = {
        mode: ack.mode,
        timestamp: ack.timestamp || null,
        severity: ack.severity || null,
        kind: ack.kind || null,
        deviceId: ack.deviceId || null,
        // Not present in the runtime: keep hidden in the dashboard as well.
        active: finding ? this.findingIsAcknowledged(finding) : true
      };
    }
    return {
      schema: "shelly-admin.finding-acknowledgements/1",
      timestamp: new Date().toISOString(),
      suppressed: Object.keys(acknowledgements).filter((id) => acknowledgements[id].active),
      acknowledgements
    };
  }

  getCurrentFindings() {
    const result = JSON.parse(JSON.stringify(this.currentFindings || buildFindings([])));
    const decorate = (item) => ({ ...item, acknowledgement: (this.findingAcknowledgements || {})[item.id] || null, acknowledged: this.findingIsAcknowledged(item) });
    result.findings = (result.findings || []).map(decorate);
    for (const [key, cards] of Object.entries(result.cards || {})) {
      if (Array.isArray(cards)) result.cards[key] = cards.map(decorate);
    }
    result.activeFindings = result.findings.filter((item) => !item.acknowledged);
    result.acknowledgedFindings = result.findings.filter((item) => item.acknowledged);
    result.acknowledgementSummary = { active: result.activeFindings.length, acknowledged: result.acknowledgedFindings.length };
    if (result.acknowledgedFindings.length) {
      // Headline and counters describe only what still needs attention.
      // The unfiltered counts stay available as allFindingsSummary.
      const active = summarizeFindings(result.activeFindings);
      result.allFindingsSummary = result.findingsSummary;
      result.findingsSummary = active.findingsSummary;
      result.summaryText = `${active.summaryText} • ${result.acknowledgedFindings.length} acknowledged`;
      result.summaryTextDe = `${active.summaryTextDe} • ${result.acknowledgedFindings.length} quittiert`;
      result.empty = active.findingsSummary.actionable === 0;
      result.actionableEmpty = result.empty;
    }
    return result;
  }


  getFindingHistory(limit = 50) {
    const maximum = Math.max(1, Math.min(200, Number(limit) || 50));
    const available = Array.isArray(this.findingHistory) ? this.findingHistory : [];
    const entries = available.slice(-maximum).reverse();
    return JSON.parse(JSON.stringify({
      schema: "shelly-admin.finding-history/1",
      timestamp: iso(),
      limit: maximum,
      totalAvailable: available.length,
      empty: entries.length === 0,
      entries
    }));
  }

  getDeviceDetails(selector) {
    this.inventory.applyDeviceSettings(this.getDeviceSettingsResolver());
    const devices = this.inventory.list();
    const summaries = devices.map(editorDeviceSummary);
    const detailsById = Object.fromEntries(devices.map((device) => [
      String(device.id),
      {
        ...editorDeviceDetails(device, this.history, this.getCurrentFindings(), this.config, this.scheduledRebootState),
        backup: this.backupService && this.backupService.freshness ? this.backupService.freshness(device.id) : null,
        configuration: this.configurationRepository ? {
          latest: this.configurationRepository.latest(device.id),
          baseline: this.configurationRepository.baseline(device.id)
        } : null
      }
    ]));
    const requested = selector === undefined || selector === null || selector === "" ? null : String(selector);
    const selected = requested ? devices.find((device) => String(device.id) === requested) : devices[0];
    return {
      schema: "shelly-admin.device-details/1",
      timestamp: iso(),
      empty: devices.length === 0,
      devices: summaries,
      selectedDeviceId: selected ? selected.id : null,
      details: selected ? detailsById[String(selected.id)] : null,
      detailsById
    };
  }

  getDeviceSettingsSnapshot() {
    this.inventory.applyDeviceSettings(this.getDeviceSettingsResolver());
    const inventory = this.inventory.list();
    const byId = Object.fromEntries(inventory.map((device) => [String(device.id), device]));
    const snapshot = this.getDeviceSettingsResolver().snapshot(inventory);
    snapshot.devices = snapshot.devices.map((entry) => {
      const device = byId[String(entry.id)] || entry;
      const uptime = deviceUptimeStatus(device, this.history);
      const rebootConfig = scheduledRebootConfig(entry.effective, this.config.scheduledReboot, entry.origins);
      return { ...entry, ...uptime, scheduledReboot: scheduledRebootInfo(device, this.scheduledRebootState, rebootConfig) };
    });
    return snapshot;
  }

  getMaintenanceStatus() {
    return buildMaintenanceStatus(this.activeMaintenanceRun, this.maintenanceHistory);
  }

  getMaintenanceDevices(firmwarePolicy) {
    this.inventory.applyDeviceSettings(this.getDeviceSettingsResolver());
    const view = buildMaintenanceDevices(
      this.inventory.list(),
      this.maintenanceHistory,
      firmwarePolicy || this.config.firmwarePolicy,
      this.activeMaintenanceRun,
      this.scheduledRebootState,
      this.config.scheduledReboot,
      (device) => this.resolveDeviceSettings(device.id),
      firmwarePolicy,
      this.history
    );
    if (view && Array.isArray(view.devices) && this.backupService) {
      view.devices = view.devices.map((device) => ({ ...device, backup: this.backupService.freshness(device.id || device.device && device.device.id) }));
    }
    return view;
  }

  async refreshDevice(selector, options = {}) {
    await this.ready;
    const active = this.activeDiscoveryRun || this.activeMonitorRun || this.activeMaintenanceRun;
    if (active) throw busyError("device-refresh", active);
    const device = this.inventory.find(selector);
    if (!device) throw Object.assign(new Error(`Unknown inventory device: ${selector}`), { code: "ERR_DEVICE_NOT_FOUND" });
    const wait = options.wait === true;
    let observed;
    try {
      observed = wait
        ? await this.getProbeService().wait(device, {
            timeoutMs: bounded(options.timeoutMs, 1000, 300000, 60000),
            intervalMs: bounded(options.intervalMs, 500, 30000, 3000)
          })
        : await this.getProbeService().probe(device, { timeoutMs: bounded(options.timeoutMs, 250, 60000, this.config.timeoutMs) });
    } catch (error) {
      const resolved = this.resolveDeviceSettings(device.id);
      this.inventory.markUnreachable(device.id, error, {
        operation: wait ? "editor-wait-device" : "editor-refresh-device",
        detectionEnabled: resolved.effective.offlineDetectionEnabled,
        failureThreshold: resolved.effective.offlineFailureThreshold
      });
      await this.save().catch(() => {});
      error.details = { ...(error.details || {}), deviceId: device.id, ip: device.ip, retryable: true };
      throw error;
    }
    this.inventory.upsert(observed, { resolution: wait ? "editor-wait-succeeded" : "editor-refresh-succeeded" });
    this.inventory.applyPolicies(this.policies);
    this.inventory.applyDeviceSettings(this.getDeviceSettingsResolver());
    const refreshed = this.inventory.get(observed.id);
    if (refreshed) {
      const resolved = this.resolveDeviceSettings(refreshed.id);
      this.history.add(refreshed, Date.now(), {
        rawRetentionHours: resolved.effective.rawRetentionHours,
        aggregateRetentionDays: resolved.effective.aggregateRetentionDays
      });
    }
    await this.save();
    return this.getDeviceDetails(observed.id);
  }

  async removeDevice(selector) {
    await this.ready;
    const active = this.activeDiscoveryRun || this.activeMonitorRun || this.activeMaintenanceRun;
    if (active) throw busyError("device-remove", active);
    const backup = {
      inventory: this.inventory.export(),
      history: JSON.parse(JSON.stringify(this.history.export())),
      anomalies: JSON.parse(JSON.stringify(this.anomalies.export())),
      temperatureSafety: JSON.parse(JSON.stringify(this.temperatureSafety.export())),
      scheduledRebootState: JSON.parse(JSON.stringify(this.scheduledRebootState)),
      betaFirmwareNoticeState: JSON.parse(JSON.stringify(this.betaFirmwareNoticeState)),
      monitorScheduleState: JSON.parse(JSON.stringify(this.monitorScheduleState)),
      findingHistory: JSON.parse(JSON.stringify(this.findingHistory || [])),
      currentFindings: JSON.parse(JSON.stringify(this.currentFindings || buildFindings([]))),
      configurationState: this.configurationRepository ? this.configurationRepository.export() : null
    };
    const removed = this.inventory.remove(selector);
    if (!removed) throw Object.assign(new Error(`Unknown inventory device: ${selector}`), { code: "ERR_DEVICE_NOT_FOUND" });
    const id = String(removed.id);
    if (this.history && typeof this.history.remove === "function") this.history.remove(id);
    if (this.anomalies && this.anomalies.state && this.anomalies.state.devices) delete this.anomalies.state.devices[id];
    if (this.temperatureSafety && this.temperatureSafety.state && this.temperatureSafety.state.devices) delete this.temperatureSafety.state.devices[id];
    for (const state of [this.scheduledRebootState, this.betaFirmwareNoticeState, this.monitorScheduleState]) {
      if (state && state.devices) delete state.devices[id];
    }
    this.findingHistory = (this.findingHistory || []).filter((item) => !item.device || String(item.device.id) !== id);
    this.currentFindings = removeDeviceFromFindings(this.currentFindings, id);
    if (this.configurationRepository) this.configurationRepository.remove(id);
    try {
      await this.save();
    } catch (error) {
      this.inventory.import(backup.inventory);
      this.history.import(backup.history);
      this.anomalies = new AnomalyDetector(this.config.anomaly, backup.anomalies);
      this.temperatureSafety = new TemperatureSafety(this.config.temperature, backup.temperatureSafety);
      this.scheduledRebootState = backup.scheduledRebootState;
      this.betaFirmwareNoticeState = backup.betaFirmwareNoticeState;
      this.monitorScheduleState = backup.monitorScheduleState;
      this.findingHistory = backup.findingHistory;
      this.currentFindings = backup.currentFindings;
      if (backup.configurationState && this.configurationRepository) this.configurationRepository.import(backup.configurationState);
      throw error;
    }
    return { schema: "shelly-admin.device-remove-result/1", timestamp: iso(), removed: reference(removed), snapshot: this.getDeviceDetails(), configurationRetained: true };
  }

  getMaintenanceHistory(limit = 50) {
    return buildMaintenanceHistory(this.maintenanceHistory, limit);
  }

  getScheduledRebootStatus(now = Date.now()) {
    const devices = this.inventory.list();
    const rows = devices.map((device) => {
      const resolved = this.resolveDeviceSettings(device.id);
      const config = scheduledRebootConfig(resolved.effective, this.config.scheduledReboot, resolved.origins);
      return { device: reference(device), deviceClass: resolved.deviceClass, ...scheduledRebootInfo({ ...device, reachable: directReachable(device) }, this.scheduledRebootState, config, now) };
    });
    return {
      schema: "shelly-admin.scheduled-reboot-status/1",
      timestamp: iso(now),
      enabled: rows.some((row) => row.enabled),
      intervalDays: this.config.scheduledReboot.intervalDays,
      mode: this.config.scheduledReboot.mode,
      time: this.config.scheduledReboot.time,
      due: rows.filter((row) => row.due).length,
      unavailableUptime: rows.filter((row) => row.reason === "uptime-unavailable").length,
      offline: rows.filter((row) => row.reason === "offline").length,
      lastCheckAt: this.scheduledRebootState.lastCheckAt,
      lastRunAt: this.scheduledRebootState.lastRunAt,
      lastRunId: this.scheduledRebootState.lastRunId,
      lastOutcome: this.scheduledRebootState.lastOutcome,
      devices: rows
    };
  }

  hasAutomaticReboots() {
    return this.inventory.list().some((device) => this.resolveDeviceSettings(device.id).effective.autoRebootEnabled === true)
      || this.getDeviceSettingsResolver().global.autoRebootEnabled === true;
  }

  getMinimumPollIntervalSeconds(fallback = 60) {
    const intervals = this.inventory.list()
      .map((device) => this.resolveDeviceSettings(device.id).effective)
      .filter((settings) => settings.monitoringEnabled)
      .map((settings) => Number(settings.pollIntervalSeconds))
      .filter((value) => Number.isFinite(value));
    if (!intervals.length && this.getDeviceSettingsResolver().global.monitoringEnabled) {
      intervals.push(Number(this.getDeviceSettingsResolver().global.pollIntervalSeconds));
    }
    return Math.max(10, Math.min(...(intervals.length ? intervals : [Number(fallback) || 60])));
  }

  async runScheduledReboots(options = {}) {
    await this.ready;
    const now = Date.now();
    const config = this.config.scheduledReboot;
    this.scheduledRebootState.lastCheckAt = iso(now);
    if (!this.hasAutomaticReboots() && options.force !== true) {
      return { schema: "shelly-admin.scheduled-reboot-result/1", timestamp: iso(now), accepted: false, reason: "disabled", status: this.getScheduledRebootStatus(now), events: [] };
    }
    if (this.activeMaintenanceRun) {
      return { schema: "shelly-admin.scheduled-reboot-result/1", timestamp: iso(now), accepted: false, reason: "maintenance-busy", status: this.getScheduledRebootStatus(now), events: [] };
    }
    const devices = this.inventory.list();
    const due = devices.filter((device) => {
      if (!directReachable(device)) return false;
      const resolved = this.resolveDeviceSettings(device.id);
      return scheduledRebootInfo(device, this.scheduledRebootState, scheduledRebootConfig(resolved.effective, config, resolved.origins), now).due;
    });
    if (!due.length) {
      this.scheduleSave();
      return { schema: "shelly-admin.scheduled-reboot-result/1", timestamp: iso(now), accepted: true, reason: "no-devices-due", status: this.getScheduledRebootStatus(now), events: [] };
    }
    const dueEvents = due.map((device) => {
      const resolved = this.resolveDeviceSettings(device.id);
      const effectiveConfig = scheduledRebootConfig(resolved.effective, config, resolved.origins);
      return decorateDeviceRecord({
        schema: "shelly-admin.scheduled-reboot-event/1", timestamp: iso(now), kind: "scheduled-reboot-due", severity: "info", lifecycle: "opened",
        device: reference(device), intervalDays: effectiveConfig.intervalDays, mode: effectiveConfig.mode, scheduledTime: effectiveConfig.time,
        scheduledFor: scheduledRebootInfo(device, this.scheduledRebootState, effectiveConfig, now).scheduledFor,
        uptimeSec: device.health && device.health.uptimeSec, reason: "uptime-threshold-reached"
      }, resolved);
    });
    for (const event of dueEvents) this.emitSafely("scheduled-reboot-event", event);
    const provisionalRunId = `scheduled-reboot-${now}`;
    this.scheduledRebootState = markDue(this.scheduledRebootState, due, provisionalRunId, now);
    const result = await this.maintain({
      action: "reboot", selectors: due.map((device) => device.id), allowAll: false, dryRun: false,
       confirmed: true, requireConfirmation: false, condition: { type: "always" },
      staggerSeconds: config.staggerSeconds, validationTimeoutSeconds: config.validationTimeoutSeconds,
      waitBeforeValidationSeconds: config.waitBeforeValidationSeconds, failFast: false,
      trigger: "scheduled-reboot", scheduled: true, restartType: "planned", restartReason: "scheduled-reboot", onProgress: options.onProgress
    });
    result.trigger = "scheduled-reboot";
    result.scheduled = true;
    result.scheduledReboot = { mode: config.mode, time: config.time, intervalDays: config.intervalDays };
    for (const item of result.results || []) {
      const original = due.find((device) => String(device.id) === String(item.device && item.device.id));
      const originalResolved = original ? this.resolveDeviceSettings(original.id) : null;
      const effectiveConfig = originalResolved ? scheduledRebootConfig(originalResolved.effective, config, originalResolved.origins) : config;
      item.scheduledReboot = {
        mode: effectiveConfig.mode, time: effectiveConfig.time, intervalDays: effectiveConfig.intervalDays,
        uptimeBeforeSec: original && original.health ? original.health.uptimeSec : null,
        successful: ["completed", "updated"].includes(item.status) && !(item.response && item.response.validation && item.response.validation.reachable === false),
        recoveryAt: item.response && item.response.validation && item.response.validation.checkedAt || null
      };
    }
    this.scheduledRebootState = applyScheduledRebootResult(this.scheduledRebootState, result, config.intervalDays);
    const completionEvents = scheduledRebootEvents(result, config).map((event) => decorateDeviceRecord(event, this.resolveDeviceSettings(event.device && event.device.id)));
    const events = [...dueEvents, ...completionEvents];
    for (const event of events.slice(dueEvents.length)) this.emitSafely("scheduled-reboot-event", event);
    result.scheduledRebootEvents = events;
    const refreshedRecord = maintenanceRecord(result);
    if (refreshedRecord && this.maintenanceHistory.length) this.maintenanceHistory[this.maintenanceHistory.length - 1] = refreshedRecord;
    await this.save();
    return result;
  }

  cancel(operation, reason = "requested") {
    if (!["discovery", "monitor", "maintenance"].includes(operation)) {
      throw Object.assign(new Error(`Unsupported cancellable operation: ${operation}`), { code: "ERR_ACTION" });
    }
    const key = capitalize(operation);
    const run = this[`active${key}Run`];
    const controller = this[`${operation}AbortController`];
    if (!run || !controller) {
      return {
        schema: "shelly-admin.cancel-result/1",
        timestamp: iso(),
        operation,
        accepted: false,
        state: "idle",
        reason: "no-active-run"
      };
    }
    if (!controller.signal.aborted) {
      run.state = "cancel-requested";
      run.phase = "cancelRequested";
      run.cancelRequestedAt = iso();
      run.cancelReason = reason;
      controller.abort(reason);
      const callback = this.progressCallbacks && this.progressCallbacks.get(operation);
      if (operation === "maintenance") this.reportMaintenanceProgress(run, callback);
      else this.reportOperationProgress(operation, run, callback);
    }
    return {
      schema: "shelly-admin.cancel-result/1",
      timestamp: iso(),
      operation,
      accepted: true,
      state: "cancel-requested",
      run: lifecycle(run, "cancel-requested", { reason })
    };
  }

  reportOperationProgress(operation, run, callback, extra = {}) {
    const progress = {
      schema: `shelly-admin.${operation}-progress/1`,
      timestamp: iso(),
      runId: run.runId,
      operation,
      action: run.action,
      state: stateForPhase(run.phase),
      phase: run.phase,
      processed: run.processed,
      total: run.total,
      unprocessed: Math.max(0, run.total - run.processed),
      currentIndex: run.currentIndex || null,
      currentDevice: run.currentDevice || null,
      durationMs: Date.now() - Date.parse(run.startedAt),
      lifecycle: lifecycle(run, stateForPhase(run.phase)),
      ...extra
    };
    this.emitSafely(`${operation}-progress`, progress);
    if (typeof callback === "function") {
      try {
        callback(progress);
      } catch (error) {
        this.emitSafely("runtime-error", publicError(error, { operation: `${operation}-progress-callback` }));
      }
    }
    return progress;
  }

  async scan(options = {}) {
    await this.ready;
    if (this.activeDiscoveryRun) throw busyError("discovery", this.activeDiscoveryRun);
    const requestedMode = options.mode || "incremental";
    const run = createRun("discovery", "scan");
    run.mode = requestedMode;
    this.activeDiscoveryRun = run;
    const abortController = new AbortController();
    this.discoveryAbortController = abortController;
    if (!this.progressCallbacks) this.progressCallbacks = new Map();
    this.progressCallbacks.set("discovery", options.onProgress);
    const startedAt = Date.now();
    const events = [];
    const errors = [];
    const diagnostics = {};
    let addresses = [];
    let automaticCidrs = [];
    let mode = requestedMode;
    let results = [];
    const foundIds = new Set();
    const failedKnownIds = new Set();
    let coordinationToken = null;
    this.reportOperationProgress("discovery", run, options.onProgress);
    try {
      if (this.operationCoordinator) coordinationToken = this.operationCoordinator.begin("discovery", { runId: run.runId });
      const dueFull = !this.inventory.meta.lastFullScanAt
        || Date.now() - Date.parse(this.inventory.meta.lastFullScanAt) >= this.config.fullScanIntervalHours * 3600000;
      mode = requestedMode === "initial"
        ? this.inventory.list().length ? "incremental" : "full"
        : requestedMode;
      if (mode === "incremental" && dueFull && options.allowScheduledFull !== false) mode = "full";
      if (options.targets !== undefined && options.targets !== null && String(options.targets).trim()) {
        addresses = parseTargetList(options.targets, this.config.maxAddresses);
        mode = options.mode === "incremental" ? "incremental" : "full";
      } else if (mode === "full") {
        const targetResult = resolveTargets({
          manual: this.config.targets,
          includeAuto: this.config.autoSubnets,
          maxAddresses: this.config.maxAddresses,
          minimumAutoPrefix: this.config.minimumAutoPrefix
        });
        addresses = targetResult.addresses;
        automaticCidrs = targetResult.automaticCidrs;
      } else {
        addresses = [...new Set(this.inventory.list().map((device) => device.ip).filter(Boolean))];
      }
      run.mode = mode;
      run.total = addresses.length;
      run.phase = "scanning";
      run.state = "running";
      this.reportOperationProgress("discovery", run, options.onProgress, { mode });
      results = await mapLimit(
        addresses,
        this.config.discoveryConcurrency,
         async (ip) => this.getProbeService().probe(ip, { signal: abortController.signal }),
        {
          signal: abortController.signal,
          onSettled: (_result, index) => {
            run.processed += 1;
            run.currentIndex = index + 1;
            run.currentDevice = { ip: addresses[index] };
            this.reportOperationProgress("discovery", run, options.onProgress, { mode });
          }
        }
      );
      results.forEach((result, index) => {
        if (!result) return;
        const ip = addresses[index];
        if (result.status === "fulfilled") {
          const event = this.inventory.upsert(result.value, { resolution: "discovery-probe-succeeded" });
          foundIds.add(String(event.device.id));
          if (event.kind === "discovered" || event.changes.length) events.push(event);
        } else if (!isAbortError(result.reason)) {
          const code = result.reason && (result.reason.code || result.reason.statusCode) || "ERR_UNREACHABLE";
          diagnostics[code] = (diagnostics[code] || 0) + 1;
          const known = this.inventory.list().find((device) => device.ip === ip);
          if (known) {
            const resolved = this.resolveDeviceSettings(known.id);
            events.push(this.inventory.markUnreachable(known.id, result.reason, {
              operation: "discovery",
              detectionEnabled: resolved.effective.offlineDetectionEnabled,
              failureThreshold: resolved.effective.offlineFailureThreshold
            }));
            failedKnownIds.add(String(known.id));
          }
          if (result.reason && (result.reason.statusCode === 401 || result.reason.code === "ERR_INVALID_JSON")) {
            errors.push(publicError(result.reason, { ip, operation: "discovery" }));
          }
        }
      });
      const cancelled = abortController.signal.aborted;
      const scanTimestamp = iso();
      for (const device of this.inventory.list()) {
        const id = String(device.id);
        const status = foundIds.has(id) ? "found" : failedKnownIds.has(id) ? "not-found" : "not-scanned";
        this.inventory.markScanStatus(id, status, { runId: run.runId, mode, timestamp: scanTimestamp });
      }
      if (!cancelled) this.inventory.finishScan(mode);
      this.inventory.applyPolicies(this.policies);
      this.inventory.applyDeviceSettings(this.getDeviceSettingsResolver());
      await this.save();
      const inventoryDevices = this.inventory.list();
      const devices = inventoryDevices.map(publicDeviceState);
      const foundDevices = devices.filter((device) => device.lastScan && device.lastScan.runId === run.runId && device.lastScan.status === "found");
      const notFoundDevices = devices.filter((device) => device.lastScan && device.lastScan.runId === run.runId && device.lastScan.status === "not-found");
      const notScannedDevices = devices.filter((device) => device.lastScan && device.lastScan.runId === run.runId && device.lastScan.status === "not-scanned");
      const finalState = cancelled ? "cancelled" : errors.length ? "completed-with-issues" : "completed";
      run.phase = cancelled ? "cancelled" : errors.length ? "completedWithIssues" : "completed";
      run.state = finalState;
      run.currentDevice = null;
      run.completedAt = iso();
      const result = {
        schema: "shelly-admin.discovery-result/2",
        timestamp: iso(),
        runId: run.runId,
        action: "scan",
        state: finalState,
        mode,
        durationMs: Date.now() - startedAt,
        targets: { addressCount: addresses.length, automaticCidrs, manualConfigured: Boolean(this.config.targets) },
        summary: {
          inventoryCount: devices.length,
          foundThisScan: foundDevices.length,
          notFoundThisScan: notFoundDevices.length,
          inventoryNotScanned: notScannedDevices.length,
          reachable: foundDevices.length,
          unreachable: devices.filter((device) => !directReachable(device)).length,
          discovered: events.filter((event) => event && event.kind === "discovered").length,
          processed: run.processed,
          total: run.total,
          unprocessed: Math.max(0, run.total - run.processed),
          cancelled,
          diagnostics
        },
        lifecycle: lifecycle(run, finalState),
        persistence: this.persistenceInfo,
        devices,
        foundDevices,
        events: events.filter(Boolean).map((event) => decorateDeviceRecord(event, this.resolveDeviceSettings(event.device && event.device.id))),
        errors
      };
      this.reportOperationProgress("discovery", run, options.onProgress, { mode, final: true, summary: result.summary });
      return result;
    } catch (error) {
      run.phase = isAbortError(error) ? "cancelled" : "failed";
      run.state = isAbortError(error) ? "cancelled" : "failed";
      run.completedAt = iso();
      this.reportOperationProgress("discovery", run, options.onProgress, { final: true, error: publicError(error) });
      throw error;
    } finally {
      if (this.operationCoordinator) this.operationCoordinator.end("discovery", coordinationToken);
      if (this.progressCallbacks) this.progressCallbacks.delete("discovery");
      if (this.discoveryAbortController === abortController) this.discoveryAbortController = null;
      if (this.activeDiscoveryRun === run) this.activeDiscoveryRun = null;
    }
  }

  async monitor(options = {}) {
    await this.ready;
    if (this.activeMonitorRun) throw busyError("monitor", this.activeMonitorRun);
    this.monitorScheduleState = normalizeMonitorScheduleState(this.monitorScheduleState);
    this.betaFirmwareNoticeState = normalizeBetaFirmwareNoticeState(this.betaFirmwareNoticeState);
    const run = createRun("monitor", "poll");
    const abortController = new AbortController();
    this.activeMonitorRun = run;
    this.monitorAbortController = abortController;
    if (!this.progressCallbacks) this.progressCallbacks = new Map();
    this.progressCallbacks.set("monitor", options.onProgress);
    const startedAt = Date.now();
    // The schedule stamp uses the run start, not the moment a probe finished.
    // Stamping at completion made a device look "not yet due" on the next tick
    // (elapsed = interval - probe duration), which silently doubled the real
    // poll interval for every device whose probe took longer than 0 ms.
    const scheduleStamp = new Date(startedAt).toISOString();
    // Device settings are immutable for the lifetime of a runtime (a config
    // change re-creates the runtime on deploy). Resolving them once per device
    // and run avoids repeated merge/normalization work (previously up to ~8
    // resolutions per device and run).
    const settingsCache = new Map();
    const settingsFor = (deviceId) => {
      const key = String(deviceId);
      if (!settingsCache.has(key)) settingsCache.set(key, this.resolveDeviceSettings(deviceId));
      return settingsCache.get(key);
    };
    this.inventory.applyPolicies(this.policies);
    this.inventory.applyDeviceSettings(this.getDeviceSettingsResolver());
    const allDevicesBefore = this.inventory.list();
    const devicesBefore = allDevicesBefore.filter((device) => {
      const effective = settingsFor(device.id).effective;
      if (!effective.monitoringEnabled) return false;
      if (options.scheduled !== true) return true;
      const last = Date.parse(this.monitorScheduleState.devices[String(device.id)] || "");
      // Small tolerance absorbs timer jitter between scheduler ticks.
      return !Number.isFinite(last) || startedAt - last >= effective.pollIntervalSeconds * 1000 - MONITOR_SCHEDULE_TOLERANCE_MS;
    });
    run.total = devicesBefore.length;
    const errors = [];
    const inventoryEvents = [];
    const processedIds = new Set();
    let coordinationToken = null;
    this.reportOperationProgress("monitor", run, options.onProgress);
    try {
      if (this.operationCoordinator) coordinationToken = this.operationCoordinator.begin("monitor", { runId: run.runId });
      run.phase = "polling";
      run.state = "running";
      this.reportOperationProgress("monitor", run, options.onProgress);
      const results = await mapLimit(
        devicesBefore,
        this.config.monitorConcurrency,
         async (device) => this.getProbeService().probe(device, { signal: abortController.signal }),
        {
          signal: abortController.signal,
          onSettled: (_result, index) => {
            run.processed += 1;
            run.currentIndex = index + 1;
            run.currentDevice = reference(devicesBefore[index]);
            this.reportOperationProgress("monitor", run, options.onProgress);
          }
        }
      );
      results.forEach((result, index) => {
        if (!result) return;
        const known = devicesBefore[index];
        const resolved = settingsFor(known.id);
        this.monitorScheduleState.devices[String(known.id)] = scheduleStamp;
        if (result.status === "fulfilled") {
          processedIds.add(known.id);
          inventoryEvents.push(this.inventory.upsert(result.value, { resolution: "monitor-probe-succeeded" }));
        } else if (!isAbortError(result.reason)) {
          processedIds.add(known.id);
          const event = this.inventory.markUnreachable(known.id, result.reason, {
            operation: "monitor",
            detectionEnabled: resolved.effective.offlineDetectionEnabled,
            failureThreshold: resolved.effective.offlineFailureThreshold
          });
          if (event) inventoryEvents.push(event);
          errors.push(publicError(result.reason, { deviceId: known.id, ip: known.ip, operation: "monitor" }));
        }
      });
      const cancelled = abortController.signal.aborted;
      this.inventory.applyPolicies(this.policies);
      this.inventory.applyDeviceSettings(this.getDeviceSettingsResolver());
      const devices = this.inventory.list();
      const evaluatedDevices = devices.filter((device) => processedIds.has(device.id));
      const observations = !this.config.anomaly.categories || this.config.anomaly.categories.recovery !== false
        ? inventoryEvents.map((event) => {
            const resolved = settingsFor(event && event.device && event.device.id);
            const observation = availabilityObservation(event, resolved.effective) || availabilityPresentObservation(event, resolved.effective);
            return observation ? decorateDeviceRecord(observation, resolved) : null;
          }).filter(Boolean)
        : [];
      const safetyEvents = [];
      const actions = [];
      const historyUpdates = new Map();
      run.phase = cancelled ? "cancelled" : "analyzing";
      if (!cancelled) this.reportOperationProgress("monitor", run, options.onProgress);
      for (const device of evaluatedDevices) {
        const resolved = settingsFor(device.id);
        const historyUpdate = this.history.add(device, Date.now(), {
          rawRetentionHours: resolved.effective.rawRetentionHours,
          aggregateRetentionDays: resolved.effective.aggregateRetentionDays
        });
        historyUpdates.set(device.id, historyUpdate);
      }
      if (!cancelled) observations.push(...this.anomalies.evaluateFleet(evaluatedDevices, this.history).map((observation) => (
        decorateDeviceRecord(observation, settingsFor(observation.device && observation.device.id))
      )));
      for (const device of evaluatedDevices) {
        if (abortController.signal.aborted && !cancelled) break;
        const historyUpdate = historyUpdates.get(device.id);
        const resolved = settingsFor(device.id);
        if (this.configurationService && this.config.configuration && this.config.configuration.enabled && directReachable(device) && Number(device.generation) >= 2) {
          const latestSnapshot = this.configurationRepository.latest(device.id);
          const revision = device.metadata && device.metadata.configRevision;
          const needsSnapshot = !latestSnapshot || (revision !== null && revision !== undefined && revision !== latestSnapshot.configRevision);
          if (needsSnapshot) {
            try {
              const snapshot = await this.configurationService.capture(device, { signal: abortController.signal });
              const drift = this.configurationService.evaluate(device, snapshot);
              const driftObservation = this.configurationService.observation(device, drift);
              if (driftObservation) observations.push(decorateDeviceRecord(driftObservation, resolved));
            } catch (error) {
              if (!isAbortError(error)) errors.push(publicError(error, { deviceId: device.id, operation: "configuration-snapshot" }));
            }
          }
        }
        const firmwarePolicy = resolved.origins.firmwarePolicy === "global" && options.firmwarePolicy
          ? options.firmwarePolicy
          : resolved.effective.firmwarePolicy;
        const firmwareAssessment = assessFirmware(device.firmware && device.firmware.available, firmwarePolicy);
        const betaOnlyVersion = !firmwareAssessment.available.hasStableUpdate && firmwareAssessment.available.hasBetaUpdate
          ? firmwareAssessment.available.beta
          : null;
        const previousBetaVersion = this.betaFirmwareNoticeState.devices[String(device.id)] && this.betaFirmwareNoticeState.devices[String(device.id)].version;
        const showBetaNotice = this.config.showBetaFirmwareNotices === true && betaOnlyVersion && previousBetaVersion !== betaOnlyVersion;
        const firmware = !directReachable(device) || betaOnlyVersion && !showBetaNotice
          ? null
          : firmwareObservation(device, firmwarePolicy, Date.now(), { showBetaFirmwareNotices: this.config.showBetaFirmwareNotices });
        if (firmware && betaOnlyVersion) {
          this.betaFirmwareNoticeState.devices[String(device.id)] = { version: betaOnlyVersion, notifiedAt: firmware.observedAt };
        }
        if (firmware) observations.push(decorateDeviceRecord(firmware, resolved));
        const safety = !directReachable(device)
          ? { events: [], action: null, classification: "unavailable" }
          : this.temperatureSafety.evaluate(device, options.automationMode || "notify");
        safetyEvents.push(...safety.events.map((event) => decorateDeviceRecord(event, resolved)));
        observations.push(...safety.events.map((event) => decorateDeviceRecord(temperatureObservation(event), resolved)));
        if (!safety.events.length && ["warning", "critical", "hardware-critical"].includes(safety.classification)) {
          observations.push(decorateDeviceRecord(temperatureCurrentObservation(device, safety), resolved));
        }
        if (safety.action) {
          try {
            throwIfAborted(abortController.signal);
            const actionResult = await this.client.turnOffOutputs(device, safety.action.outputs, { signal: abortController.signal });
            actions.push({ ...safety.action, status: "executed", result: actionResult });
          } catch (error) {
            actions.push({ ...safety.action, status: isAbortError(error) ? "cancelled" : "failed", error: publicError(error) });
            if (!isAbortError(error)) errors.push(publicError(error, { deviceId: device.id, operation: "temperature-shutdown" }));
          }
        }
        if (historyUpdate.changes.length) {
          safetyEvents.push(decorateDeviceRecord({
            schema: "shelly-admin.change-event/1",
            kind: "baseline-warmup",
            timestamp: iso(),
            device: reference(device),
            changes: historyUpdate.changes,
            warmupSamples: this.config.anomaly.warmupSamples || 6
          }, resolved));
        }
      }
      const devicesById = Object.fromEntries(devices.map((device) => [String(device.id), device]));
      for (const collection of [observations, safetyEvents]) {
        for (const item of collection) {
          enrichSeverityUptime(item, devicesById[String(item && item.device && item.device.id)]);
        }
      }
      const firmwareSummary = this.updateFirmwareSummary(observations, evaluatedDevices, devices);
      const warmup = evaluatedDevices.filter((device) => {
        const entry = this.history.get(device.id);
        return entry && (entry.meta.samplesSinceChange || 0) < this.config.anomaly.warmupSamples;
      }).length;
      const wasCancelled = abortController.signal.aborted;
      const finalState = wasCancelled ? "cancelled" : errors.length ? "completed-with-issues" : "completed";
      run.phase = wasCancelled ? "cancelled" : errors.length ? "completedWithIssues" : "completed";
      run.state = finalState;
      run.currentDevice = null;
      run.completedAt = iso();
      const result = {
        schema: "shelly-admin.monitor-result/2",
        timestamp: iso(),
        runId: run.runId,
        action: "poll",
        state: finalState,
        durationMs: Date.now() - startedAt,
        summary: {
          devices: devices.length,
          reachable: devices.filter(directReachable).length,
          unreachable: devices.filter((device) => !directReachable(device)).length,
          processed: run.processed,
          total: run.total,
          unprocessed: Math.max(0, run.total - run.processed),
          cancelled: wasCancelled,
          observations: observations.length,
          warnings: observations.filter((observation) => observation.severity === "warning").length,
          critical: observations.filter((observation) => observation.severity === "critical").length,
          anomalies: observations.filter((observation) => ["latency-trend", "temperature-trend", "restart-pattern", "resource-trend", "electrical-observation", "latency-network-factor"].includes(observation.kind) && observation.lifecycle !== "cleared" && observation.lifecycle !== "suppressed").length,
          warmup,
          firmwareUpdates: observations.filter((observation) => observation.kind === "firmware-update" && observation.observation.eligible).length,
          safetyEvents: safetyEvents.length,
          automaticActions: actions.filter((action) => action.status === "executed").length
        },
        lifecycle: lifecycle(run, finalState),
        devices: devices.map(publicDeviceState),
        observations,
        safetyEvents,
        actions,
        inventoryEvents: inventoryEvents.filter((event) => event && event.changes && event.changes.length).map((event) => (
          decorateDeviceRecord(event, settingsFor(event.device && event.device.id))
        )),
        errors,
        stateWarnings: [...(this.stateWarnings || [])]
      };
      // An empty scheduled tick is not evidence that previous findings cleared.
      // Preserve the last verified snapshot until devices are actually observed.
      const findings = processedIds.size === 0
        ? this.currentFindings
        : buildFindings(observations, Date.now(), this.currentFindings, processedIds);
      result.summary.temperatureWarnings = findings.findingsSummary.temperatureWarnings;
      result.summary.offlineDevices = findings.findingsSummary.offlineDevices;
      result.summary.actionableFindings = findings.findingsSummary.actionable;
      result.summary.actionableAnomalies = findings.findingsSummary.actionableAnomalies;
      result.summaryText = findings.summaryText;
      result.summaryTextDe = findings.summaryTextDe;
      result.findingsSummary = findings.findingsSummary;
      result.cards = findings.cards;
      result.humanSummary = {
        text: findings.summaryText,
        textDe: findings.summaryTextDe,
        counts: { ...findings.findingsSummary }
      };
      this.currentFindings = findings;
      this.findingHistory = appendFindingHistory(this.findingHistory, observations, 200);
      // The fleet summary is added after findings/history were built: the
      // editor keeps one firmware card per device, while alert consumers
      // (dashboard, notification routing) receive one condensed entry.
      if (firmwareSummary) {
        observations.push(firmwareSummary);
        result.summary.observations = observations.length;
        result.firmwareNotification = {
          frequency: firmwareSummary.notificationFrequency,
          notify: firmwareSummary.notify === true,
          devices: firmwareSummary.firmwareSummary ? firmwareSummary.firmwareSummary.devices : 0,
          nextNotificationAt: firmwareSummary.nextNotificationAt || null
        };
      }
      // Episode ended: a later recurrence must be shown again.
      this.pruneFindingAcknowledgements();
      result.findingAcknowledgements = this.getFindingAcknowledgementState();
      // A scheduled tick without due devices changes no durable state
      // (inventory, history, findings and schedule stamps are untouched).
      // Skipping the write avoids serializing the complete state on every
      // idle tick, which matters with file-backed context stores.
      const idleScheduledTick = options.scheduled === true && run.total === 0 && processedIds.size === 0;
      if (!idleScheduledTick) await this.save();
      result.persisted = !idleScheduledTick;
      this.reportOperationProgress("monitor", run, options.onProgress, { final: true, summary: result.summary });
      return result;
    } catch (error) {
      run.phase = isAbortError(error) ? "cancelled" : "failed";
      run.state = isAbortError(error) ? "cancelled" : "failed";
      run.completedAt = iso();
      this.reportOperationProgress("monitor", run, options.onProgress, { final: true, error: publicError(error) });
      throw error;
    } finally {
      if (this.operationCoordinator) this.operationCoordinator.end("monitor", coordinationToken);
      if (this.progressCallbacks) this.progressCallbacks.delete("monitor");
      if (this.monitorAbortController === abortController) this.monitorAbortController = null;
      if (this.activeMonitorRun === run) this.activeMonitorRun = null;
    }
  }

  async maintainAdvanced(options = {}) {
    const action = options.action;
    const dryRun = options.dryRun !== false;
    if (action === "backup" && !dryRun && options.requireConfirmation !== false && options.confirmed !== true) {
      throw Object.assign(new Error("Backup creation reboots the device and requires msg.confirm === true"), { code: "ERR_CONFIRMATION_REQUIRED" });
    }
    // Fleet backup (1.1.0): allowAll without an explicit device list. Only in
    // this mode are scope, critical-device and retention options evaluated;
    // explicit device selections keep the established single-device rules.
    const fleetBackup = action === "backup" && options.allowAll === true && !hasExplicitSelectors(options.selectors);
    const fleet = fleetBackup ? normalizeFleetBackupOptions(options, dryRun) : null;
    if (!fleetBackup && action === "backup" && hasFleetBackupOptions(options)) {
      throw Object.assign(new Error("backupScope, includeCritical and keepPerDevice require a fleet backup (allowAll without devices)"), { code: "ERR_BACKUP_SCOPE" });
    }
    this.inventory.applyPolicies(this.policies);
    this.inventory.applyDeviceSettings(this.getDeviceSettingsResolver());
    const devices = selectDevices(this.inventory.list(), options.selectors, options.allowAll === true, options.deviceClass);
    if (!devices.length) throw Object.assign(new Error("No devices selected."), { code: "ERR_NO_DEVICES_SELECTED" });
    if (action === "restore-plan" && !options.backupRef) throw Object.assign(new Error("restore-plan requires msg.backupRef"), { code: "ERR_BACKUP_REFERENCE" });
    const startedAt = Date.now();
    const run = createRun("maintenance", action, devices.length);
    run.dryRun = dryRun;
    run.deviceClass = options.deviceClass || null;
    run.state = "running";
    run.phase = action === "backup" ? "planning" : "capturing";
    run.selectedTotal = devices.length;
    run.configuredTimeouts = { deviceMs: bounded(options.deviceTimeoutMs, 250, 300000, this.config.maintenanceDeviceTimeoutMs), runMs: bounded(options.runTimeoutMs, 1000, 3600000, this.config.maintenanceRunTimeoutMs) };
    // Acquire the coordinator BEFORE publishing the run: a conflicting
    // operation (ERR_BUSY) must not leave a phantom active maintenance run
    // that blocks every later maintenance action until Node-RED restarts.
    const token = this.operationCoordinator ? this.operationCoordinator.begin(action === "backup" ? "backup" : "configuration", { action, runId: run.runId }) : null;
    this.activeMaintenanceRun = run;
    const abortController = new AbortController();
    this.maintenanceAbortController = abortController;
    const results = [];
    const observations = [];
    const errors = [];
    // Fleet backup progress (1.1.0): the complete device list is known before
    // the first device is contacted, so the dashboard can show every device,
    // its state and a remaining-time estimate from the start.
    let skipReasons;
    try {
      skipReasons = fleet ? devices.map((device) => this.fleetBackupSkipReason(device, fleet)) : [];
    } catch (error) {
      // Release everything acquired above; nothing was contacted yet.
      if (this.operationCoordinator) this.operationCoordinator.end(action === "backup" ? "backup" : "configuration", token);
      this.activeMaintenanceRun = null;
      if (this.maintenanceAbortController === abortController) this.maintenanceAbortController = null;
      throw error;
    }
    if (fleet) {
      run.fleetBackup = {
        scope: fleet.scope, includeCritical: fleet.includeCritical, keepPerDevice: fleet.keepPerDevice, dryRun,
        devices: devices.map((device, index) => ({
          id: String(device.id), name: device.name || null, critical: isCriticalDevice(device),
          state: skipReasons[index] ? "skipped" : "pending", reason: skipReasons[index] || null,
          phase: null, error: null, durationMs: null, cleanupDeleted: null, startedAt: null
        }))
      };
    }
    try {
      for (let index = 0; index < devices.length; index += 1) {
        throwIfAborted(abortController.signal);
        const device = devices[index];
        run.currentIndex = index + 1;
        run.currentDevice = reference(device);
        run.phase = action === "backup" ? (dryRun ? "planning" : "creating") : action === "restore-plan" ? "planning" : "capturing";
        this.reportMaintenanceProgress(run, options.onProgress);
        // Fleet backup: devices that must not or need not be backed up are
        // reported as skipped without contacting them.
        const skipReason = fleet ? skipReasons[index] : null;
        const fleetEntry = fleet ? run.fleetBackup.devices[index] : null;
        if (skipReason) {
          results.push({ device: reference(device), action, dryRun, status: "skipped", reason: skipReason, critical: isCriticalDevice(device), completedAt: iso() });
          run.processed = results.length;
          this.reportMaintenanceProgress(run, options.onProgress);
          continue;
        }
        if (fleetEntry) {
          fleetEntry.state = "running";
          fleetEntry.phase = dryRun ? "planning" : "creating";
          fleetEntry.startedAt = Date.now();
          this.reportMaintenanceProgress(run, options.onProgress);
        }
        try {
          let response;
          if (action === "backup") {
            response = await this.backupService.create(device, {
              ...options,
              dryRun,
              encrypt: options.encrypt !== false,
              signal: abortController.signal,
              onProgress: (progress) => {
                run.phase = progress.phase;
                if (fleetEntry && progress && progress.phase) fleetEntry.phase = progress.phase;
                this.reportMaintenanceProgress(run, options.onProgress, { backupProgress: progress });
              }
            });
            if (fleet && !dryRun && response && response.backup && response.backup.id) {
              if (fleetEntry) { fleetEntry.phase = "verifying"; this.reportMaintenanceProgress(run, options.onProgress); }
              response = await this.verifyAndCleanupFleetBackup(device, response, fleet);
            }
          } else if (action === "restore-plan") {
            response = await this.backupService.restorePlan(device, options.backupRef, { signal: abortController.signal });
          } else if (action === "set-baseline") {
            if (!dryRun) {
              let snapshot = this.configurationRepository.latest(device.id);
              if (!snapshot) snapshot = await this.configurationService.capture(device, { signal: abortController.signal });
              this.configurationRepository.setBaseline(device.id, options.snapshotId || snapshot.id);
              response = { schema: "shelly-admin.configuration-baseline-result/1", timestamp: iso(), device: reference(device), baseline: this.configurationRepository.baseline(device.id) };
            } else {
              response = { schema: "shelly-admin.configuration-baseline-plan/1", timestamp: iso(), device: reference(device), snapshotId: options.snapshotId || null, dryRun: true };
            }
          } else {
            const snapshot = await this.configurationService.capture(device, { signal: abortController.signal, setBaseline: options.setBaseline === true });
            const drift = this.configurationService.evaluate(device, snapshot);
            const observation = this.configurationService.observation(device, drift);
            if (observation) observations.push(decorateDeviceRecord(observation, this.resolveDeviceSettings(device.id)));
            response = { schema: "shelly-admin.configuration-result/1", timestamp: iso(), device: reference(device), snapshot, drift, observation };
          }
          results.push({
            device: reference(device),
            action,
            dryRun,
            status: dryRun && action === "backup" ? response && response.eligible === false ? "unsupported" : "dry-run" : "completed",
            ...(dryRun && action === "backup" && response && response.eligible === false ? { reason: backupUnsupportedReason(response) } : {}),
            ...(fleet ? { critical: isCriticalDevice(device) } : {}),
            response,
            completedAt: iso()
          });
        } catch (error) {
          // In a fleet run a device without native backup support is an
          // expected capability result, not a failure of the run.
          if (fleet && error && error.code === "ERR_BACKUP_UNSUPPORTED") {
            results.push({ device: reference(device), action, dryRun, status: "unsupported", reason: backupUnsupportedReason(error.details), critical: isCriticalDevice(device), completedAt: iso() });
            finishFleetBackupDevice(run.fleetBackup, device.id, results[results.length - 1]);
            run.processed = results.length;
            this.reportMaintenanceProgress(run, options.onProgress);
            continue;
          }
          const serialized = publicError(error, { operation: action, deviceId: device.id, ip: device.ip });
          errors.push(serialized);
          results.push({ device: reference(device), action, dryRun, status: "failed", error: serialized, completedAt: iso() });
          finishFleetBackupDevice(run.fleetBackup, device.id, results[results.length - 1]);
          if (options.failFast) break;
          run.processed = results.length;
          this.reportMaintenanceProgress(run, options.onProgress);
          continue;
        }
        finishFleetBackupDevice(run.fleetBackup, device.id, results[results.length - 1]);
        run.processed = results.length;
        this.reportMaintenanceProgress(run, options.onProgress);
      }
      const failed = results.filter((item) => item.status === "failed").length;
      const unsupported = results.filter((item) => item.status === "unsupported").length;
      const fleetSkipped = results.filter((item) => item.status === "skipped").length;
      // Fleet backups: skipped and unsupported devices are expected (Gen1,
      // offline, current backup, excluded critical device), not issues.
      const finalState = abortController.signal.aborted ? "cancelled" : failed || (unsupported && !fleet) ? "completed-with-issues" : "completed";
      run.state = finalState;
      run.phase = finalState === "completed-with-issues" ? "completedWithIssues" : finalState;
      run.completedAt = iso();
      run.currentDevice = null;
      const summary = {
        selected: devices.length,
        processed: results.length,
        completed: results.length - failed - unsupported - fleetSkipped,
        failed,
        unsupported,
        errors: failed,
        timeouts: errors.filter(isTimeoutError).length,
        skipped: unsupported + fleetSkipped + results.filter((item) => item.reason === "tls-already-verified").length,
        dryRun: results.filter((item) => item.status === "dry-run").length,
        checked: 0,
        eligible: results.filter((item) => item.response && item.response.eligible).length,
        updated: action === "backup" ? results.filter((item) => item.status === "completed").length : 0,
        outcome: finalState,
        ...(fleet ? {
          wouldBackUp: dryRun ? results.filter((item) => item.status === "dry-run").length : 0,
          criticalExcluded: results.filter((item) => item.reason === "critical-excluded").length,
          cleanedUp: results.reduce((sum, item) => sum + (item.response && item.response.cleanup && item.response.cleanup.deleted || 0), 0)
        } : {})
      };
      const result = {
        schema: "shelly-admin.maintenance-result/1",
        timestamp: iso(),
        runId: run.runId,
        action,
        state: finalState,
        dryRun,
        rolling: true,
        maxSimultaneouslyUnavailable: 1,
        durationMs: Date.now() - startedAt,
        configuredTimeouts: run.configuredTimeouts,
        summary,
        completion: { outcome: finalState, processed: results.length, total: devices.length, unprocessed: Math.max(0, devices.length - results.length), errors: errors.map((error) => ({ device: error.deviceId ? { id: error.deviceId } : null, error })), timeouts: [] },
        results,
        observations,
        errors,
        ...(fleet ? { fleetBackup: { scope: fleet.scope, includeCritical: fleet.includeCritical, keepPerDevice: fleet.keepPerDevice } } : {}),
        lifecycle: lifecycle(run, finalState)
      };
      this.maintenanceHistory = appendMaintenanceHistory(this.maintenanceHistory, result, 100);
      await this.save();
      this.reportMaintenanceProgress(run, options.onProgress, { final: true });
      return result;
    } finally {
      if (this.operationCoordinator) this.operationCoordinator.end(action === "backup" ? "backup" : "configuration", token);
      this.activeMaintenanceRun = null;
      if (this.maintenanceAbortController === abortController) this.maintenanceAbortController = null;
    }
  }

  /**
   * Fleet backup pre-filter. Returns a skip reason or null when the device is
   * to be backed up. No device is contacted here.
   */
  fleetBackupSkipReason(device, fleet) {
    if (Number(device.generation) < 2) return "generation-1";
    if (device.reachable === false || device.confirmedOffline === true) return "offline";
    if (isCriticalDevice(device) && !fleet.includeCritical) return "critical-excluded";
    if (fleet.scope === "missing-or-stale" && this.backupService && this.backupService.freshness) {
      const freshness = this.backupService.freshness(device.id);
      if (freshness && freshness.state === "fresh") return "backup-current";
    }
    return null;
  }

  /**
   * After a fleet backup: re-read the stored archive (SHA-256 check) and only
   * then, when requested, remove older local backups of this device. A failed
   * verification never deletes anything; a failed cleanup never turns the
   * successful backup into a failure.
   */
  async verifyAndCleanupFleetBackup(device, response, fleet) {
    const id = response.backup.id;
    try {
      await this.backupRepository.readArchive(id);
    } catch (error) {
      // Never advertise an archive that failed its checksum as restorable.
      await this.backupRepository.deleteBackups([id], { keepOnePerDevice: false }).catch(() => null);
      throw Object.assign(new Error(`Stored backup of ${device.id} failed verification`), { code: "ERR_BACKUP_VERIFY", cause: error });
    }
    const result = { ...response, archiveVerified: true, cleanup: null };
    if (fleet.keepPerDevice) {
      try {
        result.cleanup = { keepPerDevice: fleet.keepPerDevice, ...(await this.backupRepository.pruneDevice(device.id, fleet.keepPerDevice, { protectIds: [id] })) };
      } catch (error) {
        result.cleanup = { keepPerDevice: fleet.keepPerDevice, deleted: 0, error: publicError(error, { operation: "backup-cleanup", deviceId: device.id }) };
      }
    }
    return result;
  }

  async maintainCertificates(options = {}) {
    const action = options.action || "tls-plan";
    const preparationOnly = action === "tls-prepare";
    const dryRun = action === "tls-plan" || action === "tls-renew" && options.dryRun !== false || options.dryRun === true;
    const deploymentMode = normalizeTlsDeploymentMode(options.deploymentMode || options.tlsDeploymentMode, action);
    if (deploymentMode !== "selected" && options.allowAll !== true) {
      throw Object.assign(new Error("Fleet-wide TLS deployment requires explicit allowAll === true"), { code: "ERR_TLS_FLEET_SCOPE" });
    }
    if (!dryRun && options.requireConfirmation !== false && options.confirmed !== true) {
      throw Object.assign(new Error("TLS certificate issuance or deployment requires msg.confirm === true"), { code: "ERR_CONFIRMATION_REQUIRED" });
    }
    this.inventory.applyPolicies(this.policies);
    this.inventory.applyDeviceSettings(this.getDeviceSettingsResolver());
    const devices = selectDevices(this.inventory.list(), options.selectors, options.allowAll === true, options.deviceClass);
    if (!devices.length) throw Object.assign(new Error("No devices selected."), { code: "ERR_NO_DEVICES_SELECTED" });

    const startedAt = Date.now();
    const run = createRun("maintenance", action, devices.length);
    run.dryRun = dryRun;
    run.deploymentMode = deploymentMode;
    run.deviceClass = options.deviceClass || null;
    run.state = "running";
    run.phase = "planning";
    run.selectedTotal = devices.length;
    run.configuredTimeouts = {
      deviceMs: bounded(options.deviceTimeoutMs, 1000, 600000, this.config.tlsAutomation.rebootTimeoutMs),
      runMs: bounded(options.runTimeoutMs, 1000, 3600000, this.config.maintenanceRunTimeoutMs)
    };
    // Acquire the coordinator BEFORE publishing the run (see maintainAdvanced):
    // an ERR_BUSY here previously left activeMaintenanceRun set forever.
    const token = this.operationCoordinator ? this.operationCoordinator.begin("tls", { action, runId: run.runId }) : null;
    this.activeMaintenanceRun = run;
    const abortController = new AbortController();
    this.maintenanceAbortController = abortController;
    const results = [];
    const errors = [];
    const failFast = options.failFast === true;
    let stopReason = null;
    try {
      for (let index = 0; index < devices.length; index += 1) {
        throwIfAborted(abortController.signal);
        const device = devices[index];
        run.currentIndex = index + 1;
        run.currentDevice = reference(device);
        run.phase = dryRun ? "planning" : "preflight";
        this.reportMaintenanceProgress(run, options.onProgress);
        let preflightPlan = null;
        let stopAfterDevice = false;
        try {
          const shared = {
            ...options,
            signal: abortController.signal,
            certificate: options.certificate,
            inventoryDevices: this.inventory.list(),
            rebootTimeoutMs: options.rebootTimeoutMs || this.config.tlsAutomation.rebootTimeoutMs,
            onProgress: (progress) => {
              run.phase = progress.phase || run.phase;
              this.reportMaintenanceProgress(run, options.onProgress, { tlsProgress: progress });
            }
          };
          let response;
          let status;
          let reason = null;
          let outcome = null;
          if (dryRun) {
            response = await tlsReadOnlyPlanWithDeadline(this.tlsCertificateService.plan(device, shared), abortController, run.configuredTimeouts.runMs, run.startedAt);
            if (response.eligible) {
              status = "dry-run";
              outcome = "planned";
            } else {
              ({ status, outcome, reason } = tlsPlanDisposition(response));
            }
          } else {
            if (preparationOnly) {
              run.phase = "checking-certificate-preparation";
              this.reportMaintenanceProgress(run, options.onProgress);
              preflightPlan = await this.tlsCertificateService.plan(device, shared);
              if (!preflightPlan.preparationEligible) {
                response = preflightPlan;
                ({ status, outcome, reason } = tlsPreparationDisposition(preflightPlan));
              } else {
                response = await this.tlsCertificateService.prepare(device, shared);
                status = "completed";
                outcome = "prepared-manual-upload";
                reason = "manual-upload-required";
              }
            } else if (deploymentMode !== "selected") {
              run.phase = "checking-current-tls";
              this.reportMaintenanceProgress(run, options.onProgress);
              preflightPlan = await this.tlsCertificateService.plan(device, shared);
              if (deploymentMode === "missing-only" && isTlsAlreadySecure(preflightPlan)) {
                response = preflightPlan;
                status = "skipped";
                reason = "tls-already-verified";
                outcome = "already-secure";
              } else if (!preflightPlan.eligible) {
                if (preflightPlan.capability && preflightPlan.capability.supported === false && preflightPlan.preparationEligible === true) {
                  response = await this.tlsCertificateService.prepare(device, shared);
                  status = "completed";
                  outcome = "prepared-manual-upload";
                  reason = "manual-upload-required";
                } else {
                  response = preflightPlan;
                  ({ status, outcome, reason } = tlsPlanDisposition(preflightPlan));
                }
              }
            }
            if (!status && !preparationOnly) {
              const deployed = await this.tlsCertificateService.deploy(device, shared);
              run.phase = "rechecking-https";
              this.reportMaintenanceProgress(run, options.onProgress);
              let recheck = null;
              let recheckError = null;
              try {
                recheck = await this.tlsCertificateService.plan(device, shared);
              } catch (error) {
                recheckError = publicError(error, { operation: "tls-recheck", deviceId: device.id, ip: device.ip });
              }
              response = {
                ...deployed,
                deploymentMode,
                recheck,
                recheckError,
                tlsStatus: tlsStatusFromDeployment(deployed, recheck)
              };
              status = "completed";
              outcome = "updated";
            }
          }
          results.push({
            device: reference(device),
            action,
            dryRun,
            deploymentMode,
            status,
            outcome,
            reason,
            response,
            completedAt: iso()
          });
        } catch (error) {
          const serialized = publicError(error, { operation: action, deviceId: device.id, ip: device.ip });
          errors.push(serialized);
          results.push({
            device: reference(device),
            action,
            dryRun,
            deploymentMode,
            status: "failed",
            outcome: tlsFailureOutcome(serialized),
            reason: serialized.code || "tls-deployment-failed",
            response: preflightPlan,
            error: serialized,
            completedAt: iso()
          });
          if (failFast && !dryRun) {
            stopAfterDevice = true;
            stopReason = "fail-fast";
          }
        }
        applyTlsRunSummary(run, summarizeTlsResults(results, devices.length, errors, dryRun));
        this.reportMaintenanceProgress(run, options.onProgress);
        if (stopAfterDevice) break;
      }
      const summary = summarizeTlsResults(results, devices.length, errors, dryRun);
      const unprocessedResults = devices.slice(summary.processed).map((device) => ({
        device: reference(device),
        action,
        dryRun,
        deploymentMode,
        status: "not-processed",
        outcome: "not-processed",
        reason: abortController.signal.aborted ? "cancelled" : stopReason || "run-ended-before-device",
        response: null,
        completedAt: null
      }));
      const allResults = [...results, ...unprocessedResults];
      const hasBlocked = results.some((item) => ["dns-gate-failed", "not-eligible"].includes(item.outcome));
      const finalState = abortController.signal.aborted
        ? "cancelled"
        : summary.failed || summary.unprocessed || hasBlocked ? "completed-with-issues" : "completed";
      run.state = finalState;
      run.phase = finalState === "completed-with-issues" ? "completedWithIssues" : finalState;
      run.completedAt = iso();
      run.currentDevice = null;
      summary.outcome = finalState;
      applyTlsRunSummary(run, summary);
      const result = {
        schema: "shelly-admin.maintenance-result/1",
        timestamp: iso(),
        runId: run.runId,
        action,
        deploymentMode,
        state: finalState,
        dryRun,
        rolling: true,
        maxSimultaneouslyUnavailable: 1,
        durationMs: Date.now() - startedAt,
        configuredTimeouts: run.configuredTimeouts,
        summary,
        completion: {
          outcome: finalState,
          selected: devices.length,
          processed: summary.processed,
          completed: summary.completed,
          updated: summary.updated,
          prepared: summary.prepared,
          manualUploadRequired: summary.manualUploadRequired,
          failed: summary.failed,
          unsupported: summary.unsupported,
          skipped: summary.skipped,
          alreadySecure: summary.alreadySecure,
          verified: summary.verified,
          rechecked: summary.rechecked,
          total: devices.length,
          unprocessed: summary.unprocessed,
          unprocessedDevices: unprocessedResults.map((item) => item.device),
          errors: errors.map((error) => ({ device: error.deviceId ? { id: error.deviceId } : null, error })),
          timeouts: errors.filter(isTimeoutError).map((error) => ({ device: error.deviceId ? { id: error.deviceId } : null, error }))
        },
        results: allResults,
        observations: [],
        errors,
        lifecycle: lifecycle(run, finalState, tlsLifecycleCounters(summary))
      };
      this.maintenanceHistory = appendMaintenanceHistory(this.maintenanceHistory, result, 100);
      await this.save();
      this.reportMaintenanceProgress(run, options.onProgress, { final: true });
      return result;
    } finally {
      if (this.operationCoordinator) this.operationCoordinator.end("tls", token);
      this.activeMaintenanceRun = null;
      if (this.maintenanceAbortController === abortController) this.maintenanceAbortController = null;
    }
  }

  /** Dedicated, sequential auth operation; guarded by the existing fleet coordinator. */
  // Every credential update uses the same serialized read/modify/write path.
  // Failed writes never change the in-memory resolver or node credentials.
  saveAuthCredentials(transform) {
    const pending = (this.credentialWriteQueue || Promise.resolve()).catch(() => {}).then(async () => {
      const add = this.RED && this.RED.nodes && this.RED.nodes.addCredentials;
      if (typeof add !== "function" || !this.node || !this.node.id) {
        throw Object.assign(new Error("Secure Node-RED credential storage unavailable."), { code: "ERR_AUTH_CREDENTIAL_STORE" });
      }
      const updated = transform(this.authCredentials);
      if (!updated) return false;
      await Promise.resolve(add.call(this.RED.nodes, this.node.id, updated));
      this.authCredentials = updated;
      this.node.credentials = updated;
      this.credentialResolver.authOverrides = parseObject(updated.deviceAuthOverrides);
      this.credentialResolver.setDefaultPassword(updated.password || "");
      return true;
    });
    this.credentialWriteQueue = pending;
    return pending;
  }

  async reconcileCredentialFallback(target, host, fallback, primary) {
    // A host lookup takes precedence over untrusted request body IDs. Save
    // only this endpoint's credentials, never edit a shared named profile.
    const known = this.inventory && this.inventory.find(host);
    const id = known && known.id || (target && typeof target === "object" && target.ip === host && target.id) || host;
    try {
      const saved = await this.saveAuthCredentials((current) => {
        const general = { username: current.username || "admin", password: current.password || "" };
        const resolved = this.credentialResolver.resolve(known || target || host);
        // A rotation or another fallback may have won the race while the
        // HTTP request was running: never replace a newer credential.
        if (general.username !== fallback.username || general.password !== fallback.password ||
          resolved.username !== primary.username || resolved.password !== primary.password) {
          if (resolved.username === general.username && resolved.password === general.password) return null;
          throw Object.assign(new Error("Credential changed during verification."), { code: "ERR_AUTH_CREDENTIAL_CHANGED" });
        }
        const overrides = parseObject(current.deviceAuthOverrides);
        overrides[id] = { username: fallback.username, password: fallback.password };
        return { ...current, deviceAuthOverrides: JSON.stringify(overrides) };
      });
      return saved ? "saved" : "already-current";
    } catch (_error) {
      // Do not expose Node-RED store failures or any of its raw arguments.
      throw Object.assign(new Error("Verified fallback could not be saved securely."), { code: "ERR_AUTH_CREDENTIAL_STORE" });
    }
  }

  async manageDeviceAuth(options = {}) {
    await this.ready;
    // The general config password may only move after a fully verified fleet
    // rotation. Never treat a selected subset as proof about other devices.
    if (options.updateConfigPassword === true && (options.action !== "auth-rotate" || options.allowAll !== true ||
      Array.isArray(options.selectors) && options.selectors.length > 0)) {
      throw Object.assign(new Error("Config password synchronization requires Rotate all devices."), { code: "ERR_AUTH_CONFIG_SCOPE" });
    }
    if (options.dryRun === false && !["auth-audit", "auth-verify"].includes(options.action)) {
      if (!this.RED || !this.RED.nodes || typeof this.RED.nodes.addCredentials !== "function" || !this.node || !this.node.id) {
        throw Object.assign(new Error("Secure Node-RED credentials unavailable."), { code: "ERR_AUTH_CREDENTIAL_STORE" });
      }
    }
    const token = this.operationCoordinator.begin("device-auth", { action: options.action });
    try {
      const result = await runDeviceAuth({
        client: this.client, inventory: this.inventory,
        action: options.action, selectors: options.selectors, allowAll: options.allowAll,
        dryRun: options.dryRun, confirm: options.confirm, confirmRemove: options.confirmRemove,
        confirmAllRemove: options.confirmAllRemove, allowHttp: options.allowHttp, fallbackToHttp: options.fallbackToHttp,
        password: options.password,
        onProgress: options.onProgress,
        persist: async (device, credentials) => {
          await this.saveAuthCredentials((current) => {
            const overrides = parseObject(current.deviceAuthOverrides);
            overrides[device.id] = credentials || { username: "admin", password: "" };
            return { ...current, deviceAuthOverrides: JSON.stringify(overrides) };
          });
        }
      });
      result.configPasswordSync = { requested: options.updateConfigPassword === true, state: "not-requested" };
      if (options.updateConfigPassword !== true) return result;
      // Persist overrides per-device as before, even in partial runs. This
      // additional default-credential commit is all-or-nothing and happens
      // strictly AFTER the last device is verified and its override saved.
      const complete = options.dryRun === false && result.summary.selected > 0 &&
        result.summary.processed === result.summary.selected &&
        result.summary.updated === result.summary.selected && result.summary.failed === 0 &&
        result.results.every((row) => row.outcome === "updated" && row.before === "enabled" &&
          row.after === "enabled" && row.verified === true && row.credentialSaved === true);
      if (!complete) {
        result.configPasswordSync.state = options.dryRun !== false ? "dry-run" : "withheld";
        if (options.dryRun === false) result.state = "completed-with-issues";
        return result;
      }
      try {
        await this.saveAuthCredentials((current) => ({ ...current, password: options.password }));
        result.configPasswordSync.state = "updated";
      } catch (_error) {
        // No secret, raw exception, or password enters status/output.
        result.configPasswordSync.state = "failed";
        result.configPasswordSync.code = "ERR_AUTH_CONFIG_SAVE";
        result.state = "completed-with-issues";
      }
      return result;
    } finally {
      this.operationCoordinator.end("device-auth", token);
    }
  }

  async maintain(options = {}) {
    await this.ready;
    if (this.activeMaintenanceRun) {
      const error = new Error("A maintenance run is already active.");
      error.code = "ERR_BUSY";
      error.retryable = true;
      error.details = { activeRun: { ...this.activeMaintenanceRun } };
      throw error;
    }
    const action = options.action || "check";
    if (["tls-plan", "tls-deploy", "tls-renew", "tls-prepare"].includes(action)) return this.maintainCertificates({ ...options, action });
    if (["backup", "restore-plan", "snapshot", "drift-check", "set-baseline"].includes(action)) return this.maintainAdvanced({ ...options, action });
    if (!["check", "update", "reboot"].includes(action)) {
      throw Object.assign(new Error(`Unsupported maintenance action: ${action}`), { code: "ERR_MAINTENANCE_ACTION" });
    }
    this.inventory.applyPolicies(this.policies);
    this.inventory.applyDeviceSettings(this.getDeviceSettingsResolver());
    const dryRun = options.dryRun !== false;
    const devices = selectDevices(this.inventory.list(), options.selectors, options.allowAll === true, options.deviceClass);
    if (!devices.length) {
      const error = new Error("No devices selected. Provide exact device IDs/IPs, a deviceClass, or explicitly enable all-device selection.");
      error.code = "ERR_NO_DEVICES_SELECTED";
      throw error;
    }
    if (["update", "reboot"].includes(action) && !dryRun && options.requireConfirmation !== false && options.confirmed !== true) {
      const error = new Error("Destructive maintenance requires msg.confirm === true");
      error.code = "ERR_CONFIRMATION_REQUIRED";
      throw error;
    }

    const startedAt = Date.now();
    const policy = normalizeFirmwarePolicy(options.firmwarePolicy || this.config.firmwarePolicy);
    const runTimeoutMs = bounded(options.runTimeoutMs, 1000, 3600000, this.config.maintenanceRunTimeoutMs);
    const deviceTimeoutMs = bounded(options.deviceTimeoutMs, 250, 300000, this.config.maintenanceDeviceTimeoutMs);
    const firmwareCheckTimeoutMs = resolveFirmwareCheckTimeoutMs(options.firmwareCheckTimeoutMs, this.config.firmwareCheckTimeoutMs);
    const timeoutForFirmwareDevice = (device) => this.resolveDeviceSettings(device.id).effective.firmwareCheckTimeoutMs || firmwareCheckTimeoutMs;
    const run = {
      runId: `maintenance-${startedAt}-${Math.random().toString(36).slice(2, 10)}`,
      operation: "maintenance",
      action,
      deviceClass: options.deviceClass || null,
      state: "started",
      dryRun,
      firmwarePolicy: policy,
      startedAt: iso(startedAt),
      selectedTotal: devices.length,
      total: devices.length,
      processed: 0,
      checked: 0,
      eligible: 0,
      skipped: 0,
      updated: 0,
      failed: 0,
      timeouts: 0,
      updateProcessed: 0,
      updateTotal: action === "update" ? 0 : devices.length,
      phase: "starting",
      currentDevice: null,
      configuredTimeouts: { firmwareCheckMs: firmwareCheckTimeoutMs, deviceMs: deviceTimeoutMs, runMs: runTimeoutMs }
    };
    this.activeMaintenanceRun = run;
    const abortController = new AbortController();
    this.maintenanceAbortController = abortController;
    if (!this.progressCallbacks) this.progressCallbacks = new Map();
    this.progressCallbacks.set("maintenance", options.onProgress);
    const resultById = new Map();
    const errors = [];
    const observations = [];
    const inventoryEvents = [];
    const plannedUpdates = [];
    let termination = null;
    let mutationDeadline = Number.POSITIVE_INFINITY;
    let coordinationToken = null;
    this.reportMaintenanceProgress(run, options.onProgress);

    const recordReachabilitySuccess = (device, response) => {
      const resolved = this.resolveDeviceSettings(device.id);
      if (response && response.validation && response.validation.inventoryEvent) {
        const event = response.validation.inventoryEvent;
        delete response.validation.inventoryEvent;
        inventoryEvents.push(event);
        const observation = availabilityObservation(event, resolved.effective);
        if (observation) observations.push(decorateDeviceRecord(observation, resolved));
      } else if (this.inventory && typeof this.inventory.markReachable === "function") {
        const event = this.inventory.markReachable(device.id, { resolution: "maintenance-request-succeeded" });
        if (event) {
          inventoryEvents.push(event);
          const observation = availabilityObservation(event, resolved.effective);
          if (observation) observations.push(decorateDeviceRecord(observation, resolved));
        }
      }
    };
    const recordFailure = (device, operation, error, base = {}) => {
      const resolved = this.resolveDeviceSettings(device.id);
      const effectiveError = operation === "check" && isTimeoutError(error)
        ? firmwareCheckTimeout(device, firmwareCheckTimeoutMs, error)
        : error;
      const serialized = publicError(effectiveError, { deviceId: device.id, ip: device.ip, operation });
      errors.push(serialized);
      if (isReachabilityError(serialized) && this.inventory && typeof this.inventory.markUnreachable === "function") {
        const event = this.inventory.markUnreachable(device.id, effectiveError, {
          operation: `maintenance-${operation}`,
          detectionEnabled: resolved.effective.offlineDetectionEnabled,
          failureThreshold: resolved.effective.offlineFailureThreshold
        });
        if (event) {
          inventoryEvents.push(event);
          const observation = availabilityObservation(event, resolved.effective);
          if (observation) observations.push(decorateDeviceRecord(observation, resolved));
        }
      }
      return { ...base, status: "failed", completedAt: iso(), error: serialized };
    };
    const updateRunSummary = () => {
      const results = orderedResults(devices, resultById);
      run.summary = summarizeMaintenance(results, devices.length, {
        checked: run.checked,
        eligible: run.eligible,
        updateProcessed: run.updateProcessed,
        updateTotal: run.updateTotal
      });
      run.skipped = run.summary.skipped;
      run.updated = run.summary.updated;
      run.failed = run.summary.failed;
      run.timeouts = run.summary.timeouts;
      return results;
    };

    try {
      if (this.operationCoordinator) coordinationToken = this.operationCoordinator.begin("maintenance", { action, runId: run.runId });
      if (action === "update") {
        // Phase 1 is read-only and always checks every selected device before
        // any update, stagger delay, restart wait or validation is allowed.
        run.phase = "checking";
        run.state = "running";
        for (let index = 0; index < devices.length; index += 1) {
          const device = devices[index];
          const resolved = this.resolveDeviceSettings(device.id);
          const devicePolicy = resolved.origins.firmwarePolicy === "global" && options.firmwarePolicy
            ? normalizeFirmwarePolicy(options.firmwarePolicy)
            : resolved.effective.firmwarePolicy;
          if (abortController.signal.aborted) {
            const aborted = publicError(Object.assign(new Error("Maintenance run was aborted."), { code: "ERR_ABORTED" }), { operation: "check", runId: run.runId });
            errors.push(aborted);
            termination = { code: aborted.code, reason: "abort-signal", phase: "aborted" };
            break;
          }
          run.currentDevice = reference(device);
          run.currentIndex = index + 1;
          run.processed = run.checked;
          run.total = devices.length;
          this.reportMaintenanceProgress(run, options.onProgress);
          const base = { device: reference(device), action, dryRun, startedAt: iso(), checkStatus: "checking" };
          let item;
          try {
            const check = await withTimeout(
              () => this.client.checkForUpdate(device, { timeoutMs: timeoutForFirmwareDevice(device), signal: abortController.signal }),
              timeoutForFirmwareDevice(device),
              { message: `check timed out for ${device.id} after ${firmwareCheckTimeoutMs} ms`, signal: abortController.signal }
            );
            const firmware = assessFirmware(check.available, devicePolicy);
            const checkedDevice = { ...device, firmware: { ...(device.firmware || {}), available: check.available } };
            const condition = evaluateCondition(checkedDevice, options.condition, devicePolicy);
            const response = { ...check, firmware };
            if (!firmware.eligible) {
              item = { ...base, checkStatus: "checked", eligibilityStatus: "skipped", status: "skipped", reason: "no-policy-eligible-update", condition, response, completedAt: iso() };
            } else if (!condition.met) {
              item = { ...base, checkStatus: "checked", eligibilityStatus: "eligible", status: "skipped", reason: "condition-not-met", condition, response, completedAt: iso() };
            } else {
              item = {
                ...base,
                checkStatus: "checked",
                eligibilityStatus: "eligible",
                updateStatus: dryRun ? "planned" : "pending",
                status: dryRun ? "dry-run" : "eligible",
                condition,
                response,
                ...(dryRun ? { planned: plannedAction(action, { ...options, firmwarePolicy: devicePolicy }) } : {}),
                completedAt: dryRun ? iso() : null
              };
              plannedUpdates.push({
                device: reference(device),
                selectedChannel: firmware.selectedChannel,
                selectedVersion: firmware.selectedVersion,
                status: dryRun ? "planned" : "eligible"
              });
            }
            recordReachabilitySuccess(device, response);
          } catch (error) {
            item = recordFailure(device, "check", error, base);
            if (item.error.code === "ERR_ABORTED") termination = { code: item.error.code, reason: "abort-signal", phase: "aborted", device: reference(device) };
          }
          resultById.set(device.id, item);
          run.checked += 1;
          run.eligible = orderedResults(devices, resultById).filter((value) => value.eligibilityStatus === "eligible").length;
          run.processed = run.checked;
          updateRunSummary();
          this.reportMaintenanceProgress(run, options.onProgress);
          if (termination) break;
        }

        const candidates = devices.filter((device) => {
          const item = resultById.get(device.id);
          return item && item.eligibilityStatus === "eligible" && item.reason !== "condition-not-met";
        });
        run.updateTotal = candidates.length;
        run.processed = 0;
        run.total = candidates.length;
        run.currentIndex = null;
        run.currentDevice = null;
        updateRunSummary();
        if (!termination) {
          run.phase = dryRun ? "planned" : "eligible";
          this.reportMaintenanceProgress(run, options.onProgress, { plannedUpdates });
        }

        if (!dryRun && !termination) {
          mutationDeadline = Date.now() + runTimeoutMs;
          for (let index = 0; index < candidates.length; index += 1) {
            const device = candidates[index];
            const previous = resultById.get(device.id);
            const devicePolicy = previous && previous.response && previous.response.firmware && previous.response.firmware.policy || policy;
            if (abortController.signal.aborted) {
              const aborted = publicError(Object.assign(new Error("Maintenance run was aborted."), { code: "ERR_ABORTED" }), { operation: action, runId: run.runId });
              errors.push(aborted);
              termination = { code: aborted.code, reason: "abort-signal", phase: "aborted" };
              break;
            }
            const remainingMs = mutationDeadline - Date.now();
            if (remainingMs <= 0) {
              const timeout = maintenanceTimeout("Maintenance run reached its configured wall-clock timeout.", runTimeoutMs);
              errors.push(publicError(timeout, { operation: action, runId: run.runId }));
              termination = { code: timeout.code, reason: "run-timeout", phase: "timedOut" };
              break;
            }
            run.phase = "updating";
            run.currentDevice = reference(device);
            run.currentIndex = index + 1;
            run.processed = run.updateProcessed;
            run.total = candidates.length;
            this.reportMaintenanceProgress(run, options.onProgress);
            let item;
            try {
              const actionTimeoutMs = Math.max(deviceTimeoutMs, (Number(options.validationTimeoutSeconds) || 180) * 1000 + (Number(options.waitBeforeValidationSeconds) || 5) * 1000 + 10000);
              const timeoutMs = Math.min(actionTimeoutMs, Math.max(1, remainingMs));
              const response = await withTimeout(
                () => this.executeMaintenanceDevice(device, action, {
                  ...options,
                  firmwarePolicy: devicePolicy,
                  firmwareCheckTimeoutMs,
                  signal: abortController.signal,
                  precheck: previous.response.check || previous.response,
                  firmware: previous.response.firmware
                }),
                timeoutMs,
                { message: `${action} timed out for ${device.id} after ${timeoutMs} ms`, signal: abortController.signal }
              );
              if (action === "update" && response.reconciliation && response.reconciliation.terminalState !== "succeeded") {
                const reconciliationError = new Error(`Firmware update ended as ${response.reconciliation.terminalState}`);
                reconciliationError.code = "ERR_OTA_RECONCILIATION";
                reconciliationError.retryable = ["timed-out", "indeterminate"].includes(response.reconciliation.terminalState);
                reconciliationError.details = { reconciliation: response.reconciliation, validation: response.validation };
                throw reconciliationError;
              }
              item = { ...previous, status: "updated", updateStatus: "updated", completedAt: iso(), response };
              recordReachabilitySuccess(device, response);
            } catch (error) {
              item = recordFailure(device, action, error, { ...previous, updateStatus: "failed" });
              if (item.error.code === "ERR_ABORTED") termination = { code: item.error.code, reason: "abort-signal", phase: "aborted", device: reference(device) };
              else if (item.error.code === "ETIMEDOUT" && Date.now() >= mutationDeadline) termination = { code: item.error.code, reason: "run-timeout", phase: "timedOut", device: reference(device) };
            }
            resultById.set(device.id, item);
            run.updateProcessed += 1;
            run.processed = run.updateProcessed;
            updateRunSummary();
            run.phase = item.status === "failed" ? (isTimeoutError(item.error) ? "timedOut" : "failed") : "updated";
            this.reportMaintenanceProgress(run, options.onProgress);
            if (termination || item.status === "failed" && options.failFast) {
              if (!termination) termination = { code: "ERR_FAIL_FAST", reason: "fail-fast", phase: "aborted", device: item.device };
              break;
            }
            if (index < candidates.length - 1 && Number(options.staggerSeconds) > 0) {
              run.phase = "waiting";
              this.reportMaintenanceProgress(run, options.onProgress);
              const delayMs = Math.min(Number(options.staggerSeconds) * 1000, Math.max(0, mutationDeadline - Date.now()));
              if (delayMs > 0) {
                try {
                  await sleep(delayMs, abortController.signal);
                } catch (error) {
                  if (!isAbortError(error)) throw error;
                  const aborted = publicError(error, { operation: action, runId: run.runId });
                  errors.push(aborted);
                  termination = { code: aborted.code, reason: "abort-signal", phase: "aborted" };
                  break;
                }
              }
            }
          }
        }
      } else {
        // Read-only checks retain full-fleet continuation. Reboots retain the
        // existing guarded rolling behavior and never stagger during dry-run.
        const deadline = action === "check" ? Number.POSITIVE_INFINITY : startedAt + runTimeoutMs;
        for (let index = 0; index < devices.length; index += 1) {
          const device = devices[index];
          const resolved = this.resolveDeviceSettings(device.id);
          const devicePolicy = resolved.origins.firmwarePolicy === "global" && options.firmwarePolicy
            ? normalizeFirmwarePolicy(options.firmwarePolicy)
            : resolved.effective.firmwarePolicy;
          if (abortController.signal.aborted) {
            const aborted = publicError(Object.assign(new Error("Maintenance run was aborted."), { code: "ERR_ABORTED" }), { operation: action, runId: run.runId });
            errors.push(aborted);
            termination = { code: aborted.code, reason: "abort-signal", phase: "aborted" };
            break;
          }
          if (deadline - Date.now() <= 0) {
            const timeout = maintenanceTimeout("Maintenance run reached its configured wall-clock timeout.", runTimeoutMs);
            errors.push(publicError(timeout, { operation: action, runId: run.runId }));
            termination = { code: timeout.code, reason: "run-timeout", phase: "timedOut" };
            break;
          }
          const condition = evaluateCondition(device, options.condition, devicePolicy);
          const base = { device: reference(device), action, dryRun, condition, startedAt: iso() };
          run.phase = actionPhase(action);
          run.currentDevice = reference(device);
          run.currentIndex = index + 1;
          this.reportMaintenanceProgress(run, options.onProgress);
          let item;
          if (!condition.met) {
            item = { ...base, status: "skipped", reason: "condition-not-met", completedAt: iso() };
          } else if (dryRun && action !== "check") {
            item = { ...base, status: "dry-run", planned: plannedAction(action, { ...options, firmwarePolicy: devicePolicy }), completedAt: iso() };
          } else {
            try {
              const actionTimeoutMs = action === "check" ? firmwareCheckTimeoutMs : Math.max(deviceTimeoutMs, (Number(options.validationTimeoutSeconds) || 180) * 1000 + (Number(options.waitBeforeValidationSeconds) || 5) * 1000 + 10000);
              const timeoutMs = action === "check" ? firmwareCheckTimeoutMs : Math.min(actionTimeoutMs, Math.max(1, deadline - Date.now()));
              const response = await withTimeout(
                () => this.executeMaintenanceDevice(device, action, { ...options, firmwarePolicy: devicePolicy, firmwareCheckTimeoutMs, signal: abortController.signal }),
                timeoutMs,
                { message: `${action} timed out for ${device.id} after ${timeoutMs} ms`, signal: abortController.signal }
              );
              item = {
                ...base,
                status: "completed",
                ...(action === "check" ? { checkStatus: "checked", eligibilityStatus: response.firmware.eligible ? "eligible" : "skipped" } : {}),
                completedAt: iso(),
                response
              };
              recordReachabilitySuccess(device, response);
            } catch (error) {
              item = recordFailure(device, action, error, base);
              if (item.error.code === "ERR_ABORTED") termination = { code: item.error.code, reason: "abort-signal", phase: "aborted", device: reference(device) };
              else if (item.error.code === "ETIMEDOUT" && Date.now() >= deadline) termination = { code: item.error.code, reason: "run-timeout", phase: "timedOut", device: reference(device) };
            }
          }
          resultById.set(device.id, item);
          if (action === "check") {
            run.checked += 1;
            if (item.eligibilityStatus === "eligible") run.eligible += 1;
          }
          run.processed = resultById.size;
          updateRunSummary();
          run.phase = item.status === "failed" ? (isTimeoutError(item.error) ? "timedOut" : "failed") : "completed";
          this.reportMaintenanceProgress(run, options.onProgress);
          if (termination) break;
          if (action !== "check" && item.status === "failed" && options.failFast) {
            termination = { code: "ERR_FAIL_FAST", reason: "fail-fast", phase: "aborted", device: item.device };
            break;
          }
          if (action !== "check" && !dryRun && index < devices.length - 1 && Number(options.staggerSeconds) > 0) {
            run.phase = "waiting";
            this.reportMaintenanceProgress(run, options.onProgress);
            await sleep(Math.min(Number(options.staggerSeconds) * 1000, Math.max(0, deadline - Date.now())), abortController.signal);
          }
        }
      }

      const results = updateRunSummary();
      const summary = summarizeMaintenance(results, devices.length, {
        checked: run.checked,
        eligible: run.eligible,
        updateProcessed: run.updateProcessed,
        updateTotal: run.updateTotal
      });
      const completion = buildMaintenanceCompletion(results, devices.length, errors, termination, run.configuredTimeouts);
      summary.timeouts = completion.timeouts.length;
      summary.errors = completion.errors.length;
      summary.unprocessed = devices.length - results.length;
      summary.unprocessedUpdates = Math.max(0, run.updateTotal - run.updateProcessed);
      summary.outcome = completion.outcome;
      summary.plannedUpdates = plannedUpdates.length;
      const result = {
        schema: "shelly-admin.maintenance-result/1",
        timestamp: iso(),
        runId: run.runId,
        action,
        deviceClass: options.deviceClass || null,
        dryRun,
        firmwarePolicy: policy,
        rolling: true,
        maxSimultaneouslyUnavailable: 1,
        configuredTimeouts: run.configuredTimeouts,
        durationMs: Date.now() - startedAt,
        summary,
        summaryText: maintenanceSummaryText(summary),
        summaryTextDe: maintenanceSummaryText(summary, "de"),
        plannedUpdates,
        completion,
        results,
        observations,
        inventoryEvents: inventoryEvents.map((event) => decorateDeviceRecord(event, this.resolveDeviceSettings(event.device && event.device.id))),
        errors
      };
      run.phase = termination
        ? termination.phase
        : summary.failed || summary.errors || summary.timeouts ? "completedWithIssues" : "completed";
      run.state = termination && termination.reason === "abort-signal"
        ? "cancelled"
        : run.phase === "completedWithIssues" ? "completed-with-issues" : run.phase === "completed" ? "completed" : "failed";
      run.processed = action === "update" ? run.updateProcessed : results.length;
      run.total = action === "update" ? run.updateTotal : devices.length;
      run.currentDevice = null;
      run.summary = result.summary;
      run.completedAt = iso();
      result.state = run.state;
      result.lifecycle = lifecycle(run, run.state, { termination });
      this.maintenanceHistory = appendMaintenanceHistory(this.maintenanceHistory, result, 100);
      try {
        const remaining = Number.isFinite(mutationDeadline) ? Math.max(1, mutationDeadline - Date.now()) : 10000;
        await withTimeout(() => this.save(), Math.min(10000, remaining), { code: "ERR_PERSISTENCE_TIMEOUT", message: "Timed out while persisting the maintenance result." });
      } catch (error) {
        const persistenceError = publicError(error, { operation: "maintenance-save", runId: run.runId });
        result.errors.push(persistenceError);
        result.summary.errors += 1;
        result.summary.outcome = "completed-with-issues";
        result.completion.errors.push({ device: null, error: persistenceError });
        result.completion.outcome = "completed-with-issues";
        result.summaryText = maintenanceSummaryText(result.summary);
        result.summaryTextDe = maintenanceSummaryText(result.summary, "de");
        if (run.phase === "completed") run.phase = "completedWithIssues";
        if (run.state === "completed") run.state = "completed-with-issues";
        result.state = run.state;
        result.lifecycle = lifecycle(run, run.state, { termination });
        const updatedRecord = maintenanceRecord(result);
        if (updatedRecord && this.maintenanceHistory.length) this.maintenanceHistory[this.maintenanceHistory.length - 1] = updatedRecord;
      }
      this.reportMaintenanceProgress(run, options.onProgress, { final: true, plannedUpdates });
      return result;
    } finally {
      if (this.operationCoordinator) this.operationCoordinator.end("maintenance", coordinationToken);
      if (this.progressCallbacks) this.progressCallbacks.delete("maintenance");
      this.activeMaintenanceRun = null;
      if (this.maintenanceAbortController === abortController) this.maintenanceAbortController = null;
    }
  }

  async executeMaintenanceDevice(device, action, options) {
    if (action === "check") {
      const response = await this.client.checkForUpdate(device, { timeoutMs: options.firmwareCheckTimeoutMs, signal: options.signal });
      response.firmware = assessFirmware(response.available, options.firmwarePolicy);
      return response;
    }
    if (action === "update") {
      const check = options.precheck || await this.client.checkForUpdate(device, { timeoutMs: options.firmwareCheckTimeoutMs, signal: options.signal });
      const firmware = options.firmware || assessFirmware(check.available, options.firmwarePolicy);
      if (!firmware.eligible) return { skipped: true, reason: "no-policy-eligible-update", check, firmware };
      this.history.markExpectedRestart(device.id, "firmware-update", Date.now(), {
        type: "requested",
        previousUptimeSec: device.health && device.health.uptimeSec
      });
      throwIfAborted(options.signal);
      const response = await this.client.updateFirmware(device, { stage: firmware.selectedChannel, signal: options.signal });
      response.check = check;
      response.firmware = firmware;
      const reconciled = await this.validateFirmwareUpdate(device, firmware.selectedVersion, options);
      response.validation = reconciled.validation;
      response.reconciliation = reconciled.reconciliation;
      return response;
    }
    if (action === "reboot") {
      this.history.markExpectedRestart(device.id, options.restartReason || "requested-maintenance-reboot", Date.now(), {
        type: options.restartType || "requested",
        scheduled: options.scheduled === true,
        previousUptimeSec: device.health && device.health.uptimeSec
      });
      throwIfAborted(options.signal);
      const response = await this.client.reboot(device, { signal: options.signal });
      response.validation = await this.validateAfterRestart(device, options);
      return response;
    }
    throw Object.assign(new Error(`Unsupported maintenance action: ${action}`), { code: "ERR_MAINTENANCE_ACTION" });
  }

  reportMaintenanceProgress(run, callback, extra = {}) {
    const progress = {
      schema: "shelly-admin.maintenance-progress/1",
      timestamp: iso(),
      runId: run.runId,
      action: run.action,
      deviceClass: run.deviceClass || null,
      dryRun: run.dryRun,
      firmwarePolicy: run.firmwarePolicy,
      configuredTimeouts: run.configuredTimeouts,
      phase: run.phase,
      state: stateForPhase(run.phase),
      processed: run.processed,
      total: run.total,
      selectedTotal: run.selectedTotal || run.total,
      checked: run.checked || 0,
      eligible: run.eligible || 0,
      skipped: run.skipped || 0,
      updated: run.updated || 0,
      failed: run.failed || 0,
      timeouts: run.timeouts || 0,
      updateProcessed: run.updateProcessed || 0,
      updateTotal: run.updateTotal || 0,
      currentIndex: run.currentIndex || null,
      currentDevice: run.currentDevice,
      durationMs: Date.now() - Date.parse(run.startedAt),
      summary: run.summary || summarizeMaintenance([], run.total),
      lifecycle: lifecycle(run, stateForPhase(run.phase), maintenanceLifecycleCounters(run)),
      ...(run.fleetBackup ? { fleetBackup: fleetBackupProgressSnapshot(run.fleetBackup) } : {}),
      ...extra
    };
    this.emitSafely("maintenance-progress", progress);
    if (typeof callback === "function") {
      try {
        callback(progress);
      } catch (error) {
        this.emitSafely("runtime-error", publicError(error, { operation: "maintenance-progress-callback" }));
      }
    }
  }

  async validateAfterRestart(device, options) {
    const waitBefore = Math.max(1, Number(options.waitBeforeValidationSeconds) || 5);
    await sleep(waitBefore * 1000, options.signal);
    const observed = await this.client.waitReachable(device, {
      timeoutMs: Math.max(10000, Number(options.validationTimeoutSeconds) * 1000 || 180000),
      intervalMs: 3000,
      signal: options.signal
    });
    const checkedAt = iso();
    const inventoryEvent = this.inventory.upsert(observed, { timestamp: checkedAt, resolution: "post-maintenance-validation-succeeded" });
    const resolved = this.resolveDeviceSettings(device.id);
    const historyUpdate = this.history.add(observed, checkedAt, {
      rawRetentionHours: resolved.effective.rawRetentionHours,
      aggregateRetentionDays: resolved.effective.aggregateRetentionDays
    });
    return {
      reachable: true,
      checkedAt,
      firmware: observed.firmware,
      health: observed.health,
      restartEvent: historyUpdate.restartEvent || null,
      inventoryEvent
    };
  }

  async validateFirmwareUpdate(device, targetVersion, options = {}) {
    const startedAt = iso();
    const timeoutMs = Math.max(10000, Number(options.validationTimeoutSeconds) * 1000 || 180000);
    const deadline = Date.now() + timeoutMs;
    let lastValidation = null;
    let lastError = null;
    // A reachable device can still report its previous firmware while OTA is
    // finishing. Only a matching target version is positive evidence.
    while (true) {
      throwIfAborted(options.signal);
      try {
        const remaining = Math.max(1, deadline - Date.now());
        const validation = await this.validateAfterRestart(device, {
          ...options,
          waitBeforeValidationSeconds: lastValidation ? 1 : options.waitBeforeValidationSeconds,
          validationTimeoutSeconds: Math.max(1, Math.ceil(remaining / 1000))
        });
        lastValidation = validation;
        const reconciliation = reconcileFirmwareUpdate({
          targetVersion,
          previousVersion: device.firmware && device.firmware.current || null,
          actualVersion: validation.firmware && validation.firmware.current || null,
          reachable: validation.reachable,
          startedAt,
          checkedAt: validation.checkedAt
        });
        if (reconciliation.terminalState === "succeeded") return { validation, reconciliation };
      } catch (error) {
        if (error && error.code === "ERR_ABORTED") throw error;
        lastError = error;
      }
      if (Date.now() >= deadline) break;
      await sleep(Math.min(3000, deadline - Date.now()), options.signal);
    }
    const validation = lastValidation || {
      reachable: false, checkedAt: iso(),
      error: lastError ? publicError(lastError, { deviceId: device.id, operation: "ota-reconciliation" }) : null
    };
    return {
      validation,
      reconciliation: reconcileFirmwareUpdate({
        targetVersion,
        previousVersion: device.firmware && device.firmware.current || null,
        actualVersion: validation.firmware && validation.firmware.current || null,
        reachable: validation.reachable,
        startedAt, checkedAt: validation.checkedAt, timedOut: true
      })
    };
  }

  async save() {
    if (this.closed) return null;
    const state = {
      inventory: this.inventory.export(),
      history: this.history.export(),
      anomalies: this.anomalies.export(),
      temperatureSafety: this.temperatureSafety.export(),
      currentFindings: this.currentFindings,
      findingHistory: this.findingHistory,
      findingAcknowledgements: this.findingAcknowledgements,
      maintenanceHistory: this.maintenanceHistory,
      scheduledRebootState: this.scheduledRebootState,
      betaFirmwareNoticeState: this.betaFirmwareNoticeState,
      firmwareNotificationState: this.firmwareNotificationState,
      monitorScheduleState: this.monitorScheduleState,
      configurationState: this.configurationRepository ? this.configurationRepository.export() : null
    };
    return this.persistenceQueue ? this.persistenceQueue.enqueue(state) : this.persistence.save(state);
  }

  scheduleSave(delayMs = 500) {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.save().catch((error) => this.emitSafely("runtime-error", publicError(error, { operation: "persistence-save" })));
    }, delayMs);
  }

  async close() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    for (const operation of ["discovery", "monitor", "maintenance"]) this.cancel(operation, "runtime-close");
    await this.ready.catch(() => {});
    await this.save().catch(() => {});
    if (this.persistenceQueue) await this.persistenceQueue.close().catch(() => {});
    this.closed = true;
  }
}

function normalizeConfig(config) {
  const profile = ["Conservative", "Balanced", "Sensitive", "Custom"].includes(config.anomalyProfile)
    ? config.anomalyProfile
    : "Conservative";
  return {
    targets: config.targets || "",
    autoSubnets: config.autoSubnets !== false && config.autoSubnets !== "false",
    minimumAutoPrefix: bounded(config.minimumAutoPrefix, 16, 30, 24),
    maxAddresses: bounded(config.maxAddresses, 1, 65536, 4096),
    discoveryConcurrency: bounded(config.discoveryConcurrency, 1, 256, 32),
    monitorConcurrency: bounded(config.monitorConcurrency, 1, 128, 16),
    timeoutMs: bounded(config.timeoutMs, 250, 60000, 2500),
    firmwareCheckTimeoutMs: bounded(config.firmwareCheckTimeoutMs, 250, 60000, 2500),
    monitoringEnabled: booleanValue(config.monitoringEnabled, true),
    pollIntervalSeconds: bounded(config.pollIntervalSeconds, 10, 86400, 60),
    offlineDetectionEnabled: booleanValue(config.offlineDetectionEnabled, true),
    offlineFailureThreshold: bounded(config.offlineFailureThreshold, 1, 100, 3),
    recoveryMinOfflineMinutes: bounded(config.recoveryMinOfflineMinutes, 0, 10080, 5),
    notifyOffline: booleanValue(config.notifyOffline, true),
    notifyRecovery: booleanValue(config.notifyRecovery, true),
    notifyFirmware: booleanValue(config.notifyFirmware, true),
    notifyTemperature: booleanValue(config.notifyTemperature, true),
    notifyReboot: booleanValue(config.notifyReboot, true),
    deviceNote: String(config.deviceNote || ""),
    detailLevel: config.detailLevel === "verbose" ? "verbose" : "normal",
    firmwarePolicy: normalizeFirmwarePolicy(config.firmwarePolicy),
    showBetaFirmwareNotices: booleanValue(config.showBetaFirmwareNotices, false),
    firmwareNotificationFrequency: firmwareNotifications.normalizeFrequency(config.firmwareNotificationFrequency),
    maintenanceDeviceTimeoutMs: bounded(Number(config.maintenanceDeviceTimeoutSeconds) * 1000, 250, 300000, 15000),
    maintenanceRunTimeoutMs: bounded(Number(config.maintenanceRunTimeoutSeconds) * 1000, 1000, 3600000, 900000),
    scheduledReboot: {
      enabled: booleanValue(config.scheduledRebootEnabled, false),
      intervalDays: bounded(config.scheduledRebootIntervalDays, 0.25, 3650, 7),
      mode: config.scheduledRebootMode === "immediate" ? "immediate" : "maintenance-window",
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(config.scheduledRebootTime || "")) ? String(config.scheduledRebootTime) : "03:00",
      staggerSeconds: 30,
      validationTimeoutSeconds: 180,
      waitBeforeValidationSeconds: 5
    },
    fullScanIntervalHours: bounded(config.fullScanIntervalHours, 1, 8760, 168),
    contextStore: config.contextStore || "",
    backup: {
      directory: String(config.backupDirectory || "").trim() || null,
      retentionCount: bounded(config.backupRetentionCount, 1, 1000, 10),
      retentionDays: bounded(config.backupRetentionDays, 1, 3650, 90),
      freshnessDays: bounded(config.backupFreshnessDays, 1, 3650, 30),
      chunkSize: bounded(config.backupChunkSize, 512, 32768, 8192),
      rebootTimeoutMs: bounded(Number(config.backupRebootTimeoutSeconds) * 1000, 10000, 600000, 120000)
    },
    tlsAutomation: {
      enabled: booleanValue(config.tlsAutomationEnabled, false),
      socketPath: String(config.pkiSocketPath || "/run/shelly-pki/broker.sock").trim(),
      caPath: String(config.pkiCaPath || "/etc/shelly-pki/ca.crt").trim(),
      dnsSuffix: String(config.pkiDnsSuffix || "home.arpa").trim(),
      includeIpSan: booleanValue(config.pkiIncludeIpSan, true),
      validDays: bounded(config.pkiValidDays, 7, 825, 365),
      renewBeforeDays: bounded(config.pkiRenewBeforeDays, 1, 365, 30),
      chunkSize: bounded(config.pkiChunkSize, 512, 4096, 3000),
      rebootTimeoutMs: bounded(Number(config.pkiRebootTimeoutSeconds) * 1000, 10000, 600000, 120000),
      handshakeTimeoutMs: bounded(Number(config.pkiHandshakeTimeoutSeconds) * 1000, 1000, 60000, 5000),
      brokerTimeoutMs: bounded(Number(config.pkiBrokerTimeoutSeconds) * 1000, 1000, 120000, 15000),
      requireFreshBackup: booleanValue(config.pkiRequireFreshBackup, true)
    },
    configuration: {
      enabled: booleanValue(config.configurationSnapshotsEnabled, true),
      maxSnapshots: bounded(config.configurationMaxSnapshots, 2, 100, 20)
    },
    history: {
      rawRetentionHours: bounded(config.rawRetentionHours, 1, 720, 48),
      aggregateRetentionDays: bounded(config.aggregateRetentionDays, 1, 3650, 90),
      bucketMinutes: bounded(config.bucketMinutes, 5, 1440, 60),
      maxRawSamplesPerDevice: bounded(config.maxRawSamplesPerDevice, 100, 100000, 10000),
      maxBucketsPerDevice: bounded(config.maxBucketsPerDevice, 24, 100000, 10000),
      maxBytesPerDevice: bounded(config.maxBytesPerDevice, 16384, 64 * 1024 * 1024, 1024 * 1024),
      peerFirmwareMajor: booleanValue(config.peerFirmwareMajor, true)
    },
    anomaly: {
      profile,
      minSamples: bounded(config.anomalyMinSamples, 5, 10000, profile === "Conservative" ? 24 : profile === "Balanced" ? 16 : 10),
      warmupSamples: bounded(config.anomalyWarmupSamples, 1, 10000, profile === "Conservative" ? 12 : profile === "Balanced" ? 8 : 5),
      triggerConsecutive: bounded(config.anomalyTriggerConsecutive, 1, 20, 3),
      clearConsecutive: bounded(config.anomalyClearConsecutive, 1, 20, profile === "Conservative" ? 3 : 2),
      cooldownMinutes: bounded(config.anomalyCooldownMinutes, 1, 10080, profile === "Conservative" ? 120 : profile === "Sensitive" ? 30 : 60),
      baselineWindowDays: bounded(config.baselineWindowDays, 1, 3650, 30),
      peerMinDevices: bounded(config.peerMinDevices, 3, 100, 3),
      restartWindowHours: bounded(config.restartWindowHours, 1, 720, 24),
      restartThreshold: bounded(config.restartThreshold, 2, 100, 3),
      categories: {
        recovery: booleanValue(config.enableRecovery, true),
        latencyTrend: booleanValue(config.enableLatencyTrend, true),
        temperatureTrend: booleanValue(config.enableTemperatureTrend, true),
        restartPattern: booleanValue(config.enableRestartPattern, true),
        resources: booleanValue(config.enableResources, true),
        electrical: booleanValue(config.enableElectrical, true),
        peerComparison: booleanValue(config.enablePeerComparison, true)
      }
    },
    temperature: {
      warningC: bounded(config.temperatureWarningC, -50, 200, 70),
      criticalC: bounded(config.temperatureCriticalC, -50, 250, 85),
      hysteresisC: bounded(config.temperatureHysteresisC, 1, 50, 5),
      consecutive: bounded(config.temperatureConsecutive, 1, 20, 3),
      cooldownMinutes: bounded(config.temperatureCooldownMinutes, 1, 1440, 15)
    }
  };
}

function parsePolicies(value) {
  if (Array.isArray(value)) return value;
  if (!value || !String(value).trim()) return [];
  const parsed = JSON.parse(value);
  if (!Array.isArray(parsed)) throw Object.assign(new Error("Policies must be a JSON array"), { code: "ERR_POLICY_FORMAT" });
  return parsed;
}

const FLEET_BACKUP_SCOPES = Object.freeze(["missing-or-stale", "all"]);

function hasExplicitSelectors(selectors) {
  if (Array.isArray(selectors)) return selectors.some((value) => String(value || "").trim());
  return Boolean(String(selectors || "").trim());
}

function hasFleetBackupOptions(options) {
  return options.backupScope !== undefined || options.includeCritical === true ||
    (options.keepPerDevice !== undefined && options.keepPerDevice !== null && options.keepPerDevice !== "");
}

/**
 * Validates the fleet backup options. Fail closed: unknown scopes, invalid
 * retention values and live runs including critical devices without the
 * separate `confirmCritical` are rejected before any device is contacted.
 */
function normalizeFleetBackupOptions(options, dryRun) {
  const scope = options.backupScope === undefined ? "missing-or-stale" : String(options.backupScope);
  if (!FLEET_BACKUP_SCOPES.includes(scope)) throw Object.assign(new Error(`Unsupported backup scope: ${scope}`), { code: "ERR_BACKUP_SCOPE" });
  const includeCritical = options.includeCritical === true;
  if (includeCritical && !dryRun && options.confirmCritical !== true) {
    throw Object.assign(new Error("Backing up critical devices reboots them and requires msg.confirmCritical === true"), { code: "ERR_CONFIRMATION_REQUIRED" });
  }
  let keepPerDevice = null;
  if (options.keepPerDevice !== undefined && options.keepPerDevice !== null && options.keepPerDevice !== "") {
    keepPerDevice = Number(options.keepPerDevice);
    if (!Number.isInteger(keepPerDevice) || keepPerDevice < 1 || keepPerDevice > 50) throw Object.assign(new Error("keepPerDevice must be an integer from 1 to 50"), { code: "ERR_BACKUP_KEEP" });
  }
  return { scope, includeCritical, keepPerDevice };
}

/**
 * Reason code for a negative backup plan: "firmware-below-2.0.0" when the
 * known firmware is older than 2.x, otherwise the capability reason
 * (normally "methods-not-advertised"). A device that supports backups but
 * is currently not eligible (unreachable, provisioning) reports "not-eligible".
 */
function backupUnsupportedReason(plan) {
  const capability = plan && plan.capability;
  if (capability && capability.supported === true) return "not-eligible";
  return capability && capability.reason || "methods-not-advertised";
}

/** Records the outcome of one fleet-backup device in the progress model. */
function finishFleetBackupDevice(progress, deviceId, result) {
  const entry = progress && progress.devices.find((item) => item.id === String(deviceId));
  if (!entry || !result) return;
  entry.state = result.status;
  entry.reason = result.reason || entry.reason || null;
  entry.phase = null;
  entry.error = result.error && result.error.code || null;
  entry.durationMs = entry.startedAt ? Date.now() - entry.startedAt : null;
  entry.cleanupDeleted = result.response && result.response.cleanup ? result.response.cleanup.deleted || 0 : null;
}

/**
 * Bounded copy for progress messages: names, IDs, states and timings only –
 * never archives or keys. The remaining time is a rough estimate from the
 * devices finished so far and null before the first one.
 */
function fleetBackupProgressSnapshot(progress) {
  const devices = progress.devices.slice(0, 200).map(({ startedAt, ...entry }) => ({ ...entry }));
  const work = progress.devices.filter((item) => item.state !== "skipped" || item.startedAt);
  const finished = work.filter((item) => !["pending", "running"].includes(item.state));
  const timed = finished.filter((item) => Number.isFinite(item.durationMs) && item.state !== "unsupported");
  const averageMs = timed.length ? Math.round(timed.reduce((sum, item) => sum + item.durationMs, 0) / timed.length) : null;
  const remaining = work.length - finished.length;
  const running = progress.devices.find((item) => item.state === "running");
  return {
    scope: progress.scope,
    includeCritical: progress.includeCritical,
    keepPerDevice: progress.keepPerDevice,
    dryRun: progress.dryRun,
    total: progress.devices.length,
    toBackUp: work.length,
    done: finished.length,
    completed: finished.filter((item) => item.state === "completed" || item.state === "dry-run").length,
    failed: finished.filter((item) => item.state === "failed").length,
    unsupported: finished.filter((item) => item.state === "unsupported").length,
    skipped: progress.devices.filter((item) => item.state === "skipped").length,
    current: running ? { id: running.id, name: running.name, phase: running.phase } : null,
    averageMs,
    estimatedRemainingMs: averageMs === null ? null : averageMs * remaining,
    devices
  };
}


/** Bound read-only TLS planning even if a lower-level probe ignores AbortSignal. */
async function tlsReadOnlyPlanWithDeadline(promise, controller, runMs, startedAt) {
  const remaining = Math.max(1, runMs - (Date.now() - Date.parse(startedAt)));
  let timer;
  try {
    return await Promise.race([Promise.resolve(promise), new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        const error = new Error("TLS read-only plan reached its run timeout.");
        error.code = "ERR_TIMEOUT";
        reject(error);
      }, remaining);
    })]);
  } finally { clearTimeout(timer); }
}

function isCriticalDevice(device) {
  return Boolean(device && (device.dashboardCritical === true || String(device.deviceClass || "").toLowerCase() === "critical"));
}

function selectDevices(devices, selectors, allowAll, deviceClass) {
  const list = Array.isArray(selectors)
    ? selectors
    : String(selectors || "").split(/[\n,;]+/).map((value) => value.trim()).filter(Boolean);
  const classes = Array.isArray(deviceClass)
    ? deviceClass.map(String).map((value) => value.trim().toLowerCase()).filter(Boolean)
    : String(deviceClass || "").split(/[\n,;]+/).map((value) => value.trim().toLowerCase()).filter(Boolean);
  let result;
  if (list.length) {
    const selected = new Set(list.map((value) => String(value).toLowerCase()));
    result = devices.filter((device) => [device.id, device.ip, device.mac].filter(Boolean).some((value) => selected.has(String(value).toLowerCase())));
  } else {
    result = allowAll || classes.length ? devices.slice() : [];
  }
  if (classes.length) {
    const selectedClasses = new Set(classes);
    result = result.filter((device) => selectedClasses.has(String(device.deviceClass || "standard").toLowerCase()));
  }
  return result;
}

function normalizeTlsDeploymentMode(value, action = "tls-deploy") {
  if (action === "tls-plan") return "selected";
  if (action === "tls-prepare") return "prepare-only";
  const normalized = String(value || "selected").trim().toLowerCase();
  if (["selected", "missing-only", "force"].includes(normalized)) return normalized;
  throw Object.assign(new Error(`Unsupported TLS deployment mode: ${value}`), { code: "ERR_TLS_DEPLOYMENT_MODE" });
}

function isTlsAlreadySecure(plan) {
  const observed = plan && plan.observed;
  return Boolean(observed && observed.verified === true && observed.caTrusted !== false && observed.hostnameMatched !== false);
}

function tlsStatusFromDeployment(deployment, recheck) {
  const observed = recheck && recheck.observed || {};
  const verification = deployment && deployment.verification || {};
  const certificate = deployment && deployment.certificate || {};
  return {
    status: observed.status || verification.status || "unknown",
    verified: observed.verified === true || verification.verified === true,
    caTrusted: observed.caTrusted === true || verification.caTrusted === true,
    hostnameMatched: observed.hostnameMatched === true || verification.hostnameMatched === true,
    dnsSanMatched: observed.dnsSanMatched === true || verification.dnsSanMatched === true,
    ipSanMatched: observed.ipSanMatched === true || verification.ipSanMatched === true,
    fingerprintMatched: observed.fingerprintMatched === true || verification.fingerprintMatched === true,
    identityMatched: observed.identityMatched === true || verification.identityMatched === true,
    fingerprintSha256: observed.fingerprintSha256 || verification.fingerprintSha256 || certificate.fingerprintSha256 || null,
    notAfter: observed.notAfter || verification.notAfter || certificate.notAfter || null,
    remainingDays: observed.remainingDays ?? verification.remainingDays ?? null,
    subjectAltName: observed.subjectAltName || verification.subjectAltName || null,
    dnsSans: Array.isArray(certificate.dnsSans) ? [...certificate.dnsSans] : [],
    ipSans: Array.isArray(certificate.ipSans) ? [...certificate.ipSans] : [],
    checkedAt: observed.checkedAt || verification.checkedAt || recheck && recheck.timestamp || deployment && deployment.completedAt || iso()
  };
}

function tlsPlanDisposition(plan) {
  const capability = plan && plan.capability || {};
  if (capability.reason === "generation-1") {
    return {
      status: "unsupported",
      outcome: "unsupported",
      reason: capability.reason || "tls-certificate-capability-unavailable"
    };
  }
  const dnsGate = plan && plan.dnsGate;
  if (dnsGate && dnsGate.matched === false) {
    return {
      status: "skipped",
      outcome: "dns-gate-failed",
      reason: dnsGate.reason || "tls-dns-gate-failed"
    };
  }
  if (capability.supported === false) {
    return {
      status: "unsupported",
      outcome: "unsupported",
      reason: capability.reason || "tls-certificate-capability-unavailable"
    };
  }
  return {
    status: "skipped",
    outcome: "not-eligible",
    reason: plan && Array.isArray(plan.reasons) && plan.reasons[0] || "tls-not-eligible"
  };
}

function tlsPreparationDisposition(plan) {
  const capability = plan && plan.capability || {};
  if (capability.reason === "generation-1" || capability.certificatePreparationSupported === false) {
    return {
      status: "unsupported",
      outcome: "unsupported",
      reason: capability.reason || "certificate-preparation-unsupported"
    };
  }
  const dnsGate = plan && plan.dnsGate;
  if (dnsGate && dnsGate.matched === false) {
    return {
      status: "skipped",
      outcome: "dns-gate-failed",
      reason: dnsGate.reason || "tls-dns-gate-failed"
    };
  }
  return {
    status: "skipped",
    outcome: "not-eligible",
    reason: plan && Array.isArray(plan.preparationReasons) && plan.preparationReasons[0] || "tls-preparation-not-eligible"
  };
}

function tlsFailureOutcome(error) {
  const code = String(error && error.code || "");
  if (code === "ERR_TLS_DNS_GATE") return "dns-gate-failed";
  if (/^ERR_TLS_PREPARATION/.test(code)) return "preparation-failed";
  return /^ERR_TLS_(?:VERIFY|FINGERPRINT|IDENTITY|CERT_ALTNAME)/.test(code) || /(?:CERT|TLS).*VERIFY/.test(code)
    ? "verification-failed"
    : "deployment-failed";
}

function summarizeTlsResults(results, selected, errors, dryRun) {
  const processed = results.length;
  const failed = results.filter((item) => item.status === "failed").length;
  const unsupported = results.filter((item) => item.outcome === "unsupported" || item.status === "unsupported").length;
  const alreadySecure = results.filter((item) => item.outcome === "already-secure" || item.reason === "tls-already-verified").length;
  const prepared = results.filter((item) => item.outcome === "prepared-manual-upload").length;
  const timeouts = errors.filter(isTimeoutError).length;
  const responseVerified = (item) => Boolean(item.response && (
    item.response.tlsStatus && item.response.tlsStatus.verified === true ||
    item.response.observed && item.response.observed.verified === true ||
    item.response.verification && item.response.verification.verified === true
  ));
  const hasRecheck = (item) => Boolean(item.response && Object.prototype.hasOwnProperty.call(item.response, "recheck"));
  const eligible = (item) => Boolean(item.response && (
    item.response.eligible === true ||
    item.response.preparationEligible === true ||
    item.response.plan && item.response.plan.preparationEligible === true ||
    item.response.recheck && item.response.recheck.eligible === true
  ));
  return {
    selected,
    processed,
    completed: processed - failed,
    updated: dryRun ? 0 : results.filter((item) => item.status === "completed" && item.outcome === "updated").length,
    failed,
    unsupported,
    skipped: results.filter((item) => ["skipped", "unsupported"].includes(item.status)).length,
    alreadySecure,
    prepared,
    manualUploadRequired: prepared,
    verified: results.filter(responseVerified).length,
    rechecked: results.filter(hasRecheck).length,
    unprocessed: Math.max(0, selected - processed),
    errors: Math.max(0, failed - timeouts),
    timeouts,
    dryRun: results.filter((item) => item.status === "dry-run").length,
    checked: processed,
    eligible: results.filter(eligible).length,
    dnsGateFailed: results.filter((item) => item.outcome === "dns-gate-failed").length,
    outcome: null
  };
}

function applyTlsRunSummary(run, summary) {
  run.summary = { ...summary };
  for (const key of ["processed", "checked", "eligible", "skipped", "updated", "prepared", "manualUploadRequired", "failed", "timeouts", "completed", "unsupported", "alreadySecure", "verified", "rechecked", "unprocessed"]) {
    run[key] = Number(summary[key]) || 0;
  }
}

function tlsLifecycleCounters(summary) {
  const counters = {};
  for (const key of ["selected", "processed", "completed", "updated", "prepared", "manualUploadRequired", "failed", "unsupported", "skipped", "alreadySecure", "verified", "rechecked", "unprocessed", "checked", "eligible", "errors", "timeouts", "dnsGateFailed"]) {
    counters[key] = Number(summary && summary[key]) || 0;
  }
  return counters;
}

function maintenanceLifecycleCounters(run) {
  const summary = run && run.summary || {};
  return {
    selected: Number(run && (run.selectedTotal || run.total)) || 0,
    unprocessed: Math.max(0, Number(run && (run.selectedTotal || run.total)) - (Number(run && run.processed) || 0)),
    ...Object.fromEntries(["completed", "updated", "failed", "unsupported", "skipped", "alreadySecure", "verified", "rechecked", "checked", "eligible", "errors", "timeouts", "dnsGateFailed"]
      .filter((key) => summary[key] !== undefined || run && run[key] !== undefined)
      .map((key) => [key, Number(summary[key] ?? run[key]) || 0]))
  };
}

function evaluateCondition(device, condition, firmwarePolicy = "stable") {
  if (!condition || !condition.type || condition.type === "always") return { met: true, type: "always", observed: null };
  const health = device.health || {};
  if (condition.type === "restartRequired") return { met: health.restartRequired === true, type: condition.type, observed: health.restartRequired };
  if (condition.type === "uptimeAboveSec") return { met: Number(health.uptimeSec) >= Number(condition.value), type: condition.type, observed: health.uptimeSec, threshold: Number(condition.value) };
  if (condition.type === "ramFreeBelowPct") {
    const observed = health.ramSize ? health.ramFree / health.ramSize * 100 : null;
    return { met: observed !== null && observed <= Number(condition.value), type: condition.type, observed, threshold: Number(condition.value) };
  }
  if (condition.type === "firmwareAvailable") {
    const observed = assessFirmware(device.firmware && device.firmware.available, firmwarePolicy);
    return { met: observed.eligible, type: condition.type, observed };
  }
  return { met: false, type: condition.type, reason: "unsupported-condition" };
}

function plannedAction(action, options) {
  return {
    action,
    firmwarePolicy: action === "update" ? normalizeFirmwarePolicy(options.firmwarePolicy) : undefined,
    rolling: true,
    staggerSeconds: Number(options.staggerSeconds) || 0,
    validationTimeoutSeconds: Number(options.validationTimeoutSeconds) || 180
  };
}

function orderedResults(devices, resultById) {
  return devices.map((device) => resultById.get(device.id)).filter(Boolean);
}

function reference(device) {
  return {
    id: device.id,
    name: device.name || null,
    hostname: device.hostname || null,
    ip: device.ip,
    mac: device.mac,
    model: device.model,
    generation: device.generation,
    firmware: device.firmware && device.firmware.current || device.fw || null,
    deviceClass: device.deviceClass || "standard",
    categoryName: device.deviceCategoryName || device.deviceClass || "standard",
    note: device.effectiveSettings && device.effectiveSettings.deviceNote || null
  };
}

function summarizeMaintenance(results, selected = results.length, counters = {}) {
  const firmware = results.map((result) => result.response && result.response.firmware).filter(Boolean);
  const failed = results.filter((result) => result.status === "failed").length;
  const timeouts = results.filter((result) => isTimeoutError(result.error)).length;
  const checked = counters.checked === undefined
    ? results.filter((result) => result.checkStatus === "checked" || result.action === "check").length
    : counters.checked;
  const eligible = counters.eligible === undefined
    ? results.filter((result) => result.eligibilityStatus === "eligible" || result.response && result.response.firmware && result.response.firmware.eligible).length
    : counters.eligible;
  return {
    selected,
    processed: results.length,
    checked,
    checkedDevices: checked,
    successfulChecks: results.filter((result) => result.checkStatus === "checked" || result.action === "check" && result.status === "completed").length,
    eligible,
    eligibleUpdates: eligible,
    completed: results.filter((result) => ["completed", "updated"].includes(result.status)).length,
    updated: results.filter((result) => result.status === "updated" || result.updateStatus === "updated").length,
    failed,
    errors: failed - timeouts,
    skipped: results.filter((result) => result.status === "skipped").length,
    dryRun: results.filter((result) => result.status === "dry-run").length,
    timeouts,
    updateProcessed: counters.updateProcessed || results.filter((result) => ["updated", "failed"].includes(result.updateStatus)).length,
    updateTotal: counters.updateTotal === undefined ? eligible : counters.updateTotal,
    stableUpdatesAvailable: firmware.filter((item) => item.available && item.available.hasStableUpdate).length,
    betaUpdatesAvailable: firmware.filter((item) => item.available && item.available.hasBetaUpdate).length
  };
}

function buildMaintenanceCompletion(results, selected, errors, termination, configuredTimeouts) {
  const firmwareResults = results.filter((result) => result.response && result.response.firmware);
  const timeouts = errors.filter(isTimeoutError);
  const otherErrors = errors.filter((error) => !isTimeoutError(error) && error.code !== "ERR_ABORTED");
  const processed = results.length;
  return {
    outcome: termination ? "aborted" : timeouts.length || otherErrors.length ? "completed-with-issues" : "completed",
    processed,
    total: selected,
    unprocessed: Math.max(0, selected - processed),
    ...(configuredTimeouts ? { configuredTimeouts: { ...configuredTimeouts } } : {}),
    ...(termination ? { termination } : {}),
    checkedDevices: results.filter((result) => result.checkStatus === "checked" || result.action === "check").map((result) => ({
      device: result.device,
      status: result.checkStatus || result.status,
      ...(result.response && result.response.checkedAt ? { checkedAt: result.response.checkedAt } : {}),
      ...(result.error ? { error: result.error } : {})
    })),
    availableUpdates: firmwareResults.filter((result) => result.response.firmware.available && result.response.firmware.available.hasUpdate).map((result) => ({
      device: result.device,
      eligible: result.response.firmware.eligible,
      selectedChannel: result.response.firmware.selectedChannel,
      selectedVersion: result.response.firmware.selectedVersion,
      available: result.response.firmware.available
    })),
    timeouts: timeouts.map((error) => ({ device: error.deviceId ? { id: error.deviceId, ip: error.ip || null } : null, error })),
    errors: otherErrors.map((error) => ({ device: error.deviceId ? { id: error.deviceId, ip: error.ip || null } : null, error }))
  };
}

function isTimeoutError(error) {
  const code = String(error && error.code || "");
  return Boolean(code && (["ETIMEDOUT", "ERR_DEVICE_NOT_REACHABLE"].includes(code) || /(?:^|_)TIMEOUT$/.test(code)));
}

function isReachabilityError(error) {
  return Boolean(error && (isTimeoutError(error) || ["ECONNREFUSED", "ECONNRESET", "EHOSTUNREACH", "ENETUNREACH", "ENOTFOUND"].includes(error.code)));
}

function actionPhase(action) {
  return ({ check: "checking", update: "updating", reboot: "rebooting" })[action] || "running";
}

function maintenanceSummaryText(summary, language = "en") {
  if (language === "de") return `${summary.checked || 0} geprüft • ${summary.eligible || 0} berechtigt • ${summary.skipped || 0} übersprungen • ${summary.updated || 0} aktualisiert • ${summary.failed || 0} fehlgeschlagen • ${summary.timeouts || 0} Zeitlimits`;
  return `${summary.checked || 0} checked • ${summary.eligible || 0} eligible • ${summary.skipped || 0} skipped • ${summary.updated || 0} updated • ${summary.failed || 0} failed • ${summary.timeouts || 0} timeouts`;
}

function maintenanceTimeout(message, timeoutMs) {
  return Object.assign(new Error(message), { code: "ETIMEDOUT", retryable: true, timeoutMs });
}

function firmwareCheckTimeout(device, timeoutMs, cause) {
  const error = maintenanceTimeout(`check timed out for ${device.id} after ${timeoutMs} ms`, timeoutMs);
  if (cause) error.cause = cause;
  return error;
}

function resolveFirmwareCheckTimeoutMs(value, configuredValue = 2500) {
  const requested = value ?? configuredValue;
  const timeoutMs = Number(requested);
  if (Number.isFinite(timeoutMs) && timeoutMs > 0) return timeoutMs;
  const configuredTimeoutMs = Number(configuredValue);
  return Number.isFinite(configuredTimeoutMs) && configuredTimeoutMs > 0 ? configuredTimeoutMs : 2500;
}

function reconcileFirmwareUpdate(evidence = {}) {
  const target = normalizeVersion(evidence.targetVersion);
  const previous = normalizeVersion(evidence.previousVersion);
  const actual = normalizeVersion(evidence.actualVersion);
  let terminalState;
  if (target && actual && target === actual) terminalState = "succeeded";
  else if (evidence.timedOut) terminalState = "timed-out";
  else if (actual && previous && actual === previous) terminalState = "failed-old-version";
  else terminalState = "indeterminate";
  return {
    schema: "shelly-admin.ota-reconciliation/1",
    terminalState,
    targetVersion: evidence.targetVersion || null,
    previousVersion: evidence.previousVersion || null,
    actualVersion: evidence.actualVersion || null,
    reachable: evidence.reachable === true,
    bootEvidence: evidence.reachable === true ? "device-reconnected" : "not-observed",
    startedAt: evidence.startedAt || null,
    checkedAt: evidence.checkedAt || iso(),
    success: terminalState === "succeeded"
  };
}

function normalizeVersion(value) {
  return value === null || value === undefined ? null : String(value).trim().toLowerCase().replace(/^v/, "").replace(/^.*\//, "");
}

function availabilityObservation(event, settings = {}) {
  if (!event || !event.device) return null;
  if (event.kind === "unreachable") {
    const occurredAt = event.device.lastError && (event.device.lastError.occurredAt || event.device.lastError.at) || event.device.lastChecked || iso();
    return {
      schema: "shelly-admin.observation/2",
      id: `${event.device.id}:availability`,
      kind: "availability",
      category: "recovery",
      notify: true,
      deviceClass: event.device.deviceClass || "standard",
      prediction: false,
      device: reference(event.device),
      metric: "availability",
      observedAt: event.device.lastChecked || iso(),
      severity: "warning",
      lifecycle: "opened",
      openedAt: occurredAt,
      presentAt: null,
      updatedAt: occurredAt,
      clearedAt: null,
      observation: { state: "offline", missedScans: event.device.missedScans, error: event.device.lastError || null },
      confidence: "high",
      dataQuality: { source: "direct-device-request", sampleCount: 1 },
      reasons: ["The device did not respond to the current direct request. It remains in the persistent inventory."],
      disclaimer: "Offline status describes network reachability and does not prove device or electrical failure."
    };
  }
  if (event.kind === "recovered" || event.kind === "updated" && event.changes && event.changes.includes("health.reachable")) {
    const resolved = event.resolvedError || event.device.lastResolvedError || null;
    const offlineAt = resolved && (resolved.offlineSince || resolved.occurredAt || resolved.at);
    const recoveredAt = resolved && resolved.resolvedAt || event.device.lastChecked || iso();
    const offlineDurationMs = offlineAt ? Math.max(0, Date.parse(recoveredAt) - Date.parse(offlineAt)) : 0;
    const minimumMs = Math.max(0, Number(settings.recoveryMinOfflineMinutes) || 0) * 60000;
    if (minimumMs > 0 && offlineDurationMs < minimumMs) return null;
    return {
      schema: "shelly-admin.observation/2",
      id: `${event.device.id}:availability`,
      kind: "availability",
      category: "recovery",
      notify: true,
      deviceClass: event.device.deviceClass || "standard",
      prediction: false,
      device: reference(event.device),
      metric: "availability",
      observedAt: event.device.lastChecked || iso(),
      severity: "cleared",
      lifecycle: "cleared",
      openedAt: resolved && resolved.occurredAt || null,
      presentAt: null,
      updatedAt: resolved && resolved.resolvedAt || event.device.lastChecked || iso(),
      clearedAt: resolved && resolved.resolvedAt || event.device.lastChecked || iso(),
      observation: { state: "online", missedScans: 0, offlineDurationMs, resolvedError: resolved },
      confidence: "high",
      dataQuality: { source: "direct-device-request", sampleCount: 1 },
      reasons: ["The device responded again after an earlier offline observation."],
      disclaimer: "Recovery confirms current network reachability only."
    };
  }
  return null;
}

function restartObservation(device, historyUpdate) {
  return {
    schema: "shelly-admin.observation/2",
    id: `${device.id}:restart:uptimeSec`,
    kind: "restart",
    category: "restartPattern",
    notify: true,
    deviceClass: device.deviceClass || "standard",
    categoryName: device.deviceCategoryName || device.deviceClass || "standard",
    prediction: false,
    device: reference(device),
    metric: "uptimeSec",
    observedAt: historyUpdate.sample.at,
    severity: "warning",
    lifecycle: "opened",
    openedAt: historyUpdate.sample.at,
    presentAt: null,
    updatedAt: historyUpdate.sample.at,
    clearedAt: null,
    observation: { uptimeSec: historyUpdate.sample.metrics.uptimeSec, restartDetected: true, restart: historyUpdate.restartEvent || null },
    confidence: "medium",
    dataQuality: { source: "uptime-decrease", sampleCount: historyUpdate.meta.sampleCount },
    reasons: ["Reported uptime decreased compared with the previous sample."],
    disclaimer: "An uptime decrease usually indicates a restart but can also follow a counter reset or device API change."
  };
}

function availabilityPresentObservation(event) {
  if (!event || event.kind !== "unreachable-repeat" || !event.device) return null;
  const error = event.device.lastError || null;
  return {
    schema: "shelly-admin.observation/2",
    id: `${event.device.id}:availability`,
    kind: "availability",
    category: "recovery",
    notify: true,
    deviceClass: event.device.deviceClass || "standard",
    prediction: false,
    device: reference(event.device),
    metric: "availability",
    observedAt: event.device.lastChecked || iso(),
    severity: "warning",
    lifecycle: "present",
    openedAt: error && (error.occurredAt || error.at) || null,
    presentAt: event.device.lastChecked || iso(),
    updatedAt: null,
    clearedAt: null,
    observation: { state: "offline", missedScans: event.device.missedScans, error },
    confidence: "high",
    dataQuality: { source: "direct-device-request", sampleCount: error && error.occurrenceCount || 1 },
    reasons: ["The device remains unreachable but no duplicate opened transition was emitted."],
    disclaimer: "Offline status describes network reachability and does not prove device or electrical failure."
  };
}

function temperatureObservation(item) {
  const lifecycle = item.severity === "cleared" ? "cleared" : ["opened", "present", "updated"].includes(item.lifecycle) ? item.lifecycle : "opened";
  return {
    schema: "shelly-admin.observation/2",
    id: `${item.device.id}:temperature-safety:temperatureC`,
    kind: "temperature",
    category: "temperatureSafety",
    notify: true,
    deviceClass: item.device.deviceClass || "standard",
    prediction: false,
    device: item.device,
    metric: "temperatureC",
    observedAt: item.timestamp,
    severity: item.severity,
    lifecycle,
    openedAt: lifecycle === "opened" ? item.timestamp : null,
    presentAt: lifecycle === "present" ? item.timestamp : null,
    updatedAt: item.timestamp,
    clearedAt: lifecycle === "cleared" ? item.timestamp : null,
    observation: item.observation,
    thresholds: item.thresholds,
    confidence: item.observation.hardwareOvertemperature ? "high" : "medium",
    dataQuality: { source: item.observation.hardwareOvertemperature ? "device-overtemperature-flag" : "device-temperature", minimumConsecutive: item.thresholds.consecutive },
    reasons: [item.observation.hardwareOvertemperature ? "The device reported its hardware overtemperature flag." : `Temperature is classified as ${item.severity} using configured thresholds and hysteresis.`],
    disclaimer: item.disclaimer
  };
}

function temperatureCurrentObservation(device, safety) {
  return {
    schema: "shelly-admin.observation/2",
    id: `${device.id}:temperature-safety:temperatureC`,
    kind: "temperature",
    category: "temperatureSafety",
    notify: true,
    deviceClass: device.deviceClass || "standard",
    prediction: false,
    device: reference(device),
    metric: "temperatureC",
    observedAt: iso(),
    severity: safety.classification === "hardware-critical" ? "critical" : safety.classification,
    lifecycle: "present",
    openedAt: null,
    presentAt: iso(),
    updatedAt: null,
    clearedAt: null,
    observation: {
      temperatureC: finiteHealth(device.health && device.health.temperatureC),
      thresholdClassification: safety.classification,
      hardwareOvertemperature: Boolean(device.health && device.health.overtemperature)
    },
    thresholds: safety.thresholds,
    confidence: device.health && device.health.overtemperature ? "high" : "medium",
    dataQuality: { source: device.health && device.health.overtemperature ? "device-overtemperature-flag" : "device-temperature" },
    reasons: [`Temperature safety state remains ${safety.classification}.`],
    disclaimer: "Monitoring is not a certified fire-protection system and does not replace professional electrical safety measures."
  };
}

function finiteHealth(value) {
  const number = Number(value);
  return value === null || value === undefined || value === "" || !Number.isFinite(number) ? null : number;
}

function directReachable(device) {
  if (!device) return false;
  return typeof device.directReachable === "boolean" ? device.directReachable : device.reachable !== false;
}

function publicDeviceState(device) {
  return {
    ...device,
    confirmedOffline: device && device.reachable === false,
    reachable: directReachable(device),
    health: { ...(device && device.health || {}), reachable: directReachable(device) }
  };
}

function removeDeviceFromFindings(findings, deviceId) {
  if (!findings || typeof findings !== "object") return buildFindings([]);
  const id = String(deviceId);
  const clone = JSON.parse(JSON.stringify(findings));
  const keep = (item) => !item || !item.device || String(item.device.id) !== id;
  if (Array.isArray(clone.findings)) clone.findings = clone.findings.filter(keep);
  if (clone.cards && typeof clone.cards === "object") {
    for (const key of Object.keys(clone.cards)) {
      if (Array.isArray(clone.cards[key])) clone.cards[key] = clone.cards[key].filter(keep);
    }
  }
  const cards = clone.findings || [];
  const anomalyCards = cards.filter((item) => ["trends", "resources", "electrical"].includes(item.category));
  clone.findingsSummary = {
    total: cards.length,
    actionable: cards.filter((item) => item.actionable).length,
    firmwareUpdates: cards.filter((item) => item.category === "firmware" && item.actionable).length,
    temperatureWarnings: cards.filter((item) => item.category === "temperature" && ["warning", "critical"].includes(item.severity)).length,
    offlineDevices: cards.filter((item) => item.category === "recovery" && item.currentValue && item.currentValue.value === "offline").length,
    anomalies: anomalyCards.length,
    actionableAnomalies: anomalyCards.filter((item) => item.actionable).length,
    informational: cards.filter((item) => !item.actionable).length,
    critical: cards.filter((item) => item.severity === "critical").length
  };
  clone.summaryText = `${clone.findingsSummary.firmwareUpdates} policy-eligible firmware updates • ${clone.findingsSummary.temperatureWarnings} temperature warnings • ${clone.findingsSummary.offlineDevices} offline • ${clone.findingsSummary.actionableAnomalies} actionable anomalies • ${clone.findingsSummary.critical} critical`;
  clone.summaryTextDe = `${clone.findingsSummary.firmwareUpdates} berechtigte Firmwareupdates • ${clone.findingsSummary.temperatureWarnings} Temperaturwarnungen • ${clone.findingsSummary.offlineDevices} offline • ${clone.findingsSummary.actionableAnomalies} handlungsrelevante Anomalien • ${clone.findingsSummary.critical} kritisch`;
  clone.empty = clone.findingsSummary.actionable === 0;
  clone.actionableEmpty = clone.empty;
  clone.hasInformation = cards.length > 0;
  return clone;
}

function editorDeviceSummary(device) {
  return {
    id: device.id || null,
    name: device.name || null,
    displayName: device.displayName || null,
    room: device.room || null,
    floor: device.floor || null,
    hostname: device.hostname || null,
    model: device.model || device.modelCode || null,
    type: device.type || null,
    generation: finiteHealth(device.generation),
    ip: device.ip || null,
    reachable: typeof device.directReachable === "boolean" ? device.directReachable : typeof device.reachable === "boolean" ? device.reachable : null,
    confirmedOffline: device.reachable === false,
    lastScan: device.lastScan || null,
    deviceClass: device.deviceClass || "standard",
    overrides: device.deviceOverrides || {},
    firmware: device.firmware || null
  };
}

function editorDeviceDetails(device, history, currentFindings, config, scheduledRebootState) {
  const health = device.health || {};
  const uptime = deviceUptimeStatus(device, history);
  const effective = device.effectiveSettings || {};
  const origins = device.effectiveSettingOrigins || {};
  const deviceFindings = (currentFindings && Array.isArray(currentFindings.findings) ? currentFindings.findings : [])
    .filter((finding) => finding.device && String(finding.device.id) === String(device.id));
  // Acknowledged findings stay visible in their own section (and can be undone).
  const activeFindings = deviceFindings.filter((finding) => finding.acknowledged !== true);
  const acknowledgedFindings = deviceFindings.filter((finding) => finding.acknowledged === true);
  const resolved = [device.lastResolvedError, ...(Array.isArray(device.errorHistory) ? device.errorHistory : [])]
    .filter((item) => item && item.status === "resolved")
    .map(safeResolvedError)
    .filter((item, index, list) => list.findIndex((candidate) => JSON.stringify(candidate) === JSON.stringify(item)) === index)
    .slice(-10)
    .reverse();
  return {
    persistentInventoryEntry: true,
    identity: {
      id: device.id || null,
      name: device.name || null,
      displayName: device.displayName || null,
      room: device.room || null,
      floor: device.floor || null,
      hostname: device.hostname || null
    },
    displayName: device.displayName || null,
    room: device.room || null,
    floor: device.floor || null,
    model: device.model || device.modelCode || null,
    generation: finiteHealth(device.generation),
    ip: device.ip || null,
    reachable: typeof device.directReachable === "boolean" ? device.directReachable : typeof device.reachable === "boolean" ? device.reachable : null,
    confirmedOffline: device.reachable === false,
    lastScan: device.lastScan || null,
    deviceClass: device.deviceClass || "standard",
    overrides: device.deviceOverrides || {},
    effectiveSettings: effective,
    effectiveSettingOrigins: origins,
    note: device.effectiveSettings && device.effectiveSettings.deviceNote || null,
    lastSeen: device.lastSeen || null,
    lastChecked: device.lastChecked || null,
    firmware: {
      current: device.firmware && device.firmware.current || null,
      stableAvailable: device.firmware && device.firmware.available && device.firmware.available.stable || null,
      betaAvailable: device.firmware && device.firmware.available && device.firmware.available.beta || null,
      policy: config && config.firmwarePolicy || "stable"
    },
    temperatureC: finiteHealth(health.temperatureC),
    latencyMs: finiteHealth(health.latencyMs),
    ...uptime,
    scheduledReboot: scheduledRebootInfo(device, scheduledRebootState, scheduledRebootConfig(effective, config && config.scheduledReboot, origins)),
    resources: {
      ramFreePct: finiteHealth(health.ramFreePct ?? ratioValue(health.ramFree, health.ramSize)),
      fsFreePct: finiteHealth(health.fsFreePct ?? ratioValue(health.fsFree, health.fsSize))
    },
    activeFindings,
    acknowledgedFindings,
    resolvedErrors: resolved,
    baselines: deviceBaselines(history, device.id, config),
    history: deviceHistoryMetadata(history, device.id)
  };
}

function safeResolvedError(error) {
  return {
    code: error.code || null,
    status: "resolved",
    occurredAt: error.occurredAt || error.at || null,
    lastOccurredAt: error.lastOccurredAt || null,
    resolvedAt: error.resolvedAt || null,
    resolution: error.resolution || null,
    occurrenceCount: finiteHealth(error.occurrenceCount)
  };
}

function deviceBaselines(history, deviceId, config) {
  if (!history || typeof history.series !== "function") return {};
  const days = config && config.anomaly && Number(config.anomaly.baselineWindowDays) || 30;
  const after = Date.now() - days * 86400000;
  const metrics = ["latencyMs", "temperatureC", "ramFreePct", "fsFreePct", "powerW", "currentA", "voltageV", "energyWh"];
  const output = {};
  for (const metric of metrics) {
    let values = history.series(deviceId, metric, { after }).map((sample) => finite(sample.value)).filter((value) => value !== null);
    let retainedFallback = false;
    if (!values.length) {
      values = history.series(deviceId, metric).map((sample) => finite(sample.value)).filter((value) => value !== null);
      retainedFallback = values.length > 0;
    }
    if (!values.length) continue;
    const center = median(values);
    output[metric] = {
      method: "stored-history-median-and-MAD",
      windowDays: days,
      retainedFallback,
      count: values.length,
      median: rounded(center),
      mad: rounded(mad(values, center)),
      p05: rounded(percentile(values, 0.05)),
      p95: rounded(percentile(values, 0.95))
    };
  }
  return output;
}

function deviceHistoryMetadata(history, deviceId) {
  const entry = history && typeof history.get === "function" ? history.get(deviceId) : null;
  const meta = entry && entry.meta || {};
  return {
    sampleCount: finiteHealth(meta.sampleCount),
    firstSampleAt: meta.firstSampleAt ? iso(meta.firstSampleAt) : null,
    lastSampleAt: meta.lastSampleAt ? iso(meta.lastSampleAt) : null,
    samplesSinceChange: finiteHealth(meta.samplesSinceChange),
    lastChangeAt: meta.lastChangeAt ? iso(meta.lastChangeAt) : null,
    lastChangeReasons: Array.isArray(meta.lastChangeReasons) ? meta.lastChangeReasons.slice(0, 10) : []
  };
}

function ratioValue(value, total) {
  const numerator = finite(value);
  const denominator = finite(total);
  return numerator !== null && denominator !== null && denominator > 0 ? numerator / denominator * 100 : null;
}

function rounded(value) {
  return value === null ? null : Math.round(value * 1000) / 1000;
}

function capitalize(value) {
  return String(value).charAt(0).toUpperCase() + String(value).slice(1);
}

function busyError(operation, run) {
  const error = new Error(`A ${operation} run is already active.`);
  error.code = "ERR_BUSY";
  error.retryable = true;
  error.details = { activeRun: lifecycle(run, stateForPhase(run.phase)) };
  return error;
}

function isAbortError(error) {
  return Boolean(error && error.code === "ERR_ABORTED");
}

function bounded(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && String(value).trim() !== "" ? Math.max(min, Math.min(max, number)) : fallback;
}

function booleanValue(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  return value !== false && value !== "false";
}

function normalizeMonitorScheduleState(value) {
  const devices = value && typeof value === "object" && value.devices && typeof value.devices === "object"
    ? Object.fromEntries(Object.entries(value.devices).filter(([, timestamp]) => Number.isFinite(Date.parse(timestamp || ""))))
    : {};
  return { schema: "shelly-admin.monitor-schedule-state/1", devices };
}

function normalizeBetaFirmwareNoticeState(value) {
  const source = value && typeof value === "object" && value.devices && typeof value.devices === "object" ? value.devices : {};
  const devices = {};
  for (const [id, entry] of Object.entries(source)) {
    if (!entry || typeof entry !== "object" || !entry.version) continue;
    devices[String(id)] = {
      version: String(entry.version),
      notifiedAt: Number.isFinite(Date.parse(entry.notifiedAt || "")) ? entry.notifiedAt : null
    };
  }
  return { schema: "shelly-admin.beta-firmware-notice-state/1", devices };
}

function scheduledRebootConfig(settings, fallback, origins = {}) {
  return {
    ...(fallback || {}),
    enabled: settings.autoRebootEnabled === true,
    intervalDays: settings.autoRebootIntervalDays,
    mode: settings.autoRebootMode,
    time: settings.autoRebootTime,
    settingOrigins: {
      enabled: origins.autoRebootEnabled || "global",
      intervalDays: origins.autoRebootIntervalDays || "global",
      mode: origins.autoRebootMode || "global",
      time: origins.autoRebootTime || "global"
    }
  };
}

function decorateStoredFindings(value, resolver) {
  const result = JSON.parse(JSON.stringify(value));
  const decorate = (item) => decorateDeviceRecord(item, resolver(item && item.device && item.device.id));
  result.findings = (result.findings || []).map(decorate);
  if (result.cards && typeof result.cards === "object") {
    for (const key of Object.keys(result.cards)) result.cards[key] = (result.cards[key] || []).map(decorate);
  }
  return result;
}

const ACK_SEVERITY_RANK = Object.freeze({ info: 0, notice: 0, warning: 1, critical: 2 });
function ackSeverityRank(value) { return ACK_SEVERITY_RANK[String(value || "").toLowerCase()] ?? 1; }
function normalizeAckSeverity(value) { const v = String(value || "").toLowerCase(); return Object.prototype.hasOwnProperty.call(ACK_SEVERITY_RANK, v) ? v : "warning"; }

module.exports = {
  ShellyAdminRuntime,
  availabilityObservation,
  availabilityPresentObservation,
  buildMaintenanceCompletion,
  evaluateCondition,
  normalizeConfig,
  normalizeTlsDeploymentMode,
  normalizeBetaFirmwareNoticeState,
  normalizeMonitorScheduleState,
  parsePolicies,
  reconcileFirmwareUpdate,
  resolveFirmwareCheckTimeoutMs,
  restartObservation,
  isTlsAlreadySecure,
  selectDevices,
  summarizeMaintenance,
  temperatureObservation
};
