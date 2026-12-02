"use strict";

/**
 * Runs bounded-concurrency discovery probes. Cancellation and settled-result reporting are delegated to the shared mapLimit primitive.
 */

const { mapLimit } = require("./util");

class DiscoveryService {
  constructor(probeService, inventoryRepository) {
    this.probes = probeService;
    this.inventory = inventoryRepository;
  }

  async probeAddresses(addresses, options = {}) {
    return mapLimit(addresses, Math.max(1, Number(options.concurrency) || 16), (ip) => this.probes.probe(ip, options), {
      signal: options.signal,
      onSettled: options.onSettled
    });
  }
}

module.exports = { DiscoveryService };
