#!/usr/bin/env node
"use strict";

/**
 * Creates the dated download copy of the complete release ZIP for test
 * builds:
 *
 *   impact0815-node-red-contrib-shelly-admin-<version>-<yyyymmdd>-<nn>.zip
 *
 * Only this download file carries the date and the running number. The npm
 * package version, package.json, the TGZ and all files inside the archive keep
 * the planned release version (no "-rc"/"-beta" identifiers).
 *
 * The copy is written to `downloads/` (git-ignored), never to `dist/`:
 * `dist/` must contain exactly the versioned release assets checked by
 * tools/release-status-gate.js --all.
 *
 * Usage: npm run release:build && npm run release:download
 *        node tools/name-development-archive.js [--out <directory>] [--date <yyyymmdd>]
 */
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) throw new Error(`package.json version must be a planned release version, got ${pkg.version}`);

// Local calendar date of the maintainer (Europe/Berlin), not UTC.
const stamp = option("--date") || new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" })
  .format(new Date()).replace(/-/g, "");
if (!/^\d{8}$/.test(stamp)) throw new Error(`invalid --date ${stamp}; expected yyyymmdd`);

const stem = `impact0815-node-red-contrib-shelly-admin-${pkg.version}`;
const source = path.join(root, "dist", `${stem}-release.zip`);
if (!fs.existsSync(source)) throw new Error("dist release ZIP missing: run npm run release:build first");

const outDir = path.resolve(root, option("--out") || "downloads");
fs.mkdirSync(outDir, { recursive: true });
// Running number per version and day, continuing after existing downloads.
const pattern = new RegExp(`^${stem.replace(/\./g, "\\.")}-${stamp}-(\\d{2})\\.zip$`);
const used = fs.readdirSync(outDir).map((name) => pattern.exec(name)).filter(Boolean).map((m) => Number(m[1]));
const next = (used.length ? Math.max(...used) : 0) + 1;
if (next > 99) throw new Error("more than 99 builds for this day");
const destination = path.join(outDir, `${stem}-${stamp}-${String(next).padStart(2, "0")}.zip`);
fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
console.log(destination);
