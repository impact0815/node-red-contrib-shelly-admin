"use strict";

/**
 * Plans, prepares, deploys, and verifies Shelly HTTPS server certificates.
 *
 * Security boundary: CA material is trusted only from the configured CA file,
 * broker responses are validated before device mutation, certificate and key
 * uploads are ordered and length-checked, and success is reported only after a
 * verified post-reboot TLS handshake and device-identity check.
 */

const crypto = require("node:crypto");
const dns = require("node:dns/promises");
const fs = require("node:fs/promises");
const net = require("node:net");
const tls = require("node:tls");
const { iso, sleep, throwIfAborted } = require("./util");

const REQUIRED_METHODS = Object.freeze(["Shelly.PutHTTPServerCert", "Shelly.PutHTTPServerKey"]);
const MINIMUM_CERTIFICATE_FIRMWARE = "2.0.0";

class TlsCertificateService {
  constructor(options = {}) {
    this.client = options.client;
    this.backups = options.backupService;
    this.broker = options.brokerClient;
    this.resolveDns = typeof options.resolveDns === "function" ? options.resolveDns : resolveDnsAddresses;
    this.options = normalizeOptions(options.options || {});
    this.activeDeployments = new Map();
    this.activePreparations = new Map();
  }

  async capability(device, options = {}) {
    const generation = Number(device && device.generation) || null;
    const firmware = currentFirmware(device);
    if (generation !== null && generation < 2) {
      return {
        supported: false,
        certificatePreparationSupported: false,
        reason: "generation-1",
        message: "Generation 1 devices do not support Shelly HTTPS server certificate upload.",
        generation,
        firmware,
        minimumFirmware: MINIMUM_CERTIFICATE_FIRMWARE,
        firmwareBelowMinimum: false,
        requiredMethods: [...REQUIRED_METHODS],
        missingMethods: [...REQUIRED_METHODS],
        methods: [],
        clientCaBundleUpload: false,
        nextAction: "use-http-or-replace-device"
      };
    }
    let methods = device.capabilities && Array.isArray(device.capabilities.methods) ? device.capabilities.methods : [];
    if (!methods.length) {
      try {
        methods = await this.client.listMethods(device, options);
      } catch (error) {
        return {
          supported: false,
          certificatePreparationSupported: generation !== null && generation >= 2,
          reason: "method-discovery-failed",
          message: "The device RPC method list could not be read; TLS certificate capability is unknown and remains disabled.",
          generation,
          firmware,
          minimumFirmware: MINIMUM_CERTIFICATE_FIRMWARE,
          firmwareBelowMinimum: firmwareBelowMinimum(firmware),
          requiredMethods: [...REQUIRED_METHODS],
          missingMethods: [...REQUIRED_METHODS],
          methods: [],
          clientCaBundleUpload: false,
          nextAction: generation !== null && generation >= 2 ? "prepare-certificate-for-manual-upload-or-retry-capability-check" : "check-reachability-credentials-and-retry",
          error: { code: error.code || "ERR_TLS_METHODS", message: error.message }
        };
      }
    }
    const available = new Set(methods.map(String));
    const missing = REQUIRED_METHODS.filter((method) => !available.has(method));
    const belowMinimum = firmwareBelowMinimum(firmware);
    const supported = !belowMinimum && missing.length === 0;
    const reason = belowMinimum ? "firmware-below-2.0.0" : missing.length ? "methods-not-advertised" : null;
    const message = belowMinimum
      ? `Firmware ${firmware} is below ${MINIMUM_CERTIFICATE_FIRMWARE}; update firmware and verify that ${REQUIRED_METHODS.join(" and ")} are advertised.`
      : missing.length
        ? `The device does not advertise required RPC method(s): ${missing.join(", ")}.`
        : "The required Shelly HTTPS server certificate RPC methods are advertised.";
    return {
      supported,
      certificatePreparationSupported: generation !== null && generation >= 2,
      reason,
      message,
      generation,
      firmware,
      minimumFirmware: MINIMUM_CERTIFICATE_FIRMWARE,
      firmwareBelowMinimum: belowMinimum,
      requiredMethods: [...REQUIRED_METHODS],
      missingMethods: missing,
      methods: [...available].filter((name) => /HTTPServer(?:Cert|Key|CA)/.test(name)).sort(),
      clientCaBundleUpload: available.has("Shelly.PutHTTPServerCABundle"),
      nextAction: supported ? "certificate-deployment-available" : "prepare-certificate-for-manual-upload"
    };
  }

  desiredCertificate(device, options = {}) {
    const certificate = options.certificate && typeof options.certificate === "object" ? options.certificate : {};
    const suffix = normalizeDnsSuffix(certificate.dnsSuffix || this.options.dnsSuffix);
    const identity = certificate.dnsName
      ? { dnsName: normalizeDnsName(certificate.dnsName), source: "explicit", fallback: false, fallbackReason: null, collisionDeviceIds: [] }
      : deriveInventoryDnsIdentity(device, suffix, options.inventoryDevices);
    const includeIpSan = certificate.includeIpSan !== undefined ? certificate.includeIpSan === true : this.options.includeIpSan;
    const validDays = bounded(certificate.validDays, 7, 825, this.options.validDays);
    const renewBeforeDays = bounded(certificate.renewBeforeDays, 1, Math.min(365, validDays - 1), Math.min(this.options.renewBeforeDays, validDays - 1));
    return {
      profile: "shelly-https-server",
      dnsName: identity.dnsName,
      dnsSans: [identity.dnsName],
      dnsNameSource: identity.source,
      dnsNameFallback: identity.fallback,
      dnsNameFallbackReason: identity.fallbackReason,
      collisionDeviceIds: identity.collisionDeviceIds,
      ipSans: includeIpSan && device.ip ? [String(device.ip)] : [],
      includeIpSan,
      validDays,
      renewBeforeDays
    };
  }

