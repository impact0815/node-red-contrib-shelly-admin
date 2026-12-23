"use strict";

/** Editor-only, authenticated offline transfer. Never expose these via httpNode. */
const MAX_BODY = 23 * 1024 * 1024;
const { MAX_BYTES } = require("./backup-transfer");
function registerBackupRoutes(RED) {
  if (!RED || !RED.httpAdmin || typeof RED.httpAdmin.post !== "function" || !RED.auth || typeof RED.auth.needsPermission !== "function") return false;
  const read = RED.auth.needsPermission("shelly-admin.read");
  const write = () => RED.auth.needsPermission("shelly-admin.write");
  const guard = (req, res, next) => {
    const headers = req.headers || {};
    const origin = headers.origin || headers.referer;
    if (headers["x-requested-with"] !== "XMLHttpRequest" || (headers["sec-fetch-site"] && !["same-origin", "none"].includes(headers["sec-fetch-site"])) || (origin && !sameOrigin(origin, req.secure ? "https" : "http", headers.host))) return res.status(403).json({ error: { code: "ERR_BACKUP_ORIGIN" } });
    res.set("Cache-Control", "no-store");
    next();
  };
  const handle = (action) => async (req, res) => {
    const fail = (status, code) => res.status(status).json({ error: { code } });
    try {
      const node = RED.nodes.getNode(req.params.id);
      if (!node || !node.runtime) return fail(404, "ERR_NODE_NOT_DEPLOYED");
      await node.runtime.ready;
      const repo = node.runtime.backupRepository;
      const body = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body) || Buffer.byteLength(JSON.stringify(body)) > MAX_BODY) return fail(413, "ERR_BACKUP_SIZE");
      if (action === "list") return res.json({ backups: repo.list() });
      if (action === "delete") {
        if (body.confirm !== true || !Array.isArray(body.ids)) return fail(400, "ERR_BACKUP_CONFIRM");
        if (body.all === true && (body.confirmAll !== "DELETE ALL" || body.ids.length !== repo.list().length)) return fail(400, "ERR_BACKUP_CONFIRM");
        return res.json(await repo.deleteBackups(body.ids, { keepOnePerDevice: body.keepOnePerDevice !== false }));
      }
      if (action === "download") {
        if (typeof body.id !== "string" || body.id.length > 200) return fail(400, "ERR_BACKUP_REFERENCE");
        const exported = await repo.exportOffline(body.id);
        return res.json({ filename: exported.filename, contentBase64: exported.data.toString("base64"), requiresKey: exported.requiresKey });
      }
      if (action === "recovery") {
        if (typeof body.id !== "string" || typeof body.passphrase !== "string") return fail(400, "ERR_BACKUP_REQUEST");
        return res.json({ filename: "shelly-recovery-key.json", envelope: await repo.exportRecoveryKey(body.id, body.passphrase) });
      }
      if (typeof body.contentBase64 !== "string" || body.contentBase64.length > Math.ceil(MAX_BYTES * 1.4) * 2) return fail(413, "ERR_BACKUP_SIZE");
      const input = Buffer.from(body.contentBase64, "base64");
      if (input.toString("base64") !== body.contentBase64) return fail(400, "ERR_BACKUP_FORMAT");
      if (action === "inspect") return res.json(repo.inspectOffline(input));
      if (action === "import") {
        if (body.confirm !== true) return fail(400, "ERR_BACKUP_CONFIRM");
        return res.json(await repo.importOffline(input, { recoveryEnvelope: body.recoveryEnvelope, passphrase: body.passphrase }));
      }
      return fail(404, "ERR_BACKUP_ACTION");
    } catch (error) {
      return fail(error.code === "ERR_BACKUP_DUPLICATE" ? 409 : 400, /^ERR_[A-Z0-9_]+$/.test(error.code || "") ? error.code : "ERR_BACKUP_ACTION");
    }
  };
  for (const action of ["list", "download", "recovery", "inspect", "import", "delete"]) {
    RED.httpAdmin.post(`/shelly-admin/config/:id/backup/${action}`, action === "list" || action === "inspect" ? read : (req, res, next) => write()(req, res, next), guard, handle(action));
  }
  return true;
}
function sameOrigin(value, scheme, host) {
  try { return new URL(value).origin === `${scheme}://${host}`; } catch { return false; }
}
module.exports = { registerBackupRoutes };
