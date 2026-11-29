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

test("1.0.1 source excludes the environment-specific values disclosed in 1.0.0", () => {
  const forbidden = [
    ["schulte", "local"].join("."),
    ["Shelly", "1OG", "Flur"].join("-"),
    ["34b7", "dac7", "defc"].join(""),
    ["10521", "c06", "e4ab"].join(""),
    ["192", "168", "4"].join(".") + "."
  ];
  const findings = [];
  for (const file of textFiles(root)) {
    const content = fs.readFileSync(file, "utf8");
    for (const value of forbidden) {
      if (content.toLowerCase().includes(value.toLowerCase())) {
        findings.push(`${path.relative(root, file)}: ${value}`);
      }
    }
  }
  assert.deepEqual(findings, []);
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