  async plan(device, options = {}) {
    const desired = this.desiredCertificate(device, options);
    const [capability, backupCapability, broker, ca, dnsGate] = await Promise.all([
      this.capability(device, options),
      this.backups && typeof this.backups.capability === "function"
        ? this.backups.capability(device, options)
        : Promise.resolve({ supported: false, reason: "backup-service-unavailable" }),
      this.brokerHealth(),
      this.loadCaCertificate(),
      this.checkDnsGate(device, desired, options)
    ]);
    const backup = this.backups && typeof this.backups.freshness === "function"
      ? this.backups.freshness(device.id)
      : { state: "missing", fresh: false, ageDays: null, latest: null };
    // Without a usable CA the certificate cannot be verified, but a plain
    // probe of port 443 still tells whether HTTPS exists at all. Gen1 has no
    // HTTPS server, so it is not probed.
    const observed = ca.ok
      ? await this.inspectHttps(device, desired, ca.pem, { ...options, verifyIdentity: false })
      : Number(device.generation) === 1
        ? { status: "missing", verified: false, caTrusted: null, error: ca.error }
        : await this.probeHttpsWithoutCa(device, desired, ca.error, options);
    const reasons = [];
    const preparationReasons = [];
    if (!this.options.enabled) reasons.push("automation-disabled");
    if (!this.options.enabled) preparationReasons.push("automation-disabled");
    if (device.reachable === false) reasons.push("device-unreachable");
    if (device.reachable === false) preparationReasons.push("device-unreachable");
    if (!capability.supported) reasons.push(capability.reason || "certificate-upload-unsupported");
    if (!capability.certificatePreparationSupported) preparationReasons.push(capability.reason || "certificate-preparation-unsupported");
    if (this.options.requireFreshBackup && !backupCapability.supported) reasons.push("backup-unsupported");
    if (!broker.ok) reasons.push("broker-unavailable");
    if (!broker.ok) preparationReasons.push("broker-unavailable");
    if (!ca.ok) reasons.push("ca-unavailable");
    if (!ca.ok) preparationReasons.push("ca-unavailable");
    if (!dnsGate.matched) reasons.push(dnsGate.reason);
    if (!dnsGate.matched) preparationReasons.push(dnsGate.reason);
    return {
      schema: "shelly-admin.tls-plan/1",
      timestamp: iso(),
      planId: `tls-plan-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
      device: deviceReference(device),
      eligible: reasons.length === 0,
      reasons,
      preparationEligible: preparationReasons.length === 0,
      preparationReasons,
      capability,
      broker: { healthy: broker.ok, status: broker.status, error: broker.error || null },
      desired,
      dnsGate,
      observed,
      backupGate: {
        required: this.options.requireFreshBackup,
        capability: backupCapability,
        state: backup.state,
        fresh: backup.fresh === true,
        ageDays: backup.ageDays,
        latest: backup.latest ? { id: backup.latest.id, capturedAt: backup.latest.capturedAt, sha256: backup.latest.sha256 } : null,
        action: this.options.requireFreshBackup && !backup.fresh ? "create-before-deploy" : "none"
      },
      requiresReboot: true,
      preparationRequiresReboot: false,
      rolling: true,
      maxSimultaneouslyUnavailable: 1,
      warnings: [
        "The CA private key remains on the Raspberry Pi host and is never mounted into Node-RED.",
        "A missing or stale native backup is created before certificate upload and causes an additional controlled reboot.",
         "The device private key is uploaded over the device's currently configured transport. An initial HTTP bootstrap exposes that key to the local network; use an isolated trusted network and verify keyTransport in the deployment result.",
        "Enhanced Security and mTLS are not enabled by this operation; HTTP remains the recovery path during the pilot."
      ]
    };
  }

  async checkDnsGate(device, desired, options = {}) {
    const hostname = desired && desired.dnsName ? normalizeDnsName(desired.dnsName) : null;
    const inventoryIp = normalizeIpAddress(device && device.ip);
    if (!hostname) return dnsGateFailure("dns-name-invalid", hostname, inventoryIp, [], null);
    if (!inventoryIp) return dnsGateFailure("inventory-ip-invalid", hostname, inventoryIp, [], null);
    try {
      const records = await this.resolveDns(hostname, options);
      const resolvedAddresses = normalizeResolvedAddresses(records);
      if (!resolvedAddresses.length) return dnsGateFailure("dns-unresolved", hostname, inventoryIp, [], null);
      if (!resolvedAddresses.includes(inventoryIp)) return dnsGateFailure("dns-inventory-ip-mismatch", hostname, inventoryIp, resolvedAddresses, null);
      return {
        required: true,
        hostname,
        inventoryIp,
        resolvedAddresses,
        matched: true,
        status: "matched",
        reason: null,
        checkedAt: iso(),
        error: null
      };
    } catch (error) {
      return dnsGateFailure("dns-unresolved", hostname, inventoryIp, [], error);
    }
  }

  deploy(device, options = {}) {
    const key = String(device && (device.id || device.ip) || "unknown").toLowerCase();
    const active = this.activeDeployments.get(key);
    if (active) return active;
    const deployment = this.deployOnce(device, options);
    this.activeDeployments.set(key, deployment);
    deployment.finally(() => {
      if (this.activeDeployments.get(key) === deployment) this.activeDeployments.delete(key);
    }).catch(() => {});
    return deployment;
  }

  prepare(device, options = {}) {
    const key = `prepare:${String(device && (device.id || device.ip) || "unknown").toLowerCase()}`;
    const active = this.activePreparations.get(key);
    if (active) return active;
    const preparation = this.prepareOnce(device, options);
    this.activePreparations.set(key, preparation);
    preparation.finally(() => {
      if (this.activePreparations.get(key) === preparation) this.activePreparations.delete(key);
    }).catch(() => {});
    return preparation;
  }

  async prepareOnce(device, options = {}) {
    const progress = (phase, extra = {}) => {
      if (typeof options.onProgress === "function") options.onProgress({ phase, device: deviceReference(device), ...extra });
    };
    const startedAt = iso();
    let issued = null;
    try {
      progress("preflight");
      const plan = await this.plan(device, options);
      if (!plan.preparationEligible) {
        const dnsBlocked = plan.dnsGate && !plan.dnsGate.matched;
        throw Object.assign(new Error(`Device ${device.id} is not eligible for HTTPS certificate preparation`), {
          code: dnsBlocked ? "ERR_TLS_DNS_GATE" : "ERR_TLS_PREPARATION_BLOCKED",
          details: plan
        });
      }

      const reached = await this.client.probe(device.ip, { ...options, device });
      assertIdentity(device, reached);
      throwIfAborted(options.signal);

      progress("dns-preflight");
      const dnsGate = await this.checkDnsGate(device, plan.desired, options);
      if (!dnsGate.matched) throw dnsGateError(device, dnsGate);

      progress("issuing");
      const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
      const pkiName = normalizeBrokerName(`shelly-${device.id}-${stamp}`);
      issued = await this.broker.issueCertificate({
        request_id: normalizeBrokerName(`prepare-${device.id}-${stamp}`),
        pki_name: pkiName,
        dns_sans: plan.desired.dnsSans,
        ip_sans: plan.desired.ipSans,
        valid_days: plan.desired.validDays
      });

      const trustedCa = await this.loadCaCertificate();
      if (!trustedCa.ok) throw Object.assign(new Error(trustedCa.error && trustedCa.error.message || "Configured CA certificate is unavailable"), { code: trustedCa.error && trustedCa.error.code || "ERR_TLS_CA" });
      const material = validateIssuedMaterial(issued, plan.desired, trustedCa.pem);
      progress("prepared-manual-upload");
      return {
        schema: "shelly-admin.tls-preparation-result/1",
        timestamp: iso(),
        operationId: `tls-prepare-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
        state: "prepared",
        startedAt,
        completedAt: iso(),
        device: deviceReference(device),
        plan,
        dnsGate,
        deviceChanged: false,
        rebooted: false,
        certificate: {
          pkiName: issued.pki_name,
          fingerprintSha256: issued.sha256_fingerprint || material.fingerprintSha256,
          notAfter: normalizeCertificateDate(issued.not_after),
          dnsSans: [...plan.desired.dnsSans],
          ipSans: [...plan.desired.ipSans],
          algorithm: issued.algorithm || "EC",
          curve: issued.curve || "prime256v1"
        },
        manualUpload: {
          required: true,
          storage: "pki-broker-host",
          pkiName: issued.pki_name,
          certificateFile: `issued/${issued.pki_name}.crt`,
          privateKeyFile: `private/${issued.pki_name}.key`,
          caCertificateFile: "ca.crt",
          exportCommand: `sudo /usr/local/sbin/shelly-pki-export-manual --pki-name '${issued.pki_name}' --output-dir /secure/export/path`,
          privateKeyIncludedInMessage: false,
          nextAction: "export-on-pki-host-and-upload-manually"
        }
      };
    } finally {
      if (issued) {
        issued.private_key_pem = "";
        issued.certificate_pem = "";
        issued.ca_certificate_pem = "";
      }
      issued = null;
    }
  }

  async deployOnce(device, options = {}) {
    const progress = (phase, extra = {}) => {
      if (typeof options.onProgress === "function") options.onProgress({ phase, device: deviceReference(device), ...extra });
    };
    let issued = null;
    const startedAt = iso();
    try {
      progress("preflight");
      const plan = await this.plan(device, options);
      if (!plan.eligible) {
        throw Object.assign(new Error(`Device ${device.id} is not eligible for HTTPS certificate deployment`), {
          code: plan.dnsGate && !plan.dnsGate.matched ? "ERR_TLS_DNS_GATE" : "ERR_TLS_UNSUPPORTED",
          details: plan
        });
      }
      const reached = await this.client.probe(device.ip, { ...options, device });
      assertIdentity(device, reached);

      let backup = plan.backupGate;
      if (this.options.requireFreshBackup && !backup.fresh) {
        progress("backup");
        const created = await this.backups.create(device, {
          ...options,
          dryRun: false,
          encrypt: true,
          onProgress: (item) => progress(`backup-${item.phase}`, { backupProgress: item })
        });
        backup = { ...this.backups.freshness(device.id), created: sanitizeBackupResult(created) };
        const afterBackup = await this.client.probe(device.ip, { ...options, device });
        assertIdentity(device, afterBackup);
      }

      throwIfAborted(options.signal);
      progress("dns-preflight");
      const dnsGate = await this.checkDnsGate(device, plan.desired, options);
      if (!dnsGate.matched) throw dnsGateError(device, dnsGate);
      progress("issuing");
      const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
      const base = normalizeBrokerName(`shelly-${device.id}-${stamp}`);
      issued = await this.broker.issueCertificate({
        request_id: normalizeBrokerName(`deploy-${device.id}-${stamp}`),
        pki_name: base,
        dns_sans: plan.desired.dnsSans,
        ip_sans: plan.desired.ipSans,
        valid_days: plan.desired.validDays
      });

      const trustedCa = await this.loadCaCertificate();
      if (!trustedCa.ok) throw Object.assign(new Error(trustedCa.error && trustedCa.error.message || "Configured CA certificate is unavailable"), { code: trustedCa.error && trustedCa.error.code || "ERR_TLS_CA" });
      const material = validateIssuedMaterial(issued, plan.desired, trustedCa.pem);

      progress("uploading-certificate");
      const certificateUpload = await this.uploadPem(device, "Shelly.PutHTTPServerCert", material.certificatePem, options);
      progress("uploading-private-key");
      const keyUpload = await this.uploadPem(device, "Shelly.PutHTTPServerKey", material.privateKeyPem, options);
      if (!certificateUpload.complete || !keyUpload.complete || !keyUpload.response || keyUpload.response.restart_required !== true) {
        throw Object.assign(new Error("Device did not accept the matching certificate/key pair"), { code: "ERR_TLS_CERT_KEY_REJECTED" });
      }

      throwIfAborted(options.signal);
      progress("rebooting");
      await this.client.reboot(device, options).catch((error) => {
        if (!isRebootLike(error)) throw error;
      });

      progress("verifying-https");
      const verification = await this.waitForHttps(device, plan.desired, trustedCa.pem, issued.sha256_fingerprint, options);
      assertPostRebootVerification(verification, plan.desired);
      return {
        schema: "shelly-admin.tls-deployment-result/1",
        timestamp: iso(),
        operationId: `tls-op-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
        state: "succeeded",
        startedAt,
        completedAt: iso(),
        device: deviceReference(device),
        transport: "https",
         keyTransport: keyUpload.transport || "unknown",
         securityWarnings: keyUpload.transport === "http"
           ? ["The device private key was bootstrapped over HTTP. Treat the local network as trusted and rotate the certificate if transport exposure is suspected."]
           : [],
        backup,
        dnsGate,
        upload: {
          certificateBytes: certificateUpload.bytes,
          certificateChunks: certificateUpload.chunks,
          certificateRestartRequired: certificateUpload.response && certificateUpload.response.restart_required === true,
          keyBytes: keyUpload.bytes,
          keyChunks: keyUpload.chunks,
          keyRestartRequired: keyUpload.response.restart_required === true,
           keyTransport: keyUpload.transport || "unknown",
          complete: certificateUpload.complete && keyUpload.complete
        },
        certificate: {
          pkiName: issued.pki_name,
          fingerprintSha256: issued.sha256_fingerprint,
          notAfter: normalizeCertificateDate(issued.not_after),
          dnsSans: [...plan.desired.dnsSans],
          ipSans: [...plan.desired.ipSans],
          algorithm: issued.algorithm || "EC",
          curve: issued.curve || "prime256v1"
        },
        verification
      };
    } finally {
      if (issued) {
        issued.private_key_pem = "";
        issued.certificate_pem = "";
        issued.ca_certificate_pem = "";
      }
      issued = null;
    }
  }

  async brokerHealth() {
    if (!this.options.enabled) return { ok: false, status: "disabled", error: { code: "ERR_TLS_DISABLED", message: "TLS automation is disabled in the Shelly Admin configuration." } };
    try {
      const value = await this.broker.health();
      return { ok: value && value.status === "ok", status: value && value.status || "unknown", checks: value && value.checks || null };
    } catch (error) {
      return { ok: false, status: "unavailable", error: { code: error.code || "ERR_PKI_BROKER", message: error.message } };
    }
  }

  async loadCaCertificate() {
    try {
      const pem = await fs.readFile(this.options.caPath, "utf8");
      if (!pem.includes("BEGIN CERTIFICATE")) throw Object.assign(new Error("Configured CA file is not a PEM certificate"), { code: "ERR_TLS_CA_INVALID" });
      return { ok: true, pem };
    } catch (error) {
      return { ok: false, pem: null, error: { code: error.code || "ERR_TLS_CA", message: error.message } };
    }
  }

  async uploadPem(device, method, pem, options = {}) {
    const bytes = Buffer.from(String(pem), "ascii");
    if (!bytes.length) throw Object.assign(new Error(`Cannot upload empty PEM data with ${method}`), { code: "ERR_TLS_UPLOAD_EMPTY" });
    let response = null;
    let chunks = 0;
    let uploaded = 0;
     let transport = null;
    const send = typeof this.client.rpcPost === "function"
      ? this.client.rpcPost.bind(this.client)
      : this.client.rpc.bind(this.client);
    for (let offset = 0; offset < bytes.length; offset += this.options.chunkSize) {
      throwIfAborted(options.signal);
      const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + this.options.chunkSize));
       const rpcResponse = await send(device.ip, method, {
        data: chunk.toString("ascii"),
        append: offset > 0
       }, { ...options, device });
       response = rpcResponse.data;
       const currentTransport = rpcResponse.connection && rpcResponse.connection.protocol || null;
       if (transport && currentTransport && currentTransport !== transport) {
         throw Object.assign(new Error(`${method} changed transport during a chunked PEM upload`), { code: "ERR_TLS_UPLOAD_TRANSPORT_CHANGED" });
       }
       transport = transport || currentTransport;
      chunks += 1;
      uploaded += chunk.length;
      const deviceLength = Number(response && response.len);
      if (!Number.isSafeInteger(deviceLength) || deviceLength !== uploaded) {
        throw Object.assign(new Error(`${method} did not reconstruct the complete PEM payload (${deviceLength || 0}/${uploaded} bytes)`), {
          code: "ERR_TLS_UPLOAD_LENGTH",
          details: { method, expectedBytes: uploaded, deviceBytes: Number.isFinite(deviceLength) ? deviceLength : null, chunk: chunks }
        });
      }
    }
     return {
       response,
       bytes: uploaded,
       chunks,
       complete: uploaded === bytes.length,
       ...(transport ? { transport } : {})
     };
  }

  async waitForHttps(device, desired, ca, fingerprint, options = {}) {
    const deadline = Date.now() + (options.rebootTimeoutMs || this.options.rebootTimeoutMs);
    let lastError = null;
    while (Date.now() < deadline) {
      throwIfAborted(options.signal);
      try {
        return await this.inspectHttps(device, desired, ca, { ...options, fingerprint, verifyIdentity: true });
      } catch (error) {
        lastError = error;
        await sleep(3000, options.signal);
      }
    }
    throw Object.assign(new Error(`HTTPS validation failed for ${device.id}`), {
      code: "ERR_TLS_VERIFY_TIMEOUT",
      retryable: true,
      cause: lastError
    });
  }

  /**
   * Read-only HTTPS probe used when no trusted CA is configured. The peer
   * certificate is NOT trusted; the result only distinguishes "no HTTPS
   * listener" (missing) from "HTTPS present but not verifiable" (unverified).
   * Nothing is sent to the device besides the TLS handshake.
   */
  async probeHttpsWithoutCa(device, desired, caError, options = {}) {
    try {
      const certificate = await tlsHandshake({
        host: device.ip,
        port: 443,
        serverName: desired.dnsName,
        verify: false,
        timeoutMs: options.timeoutMs || this.options.handshakeTimeoutMs,
        signal: options.signal
      });
      return {
        status: "unverified",
        verified: false,
        caTrusted: null,
        hostnameMatched: null,
        fingerprintSha256: String(certificate.fingerprint256 || "") || null,
        notAfter: normalizeCertificateDate(certificate.valid_to),
        error: caError || null
      };
    } catch (error) {
      const status = certificateStatusFromError(error);
      return {
        status: status === "missing" ? "missing" : "unknown",
        verified: false,
        caTrusted: null,
        hostnameMatched: null,
        error: { code: error.code || "ERR_TLS_INSPECT", message: error.message },
        caError: caError || null
      };
    }
  }

  async inspectHttps(device, desired, ca, options = {}) {
    try {
      const certificate = await tlsHandshake({
        host: device.ip,
        port: 443,
        serverName: desired.dnsName,
        ca,
        timeoutMs: options.timeoutMs || this.options.handshakeTimeoutMs,
        signal: options.signal
      });
      const fingerprint = String(certificate.fingerprint256 || "");
      if (options.fingerprint && normalizeFingerprint(fingerprint) !== normalizeFingerprint(options.fingerprint)) {
        throw Object.assign(new Error("HTTPS certificate fingerprint does not match the issued certificate"), { code: "ERR_TLS_FINGERPRINT" });
      }
      const sanValidation = validatePeerCertificateSans(certificate, desired);
      let identityMatched = null;
      if (options.verifyIdentity) {
        const connection = this.client.connection(device.ip, { device });
        const response = await this.client.request(`https://${device.ip}/rpc/Shelly.GetDeviceInfo`, {
          timeoutMs: options.timeoutMs || this.options.handshakeTimeoutMs,
          username: connection.username || this.client.username,
          password: connection.password || this.client.password,
          rejectUnauthorized: true,
          ca,
          serverName: desired.dnsName,
          fingerprint256: options.fingerprint,
          signal: options.signal
        });
        const actualId = response && response.data && (response.data.id || response.data.device_id);
        identityMatched = String(actualId || "").toLowerCase() === String(device.id).toLowerCase();
        if (!identityMatched) throw Object.assign(new Error(`HTTPS identity mismatch: expected ${device.id}, reached ${actualId || "unknown"}`), { code: "ERR_TLS_IDENTITY" });
      }
      const notAfter = normalizeCertificateDate(certificate.valid_to);
      const remainingDays = Number.isFinite(Date.parse(notAfter || "")) ? (Date.parse(notAfter) - Date.now()) / 86400000 : null;
      return {
        status: remainingDays !== null && remainingDays <= 0 ? "expired" : remainingDays !== null && remainingDays <= desired.renewBeforeDays ? "expiring" : "valid",
        verified: true,
        caTrusted: true,
        hostnameMatched: sanValidation.dnsSanMatched,
        dnsSanMatched: sanValidation.dnsSanMatched,
        ipSanMatched: sanValidation.ipSanMatched,
        fingerprintMatched: options.fingerprint ? true : null,
        identityMatched,
        fingerprintSha256: fingerprint || null,
        notBefore: normalizeCertificateDate(certificate.valid_from),
        notAfter,
        remainingDays: remainingDays === null ? null : Math.round(remainingDays * 10) / 10,
        subjectAltName: certificate.subjectaltname || null
      };
    } catch (error) {
      if (options.verifyIdentity) throw error;
      return {
        status: certificateStatusFromError(error),
        verified: false,
        caTrusted: false,
        hostnameMatched: error && error.code === "ERR_TLS_CERT_ALTNAME_INVALID" ? false : null,
        error: { code: error.code || "ERR_TLS_INSPECT", message: error.message }
      };
    }
  }
}

