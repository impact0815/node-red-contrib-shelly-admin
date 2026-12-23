"use strict";

/**
 * Fleet-wide firmware notification policy (1.1.0).
 *
 * Firmware checks keep producing one observation per device. This module
 * condenses the policy-eligible stable offers into ONE fleet summary and
 * decides how often that summary is flagged for notification
 * (`notify: true`). It never suppresses the per-device data itself, never
 * starts an update and never treats a beta-only offer as a stable update.
 *
 * Frequencies:
 * - `always`: every monitor evaluation that still has offers notifies.
 * - `daily` (default): a new offer notifies immediately; otherwise at most
 *   once per 24 hours while offers remain.
 * - `once`: only a new offer (device + stable version not notified before)
 *   notifies.
 *
 * Episodes: a new offer starts a new episode. Acknowledgements ("Seen",
 * "Accept") are bound to the episode, so a genuinely new firmware release
 * is shown again while devices that finish updating never re-open it.
 *
 * The returned state is plain JSON and is persisted by the runtime.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const FREQUENCIES = Object.freeze(["always", "daily", "once"]);
const DEFAULT_FREQUENCY = "daily";
const SUMMARY_ID = "fleet:firmware-summary";
const SUMMARY_KIND = "firmware-summary";
const MAX_OFFERS = 500;

/** Returns a supported frequency; unknown values fall back to `daily`. */
function normalizeFrequency(value) {
  const text = String(value || "").trim().toLowerCase();
  const aliases = { "every-time": "always", everytime: "always", each: "always", "once-a-day": "daily", day: "daily", "once-per-offer": "once" };
  const normalized = aliases[text] || text;
  return FREQUENCIES.includes(normalized) ? normalized : DEFAULT_FREQUENCY;
}

/** Normalizes persisted state; invalid input starts clean. */
function normalizeState(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const notified = Array.isArray(source.notifiedOffers)
    ? [...new Set(source.notifiedOffers.filter((item) => typeof item === "string" && item.length <= 300))].slice(-MAX_OFFERS)
    : [];
  const validIso = (text) => typeof text === "string" && Number.isFinite(Date.parse(text)) ? text : null;
  return {
    schema: "shelly-admin.firmware-notification-state/1",
    notifiedOffers: notified,
    lastNotifiedAt: validIso(source.lastNotifiedAt),
    episodeStartedAt: validIso(source.episodeStartedAt),
    active: source.active === true,
    deviceOffers: normalizeDeviceOffers(source.deviceOffers)
  };
}

function normalizeDeviceOffers(value) {
  const out = {};
  const text = (item, max) => typeof item === "string" && item ? item.slice(0, max) : null;
  for (const [id, entry] of Object.entries(value && typeof value === "object" && !Array.isArray(value) ? value : {}).slice(0, MAX_OFFERS)) {
    if (!entry || typeof entry !== "object") continue;
    const stable = text(entry.stable, 60);
    const beta = text(entry.beta, 60);
    if (!stable && !beta) continue;
    out[String(id).slice(0, 120)] = { deviceId: String(id).slice(0, 120), name: text(entry.name, 120) || String(id), current: text(entry.current, 60), stable, beta };
  }
  return out;
}

/** Converts one firmware observation into a compact offer entry (or null). */
function offerFromObservation(item) {
  if (!item || item.kind !== "firmware-update" || !item.device || !item.device.id) return null;
  const details = item.observation || {};
  const stable = details.eligible === true && details.selectedChannel === "stable" && details.stable ? String(details.stable) : null;
  const beta = details.beta ? String(details.beta) : null;
  if (!stable && !beta) return null;
  const id = String(item.device.id);
  return {
    deviceId: id,
    name: String(item.displayName || item.device.displayName || item.device.name || id).slice(0, 120),
    current: details.current ? String(details.current) : null,
    stable,
    beta
  };
}

/**
 * Merges this run's firmware observations into the persisted per-device
 * offer map. Devices refreshed in this run replace their entry; devices that
 * were not refreshed (incremental run, temporarily unreachable) keep their
 * last known offer; devices no longer in the inventory are dropped.
 */
