"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const gate = path.join(root, "tools", "release-status-gate.js");
const fixture = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shelly-release-status-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const lock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(pkg));
  fs.writeFileSync(path.join(dir, "package-lock.json"), JSON.stringify(lock));
  // Only current docs, referenced original feature guides and released backlog are copied.
  const files = ["README.md", "README.de.md", "BUILD-INFO.md", "CHANGELOG.md", "RELEASE.md", "RELEASE.de.md",
    "docs/UPGRADING.md", "docs/UPGRADING.de.md", "docs/MESSAGE-API.md", "docs/MESSAGE-API.de.md", "docs/CATEGORY-MANAGEMENT.md", "docs/CATEGORY-MANAGEMENT.de.md", "docs/TODO-1.0.9-MQTT.md", "docs/releases/RELEASE-NOTES-1.1.0.md", "docs/releases/RELEASE-NOTES-1.1.0.de.md", "docs/MQTT-1.1.0.md", "docs/MQTT-1.1.0.de.md", "examples/12-mqtt-standardization-1.1.0.json", "lib/mqtt-management.js", "nodes/shelly-admin-config.html", "nodes/shelly-admin-maintenance.html", "nodes/locales/en-US/shelly-admin-config.json", "nodes/locales/de/shelly-admin-config.json"];
  for (const sub of ["docs/releases", "docs"]) {
    for (const name of fs.readdirSync(path.join(root, sub))) {
      if (sub === "docs/releases" && /^RELEASE-NOTES-(?:1\.0\.8|1\.0\.9)(?:\.de)?\.md$/.test(name)) files.push(`${sub}/${name}`);
      if (sub === "docs" && /^(?:DEVICE-AUTH|SECURITY-TAB-BEGINNER).*1\.0\.8(?:\.de)?\.md$/.test(name)) files.push(`${sub}/${name}`);
    }
  }
  // The gate resolves relative Markdown links, so link targets must exist in
  // the fixture as well: copy all top-level Markdown, docs/ and examples/.
  const walk = (sub) => {
    for (const entry of fs.readdirSync(path.join(root, sub), { withFileTypes: true })) {
      const relative = path.posix.join(sub, entry.name);
      if (entry.isDirectory()) walk(relative); else files.push(relative);
    }
  };
  walk("docs"); walk("examples");
  for (const name of fs.readdirSync(root)) if (name.endsWith(".md")) files.push(name);
  for (const file of [...new Set(files)]) {
    const target = path.join(dir, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(root, file), target);
  }
  return dir;
};
const run = (dir, flag = "--source") => spawnSync(process.execPath, [gate, `--root=${dir}`, flag], { encoding: "utf8" });

test("release status gate accepts coherent current release metadata", (t) => {
  const dir = fixture(t); const result = run(dir);
  assert.equal(result.status, 0, result.stderr);
});

test("release status gate rejects stale release candidate statements across languages", (t) => {
  const dir = fixture(t);
  for (const [file, phrase] of [["README.md", "un" + "published"], ["README.de.md", "un" + "veröffentlicht"]]) {
    const target = path.join(dir, file);
    const before = fs.readFileSync(target, "utf8");
    fs.appendFileSync(target, `\n## ${phrase}\n`);
    const result = run(dir);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /obsolete release status/i);
    fs.writeFileSync(target, before);
  }
});

test("release status gate rejects lockfile drift and release notes with conflicting version", (t) => {
  const dir = fixture(t);
  const lock = JSON.parse(fs.readFileSync(path.join(dir, "package-lock.json")));
  lock.packages[""].version = "1.0.8";
  fs.writeFileSync(path.join(dir, "package-lock.json"), JSON.stringify(lock));
  assert.match(run(dir).stderr, /root package-lock.json entry/);
  lock.packages[""].version = "1.1.0";
  fs.writeFileSync(path.join(dir, "package-lock.json"), JSON.stringify(lock));
  const file = path.join(dir, "docs/releases/RELEASE-NOTES-1.1.0.md");
  fs.writeFileSync(file, "# Release 1.0.8\nMQTT not included\n");
  assert.match(run(dir).stderr, /release version 1\.1\.0 missing/);
});

test("release status gate refuses missing distribution artifacts", (t) => {
  const dir = fixture(t);
  const result = run(dir, "--all");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /dist inventory|missing|archive\/pack verification/i);
});

test("release status gate rejects broken relative links and prerelease file names", (t) => {
  const dir = fixture(t);
  fs.appendFileSync(path.join(dir, "README.md"), "\nSee [missing guide](docs/DOES-NOT-EXIST.md).\n");
  fs.writeFileSync(path.join(dir, "docs/releases/RELEASE-NOTES-9.9.9-rc.1.md"), "# 9.9.9\nMQTT\n");
  const result = run(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /broken relative link docs\/DOES-NOT-EXIST\.md/);
  assert.match(result.stderr, /RELEASE-NOTES-9\.9\.9-rc\.1\.md: prerelease identifier/);
});

test("release status gate rejects stale development-candidate wording", (t) => {
  const dir = fixture(t);
  fs.appendFileSync(path.join(dir, "RELEASE.de.md"), "\nDieser Entwicklungskandidat wurde nicht veröffentlicht.\n");
  const result = run(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /RELEASE\.de\.md:\d+: obsolete release status/);
});