/**
 * TLS handshake returning the peer certificate. `verify:false` is only used by
 * the read-only presence probe and never for deployment verification.
 */
function tlsHandshake({ host, port, serverName, ca, timeoutMs, signal, verify = true }) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(Object.assign(new Error("Operation aborted"), { code: "ERR_ABORTED" }));
      return;
    }
    let settled = false;
    let abortHandler;
    const socket = tls.connect(verify === false
      ? { host, port, servername: serverName, rejectUnauthorized: false }
      : { host, port, servername: serverName, ca, rejectUnauthorized: true });
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal && abortHandler) signal.removeEventListener("abort", abortHandler);
      socket.destroy();
      callback(value);
    };
    const timer = setTimeout(() => finish(reject, Object.assign(new Error("TLS handshake timeout"), { code: "ETIMEDOUT" })), Math.max(1000, Number(timeoutMs) || 5000));
    socket.once("secureConnect", () => finish(resolve, socket.getPeerCertificate(true)));
    socket.once("error", (error) => finish(reject, error));
    if (signal) {
      abortHandler = () => finish(reject, Object.assign(new Error("Operation aborted"), { code: "ERR_ABORTED" }));
      signal.addEventListener("abort", abortHandler, { once: true });
    }
  });
}

function validateIssuedMaterial(issued, desired, trustedCaPem) {
  try {
    const certificateBlocks = extractPemBlocks(issued && issued.certificate_pem, "CERTIFICATE");
    const privateKeyBlocks = extractPrivateKeyBlocks(issued && issued.private_key_pem);
    const brokerCaBlocks = extractPemBlocks(issued && issued.ca_certificate_pem, "CERTIFICATE");
    const trustedCaBlocks = extractPemBlocks(trustedCaPem, "CERTIFICATE");
    if (!certificateBlocks.length || privateKeyBlocks.length !== 1 || !brokerCaBlocks.length || !trustedCaBlocks.length) {
      throw Object.assign(new Error("PKI broker returned incomplete PEM material"), { code: "ERR_TLS_ISSUED_MATERIAL" });
    }

    const leaf = new crypto.X509Certificate(certificateBlocks[0]);
    const privateKey = crypto.createPrivateKey(privateKeyBlocks[0]);
    const certificatePublicKey = leaf.publicKey.export({ type: "spki", format: "der" });
    const privatePublicKey = crypto.createPublicKey(privateKey).export({ type: "spki", format: "der" });
    if (certificatePublicKey.length !== privatePublicKey.length || !crypto.timingSafeEqual(certificatePublicKey, privatePublicKey)) {
      throw Object.assign(new Error("PKI broker certificate and private key do not match"), { code: "ERR_TLS_CERT_KEY_MISMATCH" });
    }

    if (issued.sha256_fingerprint && normalizeFingerprint(leaf.fingerprint256) !== normalizeFingerprint(issued.sha256_fingerprint)) {
      throw Object.assign(new Error("PKI broker fingerprint does not match the issued certificate"), { code: "ERR_TLS_ISSUED_FINGERPRINT" });
    }

    const brokerCa = new crypto.X509Certificate(brokerCaBlocks[0]);
    const trustedCa = new crypto.X509Certificate(trustedCaBlocks[0]);
    if (normalizeFingerprint(brokerCa.fingerprint256) !== normalizeFingerprint(trustedCa.fingerprint256)) {
      throw Object.assign(new Error("PKI broker CA does not match the configured trusted CA"), { code: "ERR_TLS_CA_MISMATCH" });
    }
    if (!leaf.verify(trustedCa.publicKey)) {
      throw Object.assign(new Error("Issued certificate is not signed by the configured trusted CA"), { code: "ERR_TLS_CA_VERIFY" });
    }
    validateX509Sans(leaf, desired);

    return {
      certificatePem: `${certificateBlocks.join("\n")}\n`,
      privateKeyPem: `${privateKeyBlocks[0]}\n`,
      fingerprintSha256: leaf.fingerprint256
    };
  } catch (error) {
    if (error && /^ERR_TLS_/.test(String(error.code || ""))) throw error;
    throw Object.assign(new Error(`Issued certificate material is invalid: ${error.message}`), { code: "ERR_TLS_ISSUED_MATERIAL", cause: error });
  }
}