function mergeDeviceOffers(previous, observations, refreshedIds, knownIds) {
  const merged = {};
  const known = knownIds instanceof Set ? knownIds : null;
  const refreshed = refreshedIds instanceof Set ? refreshedIds : new Set();
  for (const [id, entry] of Object.entries(previous && typeof previous === "object" ? previous : {})) {
    if (refreshed.has(id) || (known && !known.has(id)) || !entry || typeof entry !== "object") continue;
    merged[id] = entry;
  }
  for (const item of Array.isArray(observations) ? observations : []) {
    const offer = offerFromObservation(item);
    if (offer && (!known || known.has(offer.deviceId))) merged[offer.deviceId] = offer;
  }
  const ids = Object.keys(merged).sort().slice(0, MAX_OFFERS);
  return Object.fromEntries(ids.map((id) => [id, merged[id]]));
}

/** Stable offers plus the number of devices that additionally offer a beta. */
function collectOffers(deviceOffers) {
  const entries = Object.values(deviceOffers && typeof deviceOffers === "object" ? deviceOffers : {});
  const offers = entries.filter((entry) => entry && entry.stable)
    .map((entry) => ({ deviceId: entry.deviceId, name: entry.name, current: entry.current || null, stable: entry.stable, beta: entry.beta || null }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.deviceId.localeCompare(b.deviceId));
  return { offers, betaOffers: entries.filter((entry) => entry && entry.beta).length };
}

function offerKey(offer) {
  return `${offer.deviceId}@${offer.stable}`;
}

/**
 * Evaluates the fleet summary for one monitor run.
 *
 * @param {object} deviceOffers Merged per-device offers (see mergeDeviceOffers).
 * @param {object} previousState Persisted state (see normalizeState).
 * @param {string} frequency always | daily | once.
 * @param {number} now Epoch milliseconds.
 * @returns {{notify:boolean, newOffers:string[], summary:object|null, state:object, episodeStartedAt:string|null, nextNotificationAt:string|null}}
 */
function evaluate(deviceOffers, previousState = {}, frequency = DEFAULT_FREQUENCY, now = Date.now()) {
  const mode = normalizeFrequency(frequency);
  const state = normalizeState(previousState);
  const { offers, betaOffers } = collectOffers(deviceOffers);
  const nowIso = new Date(now).toISOString();
  if (!offers.length) {
    return {
      notify: false,
      newOffers: [],
      frequency: mode,
      summary: null,
      wasActive: state.active,
      episodeStartedAt: null,
      nextNotificationAt: null,
      state: { ...normalizeState(), lastNotifiedAt: state.lastNotifiedAt, notifiedOffers: state.notifiedOffers, deviceOffers: normalizeDeviceOffers(deviceOffers) }
    };
  }
  const notifiedBefore = new Set(state.notifiedOffers);
  const currentKeys = offers.map(offerKey);
  const newOffers = currentKeys.filter((key) => !notifiedBefore.has(key));
  const lastAt = state.lastNotifiedAt ? Date.parse(state.lastNotifiedAt) : 0;
  const dueDaily = !lastAt || now - lastAt >= DAY_MS;
  const notify = mode === "always" || newOffers.length > 0 || (mode === "daily" && dueDaily);
  // A new offer starts a new episode; a shrinking set (devices updated) keeps it.
  const episodeStartedAt = newOffers.length > 0 || !state.episodeStartedAt || !state.active ? nowIso : state.episodeStartedAt;
  const lastNotifiedAt = notify ? nowIso : state.lastNotifiedAt;
  const nextNotificationAt = mode === "always" ? null : mode === "daily" ? new Date(Date.parse(lastNotifiedAt) + DAY_MS).toISOString() : null;
  const versions = [...new Set(offers.map((offer) => offer.stable))].sort(compareVersions).reverse();
  return {
    notify,
    newOffers,
    frequency: mode,
    wasActive: state.active,
    episodeStartedAt,
    nextNotificationAt,
    summary: {
      devices: offers.length,
      versions,
      latestStable: versions[0] || null,
      currentVersions: [...new Set(offers.map((offer) => offer.current).filter(Boolean))].sort(compareVersions),
      betaOffers,
      offers
    },
    state: {
      schema: "shelly-admin.firmware-notification-state/1",
      // Keys stay remembered while the device exists, so a device that is
      // briefly unreachable does not re-open the summary when it returns.
      notifiedOffers: [...new Set([...state.notifiedOffers, ...(notify ? currentKeys : [])])].slice(-MAX_OFFERS),
      lastNotifiedAt,
      episodeStartedAt,
      active: true,
      deviceOffers: normalizeDeviceOffers(deviceOffers)
    }
  };
}

/** Builds the bilingual fleet summary observation (or a cleared one). */
function summaryObservation(result, now = Date.now()) {
  const nowIso = new Date(now).toISOString();
  if (!result || !result.summary) {
    if (!result || !result.wasActive) return null;
    return {
      schema: "shelly-admin.observation/2",
      id: SUMMARY_ID,
      kind: SUMMARY_KIND,
      category: "firmware",
      notify: false,
      fleet: true,
      device: null,
      deviceId: "global",
      severity: "info",
      lifecycle: "cleared",
      observedAt: nowIso,
      clearedAt: nowIso,
      title: "Firmware updates",
      titleDe: "Firmware-Updates",
      summaryText: "All policy-eligible stable firmware updates are installed.",
      summaryTextDe: "Alle berechtigten Stable-Firmwareupdates sind installiert.",
      notificationFrequency: result ? result.frequency : DEFAULT_FREQUENCY
    };
  }
  const s = result.summary;
  const versionText = s.versions.join(", ");
  const versionCount = s.versions.length;
  const betaEn = s.betaOffers ? ` ${s.betaOffers} device(s) additionally offer a beta (not installed automatically).` : "";
  const betaDe = s.betaOffers ? ` ${s.betaOffers} Gerät(e) bieten zusätzlich eine Beta an (wird nicht automatisch installiert).` : "";
  return {
    schema: "shelly-admin.observation/2",
    id: SUMMARY_ID,
    kind: SUMMARY_KIND,
    category: "firmware",
    notify: result.notify === true,
    fleet: true,
    device: null,
    deviceId: "global",
    severity: "warning",
    lifecycle: "present",
    observedAt: nowIso,
    openedAt: result.episodeStartedAt,
    presentAt: nowIso,
    updatedAt: nowIso,
    clearedAt: null,
    title: "Firmware updates",
    titleDe: "Firmware-Updates",
    summaryText: `Stable firmware updates are available for ${s.devices} device(s) (${versionCount === 1 ? "version" : "versions"} ${versionText}).${betaEn}`,
    summaryTextDe: `Für ${s.devices} Gerät(e) sind Stable-Firmwareupdates verfügbar (${versionCount === 1 ? "Version" : "Versionen"} ${versionText}).${betaDe}`,
    notificationFrequency: result.frequency,
    nextNotificationAt: result.nextNotificationAt,
    newOffers: result.newOffers.length,
    firmwareSummary: s,
    reasons: [
      "Per-device firmware observations are condensed into this fleet summary.",
      "Updates are never started automatically; use the Firmware view or the maintenance node."
    ]
  };
}

/** Numeric x.y.z comparison with a string fallback. */
function compareVersions(a, b) {
  const parse = (value) => {
    const match = String(value || "").match(/(\d+)\.(\d+)\.(\d+)/);
    return match ? match.slice(1, 4).map(Number) : null;
  };
  const x = parse(a);
  const y = parse(b);
  if (x && y) {
    for (let index = 0; index < 3; index += 1) if (x[index] !== y[index]) return x[index] - y[index];
  }
  return String(a).localeCompare(String(b));
}

module.exports = {
  DAY_MS,
  DEFAULT_FREQUENCY,
  FREQUENCIES,
  SUMMARY_ID,
  SUMMARY_KIND,
  collectOffers,
  compareVersions,
  mergeDeviceOffers,
  offerFromObservation,
  evaluate,
  normalizeFrequency,
  normalizeState,
  summaryObservation
};
