"use strict";

/**
 * Serializes named operations, exposes cancellation, and prevents overlapping device mutations from racing.
 */

const DEFAULT_COMPATIBILITY = Object.freeze({
  discovery: [],
  monitor: [],
  maintenance: [],
  "device-refresh": [],
  "device-remove": [],
  backup: [],
  configuration: [],
  tls: [],
  mqtt: []
});

class OperationCoordinator {
  constructor(compatibility = DEFAULT_COMPATIBILITY) {
    this.compatibility = compatibility;
    this.active = new Map();
  }

  canRun(operation) {
    const allowed = new Set(this.compatibility[operation] || []);
    const blockers = [...this.active.values()].filter((item) => item.operation !== operation && !allowed.has(item.operation));
    return { allowed: blockers.length === 0 && !this.active.has(operation), blockers: blockers.map(publicOperation) };
  }

  begin(operation, details = {}) {
    const decision = this.canRun(operation);
    if (!decision.allowed) {
      const error = new Error(`Operation ${operation} conflicts with an active operation.`);
      error.code = "ERR_BUSY";
      error.retryable = true;
      error.details = { operation, blockers: decision.blockers };
      throw error;
    }
    const token = Symbol(operation);
    this.active.set(operation, { token, operation, startedAt: new Date().toISOString(), ...details });
    return token;
  }

  end(operation, token) {
    const current = this.active.get(operation);
    if (!current || token && current.token !== token) return false;
    this.active.delete(operation);
    return true;
  }

  status() {
    return [...this.active.values()].map(publicOperation);
  }
}

function publicOperation(item) {
  const { token: _token, ...result } = item;
  return result;
}

module.exports = { DEFAULT_COMPATIBILITY, OperationCoordinator };