function extractPemBlocks(value, label) {
  const expression = new RegExp(`-----BEGIN ${label}-----[\\s\\S]*?-----END ${label}-----`, "g");
  return String(value || "").match(expression) || [];
}

function extractPrivateKeyBlocks(value) {
  return String(value || "").match(/-----BEGIN (?:EC |RSA )?PRIVATE KEY-----[\s\S]*?-----END (?:EC |RSA )?PRIVATE KEY-----/g) || [];
}

function validateX509Sans(certificate, desired) {
  const dnsSans = Array.isArray(desired && desired.dnsSans) ? desired.dnsSans : desired && desired.dnsName ? [desired.dnsName] : [];
  const ipSans = Array.isArray(desired && desired.ipSans) ? desired.ipSans : [];
  const dnsSanMatched = dnsSans.every((name) => Boolean(certificate.checkHost(name, { subject: "never" })));
  if (!dnsSanMatched) throw Object.assign(new Error("Issued certificate is missing a required DNS SAN"), { code: "ERR_TLS_DNS_SAN" });
  const ipSanMatched = ipSans.every((address) => Boolean(certificate.checkIP(address, { subject: "never" })));
  if (!ipSanMatched) throw Object.assign(new Error("Issued certificate is missing a required IP SAN"), { code: "ERR_TLS_IP_SAN" });
  return { dnsSanMatched, ipSanMatched };
}

