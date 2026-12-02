#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const version = require(path.join(root, "package.json")).version;
const mode = process.argv.includes("--all") ? "all" : "source";
const ignored = new Set([".git", "node_modules", "coverage", "dist"]);
const binary = /\.(?:png|jpe?g|gif|ico|pdf|zip|tgz|gz)$/i;
const findings = [];
const stats = { files: 0, json: 0, privateIpv4References: 0 };

const forbiddenEnvironmentValues = [
  ["schulte", "local"].join("."),
  ["Shelly", "1OG", "Flur"].join("-"),
  ["34b7", "dac7", "defc"].join(""),
  ["10521", "c06", "e4ab"].join(""),
  ["192", "168", "4"].join(".") + "."
];

function walk(directory, files = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (ignored.has(entry.name)) continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else files.push(full);
  }
  return files;
}

function add(scope, file, rule, value = "") {
  findings.push(`${scope}:${file}: ${rule}${value ? ` (${value})` : ""}`);
}

function inspectJsonSecrets(value, scope, file, trail = []) {
  if (Array.isArray(value)) return value.forEach((item, index) => inspectJsonSecrets(item, scope, file, trail.concat(index)));
  if (!value || typeof value !== "object") return;
  for (const [key, item] of Object.entries(value)) {
    const next = trail.concat(key);
    if (/^(?:password|passwd|authorization|accessToken|apiKey|clientSecret|privateKey|credentials)$/i.test(key)) {
      const populated = typeof item === "string" ? item.trim() !== "" : item && (typeof item !== "object" || Object.keys(item).length > 0);
      if (populated) add(scope, file, "populated sensitive JSON field", next.join("."));
    }
    inspectJsonSecrets(item, scope, file, next);
  }
}

function scanTree(directory, scope) {
  const base = path.resolve(directory);
  for (const full of walk(base)) {
    const relative = path.relative(base, full).split(path.sep).join("/");
    if (/(?:stromverbrauch|lichtsteuerung|licht-original)/i.test(relative)) add(scope, relative, "out-of-scope flow filename");
    if (binary.test(full)) continue;
    stats.files += 1;
    const content = fs.readFileSync(full, "utf8");
    for (const value of forbiddenEnvironmentValues) if (content.toLowerCase().includes(value.toLowerCase())) add(scope, relative, "known environment-specific value", value);
    if (/^-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----$/m.test(content)) add(scope, relative, "private key material");
    for (const [name, regex] of [
      ["GitHub token", /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/],
      ["GitHub fine-grained token", /\bgithub_pat_[A-Za-z0-9_]{20,}\b/],
      ["npm token", /\bnpm_[A-Za-z0-9]{20,}\b/],
      ["Slack token", /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/],
      ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
      ["URL-embedded credentials", /https?:\/\/[^\s/@:]+:[^\s/@]+@/]
    ]) if (regex.test(content)) add(scope, relative, name);
    for (const email of content.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/ig) || []) {
      if (!/@(?:example\.(?:com|org|net)|users\.noreply\.github\.com)$/i.test(email)) add(scope, relative, "email address", email);
    }
    stats.privateIpv4References += (content.match(/\b(?:10\.|127\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)\d{1,3}(?:\.\d{1,3}){2}\b/g) || []).length;
    if (/^examples\/.*\.json$/i.test(relative)) {
      stats.json += 1;
      try { inspectJsonSecrets(JSON.parse(content), scope, relative); }
      catch (error) { add(scope, relative, "invalid JSON", error.message); }
    }
  }
}

function extract(command, args, destination) {
  fs.mkdirSync(destination, { recursive: true });
  execFileSync(command, args, { stdio: "ignore" });
}

scanTree(root, "source");

if (mode === "all") {
  const dist = path.join(root, "dist");
  const required = [
    `impact0815-node-red-contrib-shelly-admin-${version}.tgz`,
    `impact0815-node-red-contrib-shelly-admin-${version}.zip`,
    `impact0815-node-red-contrib-shelly-admin-${version}-release.zip`,
    `08-dashboard-safe-change-tls-${version}.json`,
    `RELEASE-NOTES-${version}.md`,
    `RELEASE-NOTES-${version}.de.md`,
    `SHA256SUMS-${version}.txt`
  ];
  for (const name of required) if (!fs.existsSync(path.join(dist, name))) add("dist", name, "missing release asset");
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "shelly-release-audit-"));
  try {
    const tgzDir = path.join(temp, "npm");
    extract("tar", ["-xzf", path.join(dist, required[0]), "-C", tgzDir], tgzDir);
    scanTree(tgzDir, "npm-tgz");
    for (const [name, label] of [[required[1], "source-zip"], [required[2], "release-zip"]]) {
      const target = path.join(temp, label);
      fs.mkdirSync(target, { recursive: true });
      execFileSync("unzip", ["-q", path.join(dist, name), "-d", target]);
      scanTree(target, label);
    }
    const flow = JSON.parse(fs.readFileSync(path.join(dist, required[3]), "utf8"));
    if (!Array.isArray(flow) || !flow.length) add("dist", required[3], "Dashboard flow is not a non-empty array");
    inspectJsonSecrets(flow, "dist", required[3]);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

if (findings.length) {
  console.error(`Release audit FAILED with ${findings.length} finding(s):`);
  for (const finding of findings) console.error(`- ${finding}`);
  process.exit(1);
}
console.log(`Release audit passed (${mode}): ${stats.files} text files, ${stats.json} example JSON files, ${stats.privateIpv4References} reviewed private-address test/documentation references.`);
