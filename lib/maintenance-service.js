"use strict";

/**
 * Narrow facade for backup and configuration maintenance services; mutation authorization remains in the runtime safety gate.
 */

class MaintenanceService {
  constructor(options = {}) {
    this.client = options.client;
    this.backups = options.backupService;
    this.configuration = options.configurationService;
  }

  backup(device, options) {
    if (!this.backups) throw Object.assign(new Error("Backup service is not configured"), { code: "ERR_BACKUP_SERVICE" });
    return this.backups.create(device, options);
  }

  restorePlan(device, reference, options) {
    if (!this.backups) throw Object.assign(new Error("Backup service is not configured"), { code: "ERR_BACKUP_SERVICE" });
    return this.backups.restorePlan(device, reference, options);
  }

  snapshot(device, options) {
    if (!this.configuration) throw Object.assign(new Error("Configuration service is not configured"), { code: "ERR_CONFIGURATION_SERVICE" });
    return this.configuration.capture(device, options);
  }
}

module.exports = { MaintenanceService };
