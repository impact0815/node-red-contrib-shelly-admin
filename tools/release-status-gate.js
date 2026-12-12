#!/usr/bin/env node
"use strict";

/** Fail-closed release consistency gate. Never changes source, artifacts or remote state. */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { execNpmSync, resolveNpmPackTarball } = require("./npm-command");
const { extractZipArchive } = require("./zip-archive");

const args = process.argv.slice(2);
const value = (key) => {
  const i = args.indexOf(key);
  return i < 0 ? (args.find((x) => x.startsWith(`${key}=`)) || "").slice(key.length + 1) || null : args[i + 1];
};
const root = path.resolve(value("--root") || path.join(__dirname, ".."));
const all = args.includes("--all");
const modes = new Set(args.filter((x) => ["--source", "--pack", "--all"].includes(x)));
if (all) { modes.add("--source"); modes.add("--pack"); }
if (!modes.size) modes.add("--source");
const errors = [];
const check = (condition, message) => { if (!condition) errors.push(message); };
const get = (dir, file) => {
  try { return fs.readFileSync(path.join(dir, file)); }
  catch { errors.push(`missing ${file} in ${dir}`); return Buffer.from(""); }
};
const json = (dir, file) => {
  try { return JSON.parse(get(dir, file).toString("utf8")); }
  catch (error) { errors.push(`${file}: invalid JSON (${error.message})`); return {}; }
};
const equal = (directory, filename) => {
  const source = get(root, filename);
  const other = get(directory, filename);
  check(source.equals(other), `stale or modified ${filename} in ${directory}`);
};
const hash = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const pkg = json(root, "package.json");
const version = pkg.version || "";
check(pkg.name === "@impact0815/node-red-contrib-shelly-admin", "unexpected package name");
check(/^\d+\.\d+\.\d+$/.test(version), "package.json must contain a stable semver release version");
const lock = json(root, "package-lock.json");
check(lock.name === pkg.name && lock.version === version, "package-lock.json name/version differs from package.json");
check(lock.packages && lock.packages[""] && lock.packages[""].version === version && lock.packages[""].name === pkg.name,
  "root package-lock.json entry differs from package.json");

const current = ["README.md", "README.de.md", "BUILD-INFO.md", "CHANGELOG.md", "RELEASE.md", "RELEASE.de.md",
  `docs/releases/RELEASE-NOTES-${version}.md`, `docs/releases/RELEASE-NOTES-${version}.de.md`];
const active = [...new Set([...current, "docs/releases/RELEASE-NOTES-1.0.8.md", "docs/releases/RELEASE-NOTES-1.0.8.de.md",
  "docs/DEVICE-AUTH-1.0.8.md", "docs/DEVICE-AUTH-1.0.8.de.md", "docs/DEVICE-AUTH-MESSAGE-API-1.0.8.md", "docs/DEVICE-AUTH-MESSAGE-API-1.0.8.de.md",
  "docs/SECURITY-TAB-BEGINNER-1.0.8.md", "docs/SECURITY-TAB-BEGINNER-1.0.8.de.md",
  "docs/DEVICE-AUTH-PASSWORD-POLICY-1.0.8.md", "docs/DEVICE-AUTH-PASSWORD-POLICY-1.0.8.de.md",
  "docs/UPGRADING.md", "docs/UPGRADING.de.md", "docs/MESSAGE-API.md", "docs/MESSAGE-API.de.md",
  "docs/CATEGORY-MANAGEMENT.md", "docs/CATEGORY-MANAGEMENT.de.md", "docs/TODO-1.0.9-MQTT.md"])];
const obsolete = /\b(?:unpublished|unveröffentlicht|prerelease|pre-release|release[ -]candidate|release[ -]kandidat(?:en)?|not yet published|not yet released|not published|no github tag or npm publication|publication remains blocked|pending publication|noch nicht veröffentlicht|noch nicht freigegeben|noch nicht publiziert|ausstehende veröffentlichung)\b/i;
const outdated = /(?:hardware acceptance|hardware tests?|real[- ]device tests?|realgerätetests|hardware[- ]?abnahme|hardwarefreigabe|hardwaretests?|real[- ]device acceptance|gerätefreigabe).{0,90}(?:pending|still required before publication|blocker|vor veröffentlichung|steht aus|ausstehend)|(?:do not publish|nicht veröffentlichen).{0,65}(?:this prerelease|this release|1\.0\.8|vor hardware)/i;
for (const file of active) {
  const text = get(root, file).toString("utf8");
  text.split(/\r?\n/).forEach((line, index) => {
    if (obsolete.test(line) || outdated.test(line)) errors.push(`${file}:${index + 1}: obsolete release status / publication blocker`);
  });
}
for (const file of current) {
  const text = get(root, file).toString("utf8");
  // Headlines/leading metadata must identify the actual version, not just a link to an older feature.
  check(text.slice(0, 600).includes(version), `${file}: current release version ${version} missing from heading/metadata`);
}
check(get(root, `docs/releases/RELEASE-NOTES-${version}.md`).toString().includes("MQTT"), "English release notes must describe MQTT scope");
check(get(root, `docs/releases/RELEASE-NOTES-${version}.de.md`).toString().includes("MQTT"), "German release notes must describe MQTT scope");
check(get(root, "docs/TODO-1.0.9-MQTT.md").toString().includes("not implemented in 1.0.8 or 1.0.9"), "MQTT backlog must remain deferred");

