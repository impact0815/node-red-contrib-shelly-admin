"use strict";

/**
 * Resolves and executes the npm CLI without assuming that an extensionless
 * `npm` executable exists. npm scripts normally expose the real JavaScript CLI
 * through npm_execpath; using the current Node executable with that file avoids
 * Windows `.cmd`/PATHEXT ambiguity. A direct Windows invocation falls back to
 * the standard npm.cmd shim with a shell, while POSIX keeps plain `npm`.
 */

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

function resolveNpmInvocation(options = {}) {
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const nodeExecutable = options.execPath || process.execPath;
  const configured = String(env.npm_execpath || "").trim();

  if (configured && /\.(?:cjs|mjs|js)$/i.test(configured)) {
    return {
      command: nodeExecutable,
      argsPrefix: [configured],
      shell: false,
      source: "npm_execpath-js"
    };
  }

  if (configured) {
    const windowsShim = platform === "win32" && /\.(?:cmd|bat)$/i.test(configured);
    const extensionlessWindowsNpm = platform === "win32" && !/\.[^\\/]+$/.test(configured) && /(?:^|[\\/])npm$/i.test(configured);
    return {
      command: extensionlessWindowsNpm ? `${configured}.cmd` : configured,
      argsPrefix: [],
      shell: windowsShim || extensionlessWindowsNpm,
      source: windowsShim || extensionlessWindowsNpm ? "npm_execpath-windows-shim" : "npm_execpath"
    };
  }

  if (platform === "win32") {
    return {
      command: "npm.cmd",
      argsPrefix: [],
      shell: true,
      source: "windows-path-shim"
    };
  }

  return { command: "npm", argsPrefix: [], shell: false, source: "posix-path" };
}

function execNpmSync(args, options = {}, dependencies = {}) {
  if (!Array.isArray(args)) throw new TypeError("npm arguments must be an array");
  const invocation = resolveNpmInvocation(dependencies);
  const execute = dependencies.execFileSync || execFileSync;
  return execute(invocation.command, [...invocation.argsPrefix, ...args], {
    ...options,
    shell: invocation.shell
  });
}

function resolveNpmPackTarball({ output, directory, fsModule = fs, pathModule = path }) {
  if (!directory) throw new TypeError("npm pack directory is required");
  const actualTarballs = fsModule.readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".tgz"))
    .map((entry) => entry.name);
  const metadataNames = npmPackFilenames(output);
  const normalizedMetadata = new Set(metadataNames.map((name) => basenameAnyPlatform(name).toLowerCase()));
  const metadataMatches = actualTarballs.filter((name) => normalizedMetadata.has(name.toLowerCase()));

  // npm 11 on native Windows can successfully create the tarball while
  // returning an empty JSON array from `npm pack --json`. The fresh dedicated
  // directory is the authoritative result: exactly one TGZ proves which bytes
  // npm packed and is stricter than trusting stdout alone.
  if (actualTarballs.length === 1) return pathModule.join(directory, actualTarballs[0]);
  if (metadataMatches.length === 1) return pathModule.join(directory, metadataMatches[0]);
  if (!actualTarballs.length) throw new Error("npm pack did not create a tarball in the pack destination");
  throw new Error(`npm pack created multiple tarballs without one unambiguous reported filename: ${actualTarballs.join(", ")}`);
}

function npmPackFilenames(output) {
  const text = Buffer.isBuffer(output) ? output.toString("utf8") : String(output || "");
  const clean = text.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "").trim();
  if (!clean) return [];
  let parsed;
  try {
    parsed = JSON.parse(clean);
  } catch (_error) {
    const starts = [clean.indexOf("["), clean.indexOf("{")].filter((index) => index >= 0);
    const start = starts.length ? Math.min(...starts) : -1;
    const end = Math.max(clean.lastIndexOf("]"), clean.lastIndexOf("}"));
    if (start < 0 || end < start) return [];
    try { parsed = JSON.parse(clean.slice(start, end + 1)); }
    catch (_nestedError) { return []; }
  }
  const filenames = [];
  collectFilenames(parsed, filenames);
  return filenames;
}

function collectFilenames(value, filenames) {
  if (Array.isArray(value)) {
    for (const item of value) collectFilenames(item, filenames);
    return;
  }
  if (!value || typeof value !== "object") return;
  if (typeof value.filename === "string" && value.filename.trim()) filenames.push(value.filename.trim());
  for (const [key, item] of Object.entries(value)) if (key !== "filename") collectFilenames(item, filenames);
}

function basenameAnyPlatform(value) {
  return String(value).split(/[\\/]/).pop();
}

module.exports = { execNpmSync, npmPackFilenames, resolveNpmInvocation, resolveNpmPackTarball };
