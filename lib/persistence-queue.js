"use strict";

/**
 * Coalesces and serializes context writes so concurrent observations cannot corrupt durable state.
 */

class PersistenceQueue {
  constructor(writer, options = {}) {
    if (typeof writer !== "function") throw new TypeError("PersistenceQueue requires a writer function");
    this.writer = writer;
    this.coalesce = options.coalesce !== false;
    this.pending = null;
    this.waiters = [];
    this.running = false;
    this.closed = false;
    this.revision = 0;
    this.persistedRevision = 0;
    this.lastError = null;
  }

  enqueue(snapshot) {
    if (this.closed) return Promise.reject(Object.assign(new Error("Persistence queue is closed"), { code: "ERR_PERSISTENCE_CLOSED" }));
    const revision = ++this.revision;
    if (this.coalesce || !this.pending) this.pending = { revision, snapshot };
    return new Promise((resolve, reject) => {
      this.waiters.push({ revision, resolve, reject });
      this.drain().catch(() => {});
    });
  }

  async drain() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.pending) {
        const current = this.pending;
        this.pending = null;
        try {
          const result = await this.writer(current.snapshot, current.revision);
          this.persistedRevision = current.revision;
          this.lastError = null;
          this.settleThrough(current.revision, null, result);
        } catch (error) {
          this.lastError = error;
          this.settleThrough(current.revision, error);
        }
      }
    } finally {
      this.running = false;
      if (this.pending) this.drain().catch(() => {});
    }
  }

  settleThrough(revision, error, result) {
    const remaining = [];
    for (const waiter of this.waiters) {
      if (waiter.revision <= revision) {
        if (error) waiter.reject(error);
        else waiter.resolve(result);
      } else remaining.push(waiter);
    }
    this.waiters = remaining;
  }

  async flush() {
    await this.drain();
    while (this.running || this.pending) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    if (this.lastError) throw this.lastError;
    return this.persistedRevision;
  }

  async close() {
    await this.flush();
    this.closed = true;
  }

  status() {
    return {
      schema: "shelly-admin.persistence-queue/1",
      revision: this.revision,
      persistedRevision: this.persistedRevision,
      pending: Boolean(this.pending),
      running: this.running,
      closed: this.closed,
      lastError: this.lastError ? { code: this.lastError.code || "ERR_PERSISTENCE", message: this.lastError.message } : null
    };
  }
}

module.exports = { PersistenceQueue };
