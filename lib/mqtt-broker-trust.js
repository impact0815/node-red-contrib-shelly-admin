"use strict";

/** User-approved broker targets only. No bundled private addresses or automatic trust. */
function canonicalTarget(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || /[\s/@?#\\]/.test(text)) return null;
  const match = /^(\[[a-f0-9:]+\]|[a-z0-9][a-z0-9.-]*):(\d{1,5})$/i.exec(text);
  if (!match) return null;
  const port = Number(match[2]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return `${match[1].toLowerCase()}:${port}`;
}
function parseTrustedBrokers(value) {
  let data;
  try { data = typeof value === "string" ? JSON.parse(value) : value; }
  catch { return []; }
  if (!Array.isArray(data)) return [];
  return [...new Set(data.filter((v) => typeof v === "string").map(canonicalTarget).filter(Boolean))].slice(0, 100);
}
function isTrustedBroker(value, list) {
  const target = canonicalTarget(value);
  return !!target && parseTrustedBrokers(list).includes(target);
}
module.exports = { canonicalTarget, parseTrustedBrokers, isTrustedBroker };
