"use strict";

/**
 * Provides the persistence boundary for inventory state while retaining stable device IDs across upgrades.
 */

const { Inventory } = require("./inventory");

class InventoryRepository {
  constructor(inventory = new Inventory()) {
    this.inventory = inventory;
  }

  import(value) { return this.inventory.import(value); }
  export() { return this.inventory.export(); }
  list() { return this.inventory.list(); }
  get(id) { return this.inventory.get(id); }
  find(selector) { return this.inventory.find(selector); }
  upsert(device, options) { return this.inventory.upsert(device, options); }
  markReachable(selector, options) { return this.inventory.markReachable(selector, options); }
  markUnreachable(selector, error, options) { return this.inventory.markUnreachable(selector, error, options); }
  markScanStatus(selector, status, options) { return this.inventory.markScanStatus(selector, status, options); }
  remove(selector) { return this.inventory.remove(selector); }
  finishScan(mode, timestamp) { return this.inventory.finishScan(mode, timestamp); }
  applyPolicies(policies) { return this.inventory.applyPolicies(policies); }
  applyDeviceSettings(resolver) { return this.inventory.applyDeviceSettings(resolver); }
  get meta() { return this.inventory.meta; }
}

module.exports = { InventoryRepository };