function validatePeerCertificateSans(certificate, desired) {
  try {
    const parsed = certificate instanceof crypto.X509Certificate
      ? certificate
      : certificate && certificate.raw
        ? new crypto.X509Certificate(certificate.raw)
        : null;
    if (!parsed) throw new Error("Peer certificate did not include raw DER data");
    return validateX509Sans(parsed, desired);
  } catch (error) {
    if (error && /^ERR_TLS_/.test(String(error.code || ""))) throw error;
    throw Object.assign(new Error(`Unable to validate HTTPS certificate SANs: ${error.message}`), { code: "ERR_TLS_SAN_VERIFY", cause: error });
  }
}

function assertPostRebootVerification(verification, desired) {
  const required = [
    [verification && verification.caTrusted === true, "ERR_TLS_CA_VERIFY", "HTTPS certificate is not trusted by the configured CA"],
    [verification && verification.dnsSanMatched === true, "ERR_TLS_DNS_SAN", "HTTPS certificate DNS SAN validation failed"],
    [!desired.ipSans.length || verification && verification.ipSanMatched === true, "ERR_TLS_IP_SAN", "HTTPS certificate IP SAN validation failed"],
    [verification && verification.fingerprintMatched === true, "ERR_TLS_FINGERPRINT", "HTTPS certificate fingerprint validation failed"],
    [verification && verification.identityMatched === true, "ERR_TLS_IDENTITY", "HTTPS device identity validation failed"]
  ];
  const failed = required.find(([ok]) => !ok);
  if (failed) throw Object.assign(new Error(failed[2]), { code: failed[1] });
  return verification;
}

