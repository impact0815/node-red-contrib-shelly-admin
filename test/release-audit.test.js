"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

const audit = path.join(__dirname, "..", "tools", "release-audit.js");

function fixture(t, files, packageFiles = ["index.js"]) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "shelly-audit-test-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(path.join(directory, "package.json"), JSON.stringify({
    name: "release-audit-fixture",
    version: "1.0.0",
    files: packageFiles
  }));
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(directory, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return directory;
}

function run(directory, ...args) {
  return spawnSync(process.execPath, [audit, `--root=${directory}`, ...args], { encoding: "utf8" });
}

test("release audit rejects private-key material in source", (t) => {
  const marker = ["-----BEGIN ", "PRIVATE KEY-----\n", "synthetic\n", "-----END ", "PRIVATE KEY-----\n"].join("");
  const directory = fixture(t, { "index.js": marker });
  const result = run(directory, "--source");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /private-key/);
});

test("release audit scans the exact npm pack contents", (t) => {
  const credential = ["authorization", ": ", "Bearer ", "synthetic-token-value"].join("");
  const directory = fixture(t, { "index.js": credential });
  const result = run(directory, "--pack");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /pack:index\.js: authorization-secret/);
});

test("release audit accepts a synthetic fixture only through a reasoned rule allowlist", (t) => {
  const marker = ["-----BEGIN ", "PRIVATE KEY-----\n", "synthetic\n", "-----END ", "PRIVATE KEY-----\n"].join("");
  const directory = fixture(t, { "index.js": "module.exports = true;", "test/synthetic.js": marker }, ["index.js"]);
  const allowlist = path.join(directory, "allowlist.json");
  fs.writeFileSync(allowlist, JSON.stringify([{
    path: "test/synthetic.js",
    rules: ["private-key"],
    scopes: ["source"],
    reason: "Synthetic test-only marker validates the explicit allowlist contract."
  }]));
  const result = run(directory, "--source", `--allowlist=${allowlist}`);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /1 explicitly allowlisted synthetic finding/);
});
