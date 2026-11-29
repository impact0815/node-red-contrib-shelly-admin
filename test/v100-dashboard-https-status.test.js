"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

function loadFlow() {
  return JSON.parse(fs.readFileSync(path.join(__dirname, "..", "examples", "08-dashboard-safe-change-tls.json"), "utf8"));
}

test("1.0.0 device cards expose five explicit bilingual HTTPS states", () => {
  const flow = loadFlow();
  const fleet = flow.find((node) => node.id === "ccbc75521418607a");
  assert.ok(fleet, "fleet dashboard template is present");
  assert.match(fleet.format, /tlsBadge\(d\)\.kind/);
  assert.match(fleet.format, /HTTPS verifiziert/);
  assert.match(fleet.format, /HTTPS nicht verifiziert/);
  assert.match(fleet.format, /HTTPS nicht unterstützt/);
  assert.match(fleet.format, /HTTPS Fehler/);
  assert.match(fleet.format, /HTTPS ungeprüft/);
  assert.match(fleet.format, /HTTPS verified/);
  assert.match(fleet.format, /HTTPS not verified/);
  assert.match(fleet.format, /HTTPS unsupported/);
  assert.match(fleet.format, /HTTPS error/);
  assert.match(fleet.format, /HTTPS unchecked/);
  assert.match(fleet.format, /tls-verified/);
  assert.match(fleet.format, /tls-unverified/);
  assert.match(fleet.format, /tls-unsupported/);
  assert.match(fleet.format, /tls-error/);
  assert.match(fleet.format, /tls-unknown/);
});

test("1.0.0 card classification prefers verified evidence and keeps unsupported/error/unchecked distinct", () => {
  const fleet = loadFlow().find((node) => node.id === "ccbc75521418607a");
  assert.match(fleet.format, /state\?\.verified === true \|\| outcome === 'already-secure' \|\| outcome === 'updated'/);
  assert.match(fleet.format, /outcome === 'unsupported' \|\| capability\?\.supported === false/);
  assert.match(fleet.format, /'dns-gate-failed', 'deployment-failed', 'verification-failed'/);
  assert.match(fleet.format, /capability\?\.supported === true \|\| outcome === 'planned'/);
  assert.match(fleet.format, /kind: 'unknown'/);
});

test("overview tile summarizes verified, unsupported, attention and unchecked HTTPS devices", () => {
  const flow = loadFlow();
  const tile = flow.find((node) => node.id === "800a1837dabfb29e");
  assert.ok(tile, "overview tile is present");
  assert.match(tile.format, /httpsVerified/);
  assert.match(tile.format, /httpsAttention/);
  assert.match(tile.format, /httpsUnchecked/);
  assert.match(tile.format, /httpsUnsupported/);
  assert.match(tile.format, /tls\.verified/);
  assert.match(tile.format, /tls\.attention/);
  assert.match(tile.format, /tls\.unknown/);
  assert.match(tile.format, /tls\.unsupported/);
  assert.match(tile.format, /safeChange\?\.devices/);
});

test("1.0.0 documentation separates optional custom CA setup and documents card states", () => {
  const root = path.join(__dirname, "..");
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
  const readmeDe = fs.readFileSync(path.join(root, "README.de.md"), "utf8");
  const ca = fs.readFileSync(path.join(root, "docs", "OPTIONAL-CUSTOM-CA.md"), "utf8");
  const caDe = fs.readFileSync(path.join(root, "docs", "OPTIONAL-CUSTOM-CA.de.md"), "utf8");
  for (const value of ["HTTPS verified", "HTTPS not verified", "HTTPS unsupported", "HTTPS error", "HTTPS unchecked"]) assert.match(readme, new RegExp(value));
  for (const value of ["HTTPS verifiziert", "HTTPS nicht verifiziert", "HTTPS nicht unterstützt", "HTTPS Fehler", "HTTPS ungeprüft"]) assert.match(readmeDe, new RegExp(value));
  assert.match(ca, /Optional advanced setup/);
  assert.match(caDe, /Optionale erweiterte Einrichtung/);
  assert.match(readme, /docs\/OPTIONAL-CUSTOM-CA\.md/);
  assert.match(readmeDe, /docs\/OPTIONAL-CUSTOM-CA\.de\.md/);
});