function normalizeOptions(value) {
  return {
    enabled: value.enabled === true,
    socketPath: String(value.socketPath || "/run/shelly-pki/broker.sock"),
    caPath: String(value.caPath || "/etc/shelly-pki/ca.crt"),
    dnsSuffix: normalizeDnsSuffix(value.dnsSuffix || "home.arpa"),
    includeIpSan: value.includeIpSan !== false,
    validDays: bounded(value.validDays, 7, 825, 365),
    renewBeforeDays: bounded(value.renewBeforeDays, 1, 365, 30),
    chunkSize: bounded(value.chunkSize, 512, 4096, 3000),
    rebootTimeoutMs: bounded(value.rebootTimeoutMs, 10000, 600000, 120000),
    handshakeTimeoutMs: bounded(value.handshakeTimeoutMs, 1000, 60000, 5000),
    requireFreshBackup: value.requireFreshBackup !== false
  };
}

function normalizeDnsSuffix(value) {
  const result = String(value || "").trim().toLowerCase().replace(/^\.+|\.+$/g, "");
  if (!result || result.length > 253 || !result.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    throw Object.assign(new Error(`Invalid TLS DNS suffix: ${value}`), { code: "ERR_TLS_DNS_SUFFIX" });
  }
  return result;
}

function normalizeDnsName(value) {
  const result = String(value || "").trim().toLowerCase().replace(/\.$/, "");
  normalizeDnsSuffix(result);
  return result;
}

