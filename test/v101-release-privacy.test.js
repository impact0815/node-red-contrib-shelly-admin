"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const ignoredDirectories = new Set([".git", "coverage", "dist", "node_modules"]);
const ignoredFiles = new Set([path.basename(__filename)]);

function textFiles(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (ignoredDirectories.has(entry.name)) continue;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...textFiles(fullPath));
    else if (!ignoredFiles.has(entry.name) && !/\.(?:png|jpe?g|gif|zip|tgz)$/i.test(entry.name)) files.push(fullPath);
  }
  return files;
}

test("environment-specific privacy values are externalized from tracked source", () => {
  assert.equal(fs.existsSync(path.join(root, ".release-audit.local.json")), false);
  const gitignore = fs.readFileSync(path.join(root, ".gitignore"), "utf8");
  const audit = fs.readFileSync(path.join(root, "tools", "release-audit.js"), "utf8");
  assert.match(gitignore, /^\.release-audit\.local\.json$/m);
  assert.match(gitignore, /^dist\/$/m);
  assert.match(audit, /SHELLY_RELEASE_AUDIT_FORBIDDEN_VALUES/);
  assert.match(audit, /known-environment-value/);
  assert.doesNotMatch(audit, /const forbiddenEnvironmentValues = \[/);
});

test("1.0.1 READMEs carry aligned administrative safety disclaimers", () => {
  const english = fs.readFileSync(path.join(root, "README.md"), "utf8");
  const german = fs.readFileSync(path.join(root, "README.de.md"), "utf8");
  for (const phrase of ["configuration changes", "firmware maintenance", "backup", "restore", "reboots", "TLS certificate deployment", "fleet operations", "Canary", "dry-run", "recovery path", "private CA keys", "device credentials", "optional", "at your own risk"]) {
    assert.match(english, new RegExp(phrase, "i"), `README.md is missing ${phrase}`);
  }
  for (const phrase of ["Konfigurationsänderungen", "Firmware-Wartung", "Backup", "Restore", "Neustarts", "TLS-Zertifikaten", "Flottenoperationen", "Canary", "Dry-Run", "Recovery-Pfad", "private CA-Schlüssel", "Geräte-Zugangsdaten", "optional", "eigene Gefahr"]) {
    assert.match(german, new RegExp(phrase, "i"), `README.de.md is missing ${phrase}`);
  }
});

test("1.0.7 READMEs lead with aligned Shelly-user features before release internals", () => {
  const english = fs.readFileSync(path.join(root, "README.md"), "utf8");
  const german = fs.readFileSync(path.join(root, "README.de.md"), "utf8");
  assert.ok(english.indexOf("## A practical control center for Shelly users") < english.indexOf("## What is new in 1.0.7"));
  assert.ok(german.indexOf("## Praktische Schaltzentrale für Shelly-Nutzer") < german.indexOf("## Neu in 1.0.7"));
  for (const phrase of ["persistent inventory", "fleet health", "fleet Dashboard", "firmware maintenance", "encrypted native backups", "configuration drift", "scheduled reboots", "authenticated and mixed fleets", "bring your own CA", "Stay local", "Safety first"]) {
    assert.match(english, new RegExp(phrase, "i"), `README.md feature spotlight is missing ${phrase}`);
  }
  for (const phrase of ["dauerhaftes Inventar", "Flottenzustand", "Flotten-Dashboard", "Firmware sicherer warten", "verschlüsselte native Backups", "Konfigurationsdrift", "geplante Neustarts", "Authentifizierte und gemischte Flotten", "eigene CA", "Lokal bleiben", "Sicherheit zuerst"]) {
    assert.match(german, new RegExp(phrase, "i"), `README.de.md feature spotlight is missing ${phrase}`);
  }
});


test("1.0.8 distribution builder includes security message flow and checksum verification", () => {
  const build = fs.readFileSync(path.join(root, "tools/build-release.js"), "utf8");
  const audit = fs.readFileSync(path.join(root, "tools/release-audit.js"), "utf8");
  assert.match(build, /11-security-message-api-\$\{pkg\.version\}\.json/);
  assert.match(audit, /11-security-message-api-\$\{version\}\.json/);
  assert.match(audit, /verifyDistributionChecksums\(dist, required\)/);
  assert.match(audit, /checksum-mismatch/);
});