// Pack completeness and exact documentation agreement. The installable npm package is independently checked.
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "shelly-status-gate-"));
try {
  let packedTarball = null;
  if (modes.has("--pack")) {
    const out = execNpmSync(["pack", "--json", "--ignore-scripts", "--pack-destination", temp],
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, npm_config_dry_run: "false" } });
    packedTarball = resolveNpmPackTarball({ output: out, directory: temp });
    const dir = path.join(temp, "npm-pack"); fs.mkdirSync(dir);
    execFileSync("tar", ["-xzf", packedTarball, "-C", dir]);
    const packRoot = path.join(dir, "package");
    const packedPkg = json(packRoot, "package.json");
    check(packedPkg.name === pkg.name && packedPkg.version === version, "npm pack package.json version/name mismatch");
    for (const file of active.filter((item) => !item.startsWith("docs/TODO") || fs.existsSync(path.join(packRoot, item)))) equal(packRoot, file);
  }
  if (all) {
    const dist = path.join(root, "dist");
    const stem = `impact0815-node-red-contrib-shelly-admin-${version}`;
    const names = [`${stem}.tgz`, `${stem}.zip`, `${stem}-release.zip`,
      `08-dashboard-safe-change-tls-${version}.json`, `09-category-management-${version}.json`,
      `10-device-auth-audit-${version}.json`, `11-security-message-api-${version}.json`,
      `RELEASE-NOTES-${version}.md`, `RELEASE-NOTES-${version}.de.md`, `SHA256SUMS-${version}.txt`];
    check(fs.existsSync(dist), "dist missing: build the complete release first");
    const actual = fs.existsSync(dist) ? fs.readdirSync(dist).sort() : [];
    check(JSON.stringify(actual) === JSON.stringify([...names].sort()), "dist inventory differs from the ten versioned release assets");
    for (const name of names) get(dist, name);
    const checksum = get(dist, names.at(-1)).toString("utf8").trim().split(/\r?\n/);
    const rows = new Map();
    for (const line of checksum) {
      const match = /^([0-9a-f]{64})  ([^/\\]+)$/.exec(line);
      if (!match || rows.has(match[2])) { errors.push("invalid/duplicate SHA256SUMS entry"); continue; }
      rows.set(match[2], match[1]);
    }
    for (const name of names.slice(0, -1)) check(rows.get(name) === hash(get(dist, name)), `dist SHA256 mismatch: ${name}`);
    check(rows.size === names.length - 1, "SHA256SUMS must cover exactly nine artifacts");
    const sourceZip = path.join(temp, "source-zip"); fs.mkdirSync(sourceZip);
    const releaseZip = path.join(temp, "release-zip"); fs.mkdirSync(releaseZip);
    extractZipArchive(path.join(dist, names[1]), sourceZip);
    extractZipArchive(path.join(dist, names[2]), releaseZip);
    const sourceDir = path.join(sourceZip, "node-red-contrib-shelly-admin");
    const releaseDir = path.join(releaseZip, "node-red-contrib-shelly-admin");
    for (const dir of [sourceDir, releaseDir]) {
      check(json(dir, "package.json").version === version, "ZIP package version mismatch");
      check(json(dir, "package-lock.json").version === version, "ZIP lockfile version mismatch");
      for (const file of active) equal(dir, file);
    }
    check(!fs.existsSync(path.join(sourceDir, "dist")), "source ZIP unexpectedly contains dist");
    const embedded = get(releaseDir, `dist/${stem}.tgz`);
    check(embedded.equals(get(dist, names[0])), "release ZIP contains a stale/different installable tgz");
    const npmDir = path.join(temp, "dist-npm"); fs.mkdirSync(npmDir);
    execFileSync("tar", ["-xzf", path.join(dist, names[0]), "-C", npmDir]);
    const npmRoot = path.join(npmDir, "package");
    check(json(npmRoot, "package.json").version === version, "distributed tgz has wrong version");
    for (const file of active) equal(npmRoot, file);
    if (packedTarball) check(get(dist, names[0]).equals(fs.readFileSync(packedTarball)),
      "distributed tgz differs from independently packed source");
    const mappings = [
      ["examples/08-dashboard-safe-change-tls.json", names[3]],
      [`examples/09-category-management-${version}.json`, names[4]],
      [`examples/10-device-auth-audit-${version}.json`, names[5]],
      [`examples/11-security-message-api-${version}.json`, names[6]],
      [`docs/releases/RELEASE-NOTES-${version}.md`, names[7]],
      [`docs/releases/RELEASE-NOTES-${version}.de.md`, names[8]]
    ];
    for (const [src, output] of mappings) check(get(root, src).equals(get(dist, output)), `stale dist artifact: ${output}`);
  }
} catch (error) { errors.push(`archive/pack verification failed: ${error.message}`); }
finally { fs.rmSync(temp, { recursive: true, force: true }); }
if (errors.length) {
  console.error(`Release status gate FAILED (${errors.length}):\n${errors.map((s) => `- ${s}`).join("\n")}`);
  process.exitCode = 1;
} else console.log(`Release status gate passed (${[...modes].join("+")}): version ${version}; documentation, pack and release artifacts consistent.`);