function normalizeDnsLabel(value) {
  const original = String(value || "shelly").trim();
  const compact = asciiDnsSlug(original) || "shelly";
  if (compact.length <= 63) return compact;
  const hash = crypto.createHash("sha256").update(original).digest("hex").slice(0, 12);
  return `${compact.slice(0, 50).replace(/-+$/, "")}-${hash}`;
}

function deriveInventoryDnsIdentity(device, suffix, inventoryDevices = []) {
  const label = inventoryNameDnsLabel(device && device.name);
  let fallbackReason = null;
  let collisionDeviceIds = [];
  if (!label) {
    fallbackReason = device && String(device.name || "").trim() ? "inventory-name-invalid" : "inventory-name-empty";
  } else {
    collisionDeviceIds = (Array.isArray(inventoryDevices) ? inventoryDevices : [])
      .filter((candidate) => candidate && String(candidate.id || "") !== String(device && device.id || ""))
      .filter((candidate) => inventoryNameDnsLabel(candidate.name) === label)
      .map((candidate) => String(candidate.id))
      .sort();
    if (collisionDeviceIds.length) fallbackReason = "inventory-name-collision";
  }
  const selectedLabel = fallbackReason ? stableDeviceFallbackLabel(device) : label;
  return {
    dnsName: `${selectedLabel}.${suffix}`,
    source: fallbackReason ? "device-id-fallback" : "inventory-name",
    fallback: Boolean(fallbackReason),
    fallbackReason,
    collisionDeviceIds
  };
}

function inventoryNameDnsLabel(value) {
  const original = String(value === null || value === undefined ? "" : value).trim();
  if (!original) return null;
  const compact = asciiDnsSlug(original);
  if (!compact) return null;
  return normalizeDnsLabel(original);
}

function stableDeviceFallbackLabel(device) {
  const id = String(device && device.id || "").trim();
  if (!id) throw Object.assign(new Error("Cannot derive a stable TLS DNS fallback without a device id"), { code: "ERR_TLS_DNS_DEVICE_ID" });
  return normalizeDnsLabel(`shelly-${id}`);
}

