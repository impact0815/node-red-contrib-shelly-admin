"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { zipDirectory } = require("../tools/build-release");
const { extractZipArchive, readZipArchive } = require("../tools/zip-archive");

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

test("native release ZIP creation is self-contained, deterministic and safe with spaced paths", (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "Shelly Admin Windows ZIP "));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const staging = path.join(base, "Project Stage With Spaces");
  const project = path.join(staging, "node-red-contrib-shelly-admin");
  const outputDirectory = path.join(base, "Release Output With Spaces");
  const first = path.join(outputDirectory, "shelly-admin-source.zip");
  const second = path.join(outputDirectory, "shelly-admin-source-copy.zip");

  fs.mkdirSync(path.join(project, "docs", "nested folder"), { recursive: true });
  fs.mkdirSync(path.join(project, "tools", "easyrsa"), { recursive: true });
  fs.writeFileSync(path.join(project, "package.json"), '{"name":"synthetic-release"}\n');
  fs.writeFileSync(path.join(project, "README.md"), "Shelly Admin\n");
  fs.writeFileSync(path.join(project, "docs", "nested folder", "überblick.txt"), "UTF-8 content\n");
  fs.writeFileSync(path.join(project, "tools", "easyrsa", "install-host-service.sh"), "#!/usr/bin/env bash\nexit 0\n");

  const firstEntries = zipDirectory(staging, "node-red-contrib-shelly-admin", first);
  const secondEntries = zipDirectory(staging, "node-red-contrib-shelly-admin", second);
  const expected = [
    "node-red-contrib-shelly-admin/",
    "node-red-contrib-shelly-admin/docs/",
    "node-red-contrib-shelly-admin/docs/nested folder/",
    "node-red-contrib-shelly-admin/docs/nested folder/überblick.txt",
    "node-red-contrib-shelly-admin/package.json",
    "node-red-contrib-shelly-admin/README.md",
    "node-red-contrib-shelly-admin/tools/",
    "node-red-contrib-shelly-admin/tools/easyrsa/",
    "node-red-contrib-shelly-admin/tools/easyrsa/install-host-service.sh"
  ];

  assert.deepEqual(firstEntries, expected);
  assert.deepEqual(secondEntries, expected);
  assert.equal(sha256(first), sha256(second));
  assert.ok(firstEntries.every((name) => !name.includes("\\") && !name.startsWith("/") && !name.includes("../")));

  const verified = readZipArchive(first);
  assert.deepEqual(verified.map((entry) => entry.name), expected);
  assert.equal(
    verified.find((entry) => entry.name.endsWith("überblick.txt")).data.toString("utf8"),
    "UTF-8 content\n"
  );
});

test("release ZIP includes the installable TGZ under the expected safe dist path", (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "Shelly Admin Release ZIP "));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const staging = path.join(base, "Release Stage With Spaces");
  const project = path.join(staging, "node-red-contrib-shelly-admin");
  const output = path.join(base, "Output With Spaces", "shelly-admin-release.zip");
  const tgzName = "impact0815-node-red-contrib-shelly-admin-1.0.5.tgz";

  fs.mkdirSync(path.join(project, "dist"), { recursive: true });
  fs.writeFileSync(path.join(project, "package.json"), '{"version":"1.0.5"}\n');
  fs.writeFileSync(path.join(project, "dist", tgzName), "synthetic tgz bytes");

  zipDirectory(staging, "node-red-contrib-shelly-admin", output);
  const entries = readZipArchive(output);
  const packageEntry = entries.find((entry) => entry.name === `node-red-contrib-shelly-admin/dist/${tgzName}`);
  assert.ok(packageEntry);
  assert.equal(packageEntry.data.toString("utf8"), "synthetic tgz bytes");

  const extraction = path.join(base, "Extracted With Spaces");
  const names = extractZipArchive(output, extraction);
  assert.ok(names.includes(`node-red-contrib-shelly-admin/dist/${tgzName}`));
  assert.equal(
    fs.readFileSync(path.join(extraction, "node-red-contrib-shelly-admin", "dist", tgzName), "utf8"),
    "synthetic tgz bytes"
  );
});

test("ZIP writer rejects unsafe archive root names", (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "shelly-zip-safe-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const source = path.join(base, "source");
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, "file.txt"), "safe");
  assert.throws(
    () => zipDirectory(base, "../source", path.join(base, "unsafe.zip")),
    /Unsafe ZIP root name/
  );
});
