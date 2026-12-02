"use strict";

/**
 * Runs bounded-concurrency health probes and preserves cancellation/settled-result semantics for the monitor node.
 */

const { mapLimit } = require("./util");

class MonitorService {
  constructor(probeService, inventoryRepository) {
    this.probes = probeService;
    this.inventory = inventoryRepository;
  }

  async poll(devices, options = {}) {
    return mapLimit(devices, Math.max(1, Number(options.concurrency) || 8), (device) => this.probes.probe(device, options), {
      signal: options.signal,
      onSettled: options.onSettled
    });
  }
}

module.exports = { MonitorService };