function asciiDnsSlug(value) {
  return String(value || "")
    .replace(/ß/g, "ss").replace(/ẞ/g, "SS")
    .replace(/[ÆǼǢ]/g, "AE").replace(/[æǽǣ]/g, "ae")
    .replace(/[Œ]/g, "OE").replace(/[œ]/g, "oe")
    .replace(/[Ø]/g, "O").replace(/[ø]/g, "o")
    .replace(/[Ł]/g, "L").replace(/[ł]/g, "l")
    .replace(/[ÐĐ]/g, "D").replace(/[ðđ]/g, "d")
    .replace(/[Þ]/g, "TH").replace(/[þ]/g, "th")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function resolveDnsAddresses(hostname) {
  return dns.lookup(hostname, { all: true, verbatim: true });
}

function normalizeResolvedAddresses(records) {
  const list = Array.isArray(records) ? records : records ? [records] : [];
  return Array.from(new Set(list.map((record) => normalizeIpAddress(record && record.address !== undefined ? record.address : record)).filter(Boolean))).sort();
}

function normalizeIpAddress(value) {
  let result = String(value || "").trim().toLowerCase();
  if (result.startsWith("::ffff:") && net.isIP(result.slice(7)) === 4) result = result.slice(7);
  return net.isIP(result) ? result : null;
}

function dnsGateFailure(reason, hostname, inventoryIp, resolvedAddresses, error) {
  return {
    required: true,
    hostname,
    inventoryIp,
    resolvedAddresses,
    matched: false,
    status: reason === "dns-inventory-ip-mismatch" ? "mismatch" : "unresolved",
    reason,
    checkedAt: iso(),
    error: error ? { code: error.code || "ERR_TLS_DNS_LOOKUP", message: error.message } : null
  };
}

function dnsGateError(device, gate) {
  return Object.assign(new Error(`DNS safety gate blocked HTTPS certificate deployment for ${device.id}: ${gate.reason}`), {
    code: "ERR_TLS_DNS_GATE",
    retryable: gate.reason === "dns-unresolved",
    details: gate
  });
}

function normalizeBrokerName(value) {
  const result = String(value || "").toLowerCase().replace(/[^a-z0-9_.-]/g, "-").replace(/-+/g, "-").replace(/^[^a-z0-9]+/, "");
  return (result || `shelly-${Date.now()}`).slice(0, 80).replace(/[^a-z0-9]$/, "0");
}

function normalizeFingerprint(value) {
  return String(value || "").replace(/:/g, "").toLowerCase();
}

function normalizeCertificateDate(value) {
  const timestamp = Date.parse(String(value || ""));
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function currentFirmware(device) {
  const value = device && device.firmware;
  if (value && typeof value === "object") return String(value.current || value.version || "").trim() || null;
  return value === null || value === undefined ? null : String(value).trim() || null;
}

function firmwareBelowMinimum(value) {
  const current = semanticVersion(value);
  const minimum = semanticVersion(MINIMUM_CERTIFICATE_FIRMWARE);
  if (!current || !minimum) return false;
  for (let index = 0; index < 3; index += 1) {
    if (current[index] !== minimum[index]) return current[index] < minimum[index];
  }
  return false;
}

function semanticVersion(value) {
  const match = String(value || "").match(/(?:^|[^0-9])(\d+)\.(\d+)\.(\d+)/);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

function certificateStatusFromError(error) {
  const code = String(error && error.code || "");
  if (code === "CERT_HAS_EXPIRED") return "expired";
  if (code === "ERR_TLS_CERT_ALTNAME_INVALID") return "name-mismatch";
  if (/CERT|VERIFY|SIGNATURE|ISSUER|SELF_SIGNED|UNABLE_TO_VERIFY/.test(code)) return "untrusted";
  if (["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EHOSTUNREACH"].includes(code)) return "missing";
  return "unknown";
}

function assertIdentity(expected, actual) {
  if (!actual || String(actual.id).toLowerCase() !== String(expected.id).toLowerCase()) {
    throw Object.assign(new Error(`Device identity mismatch for ${expected.id}`), { code: "ERR_DEVICE_IDENTITY" });
  }
}

function sanitizeBackupResult(value) {
  const backup = value && value.backup || null;
  return backup ? { id: backup.id, capturedAt: backup.capturedAt, sha256: backup.sha256, encrypted: backup.encrypted === true } : null;
}

function deviceReference(device) {
  return {
    id: device.id,
    name: device.name || null,
    ip: device.ip,
    model: device.model || device.modelCode || null,
    application: device.application || null,
    generation: device.generation,
    firmware: device.firmware && device.firmware.current || null
  };
}

function isRebootLike(error) {
  return Boolean(error && (["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "ERR_DEVICE_NOT_REACHABLE", "RPC_-109", "RPC_-32900"].includes(error.code) || error.retryable));
}

function bounded(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

module.exports = {
  MINIMUM_CERTIFICATE_FIRMWARE,
  REQUIRED_METHODS,
  TlsCertificateService,
  certificateStatusFromError,
  deriveInventoryDnsIdentity,
  inventoryNameDnsLabel,
  normalizeBrokerName,
  normalizeDnsLabel,
  normalizeIpAddress,
  normalizeResolvedAddresses,
  normalizeDnsSuffix,
  normalizeOptions,
  assertPostRebootVerification,
  validateIssuedMaterial,
  validatePeerCertificateSans,
  tlsHandshake
};
