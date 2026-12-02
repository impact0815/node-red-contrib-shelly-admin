"use strict";

/**
 * Adapts the Shelly client to discovery/monitor services and keeps probe transport details behind one interface.
 */

class DeviceProbeService {
  constructor(client) {
    if (!client || typeof client.probe !== "function") throw new TypeError("DeviceProbeService requires a Shelly client");
    this.client = client;
  }

  probe(target, options = {}) {
    const host = typeof target === "object" ? target.ip : target;
    return this.client.probe(host, { ...options, device: typeof target === "object" ? target : options.device });
  }

  wait(target, options = {}) {
    const device = typeof target === "object" ? target : { ip: target, id: target };
    return this.client.waitReachable(device, options);
  }

  async probeWithRetry(target, options = {}) {
    const attempts = Math.max(1, Math.min(10, Number(options.attempts) || 1));
    let lastError;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        return await this.probe(target, options);
      } catch (error) {
        lastError = error;
        if (error && error.code === "ERR_ABORTED" || error && error.retryable === false || attempt === attempts) throw error;
        await new Promise((resolve) => setTimeout(resolve, Math.max(25, Number(options.retryDelayMs) || 250) * attempt));
      }
    }
    throw lastError;
  }
}

module.exports = { DeviceProbeService };
