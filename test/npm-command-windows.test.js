"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { packForRelease } = require("../tools/build-release");
const { execNpmSync, npmPackFilenames, resolveNpmInvocation, resolveNpmPackTarball } = require("../tools/npm-command");

test("Windows npm scripts execute npm_execpath through the current Node executable", () => {
  const npmCli = String.raw`C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js`;
  const node = String.raw`C:\Program Files\nodejs\node.exe`;
  const invocation = resolveNpmInvocation({
    platform: "win32",
    env: { npm_execpath: npmCli },
    execPath: node
  });

  assert.deepEqual(invocation, {
    command: node,
    argsPrefix: [npmCli],
    shell: false,
    source: "npm_execpath-js"
  });
});

test("Windows direct execution falls back to the npm.cmd PATH shim", () => {
  const invocation = resolveNpmInvocation({ platform: "win32", env: {}, execPath: "node.exe" });
  assert.deepEqual(invocation, {
    command: "npm.cmd",
    argsPrefix: [],
    shell: true,
    source: "windows-path-shim"
  });
});

test("Windows npm.cmd from npm_execpath is launched as a shell shim", () => {
  const shim = String.raw`C:\Program Files\nodejs\npm.cmd`;
  const invocation = resolveNpmInvocation({
    platform: "win32",
    env: { npm_execpath: shim },
    execPath: "node.exe"
  });

  assert.equal(invocation.command, shim);
  assert.equal(invocation.shell, true);
  assert.deepEqual(invocation.argsPrefix, []);
});

test("an extensionless Windows npm_execpath is normalized to npm.cmd", () => {
  const invocation = resolveNpmInvocation({
    platform: "win32",
    env: { npm_execpath: String.raw`C:\Program Files\nodejs\npm` },
    execPath: "node.exe"
  });

  assert.equal(invocation.command, String.raw`C:\Program Files\nodejs\npm.cmd`);
  assert.equal(invocation.shell, true);
  assert.equal(invocation.source, "npm_execpath-windows-shim");
});

test("release-audit npm pack arguments preserve Windows paths via npm-cli.js", () => {
  const npmCli = String.raw`C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js`;
  const node = String.raw`C:\Program Files\nodejs\node.exe`;
  const destination = String.raw`C:\Users\Example User\AppData\Local\Temp\shelly-release-pack`;
  let observed;

  const output = execNpmSync(
    ["pack", "--json", "--ignore-scripts", "--dry-run=false", "--pack-destination", destination],
    { cwd: String.raw`C:\Users\Example User\source\shelly-admin`, encoding: "utf8" },
    {
      platform: "win32",
      env: { npm_execpath: npmCli },
      execPath: node,
      execFileSync(command, args, options) {
        observed = { command, args, options };
        return "[]";
      }
    }
  );

  assert.equal(output, "[]");
  assert.equal(observed.command, node);
  assert.deepEqual(observed.args, [
    npmCli,
    "pack", "--json", "--ignore-scripts", "--dry-run=false", "--pack-destination", destination
  ]);
  assert.equal(observed.options.shell, false);
  assert.equal(observed.options.cwd, String.raw`C:\Users\Example User\source\shelly-admin`);
});

test("build-release uses the shared Windows npm-cli.js invocation with a spaced dist path", () => {
  const npmCli = String.raw`C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js`;
  const node = String.raw`C:\Program Files\nodejs\node.exe`;
  const projectRoot = String.raw`C:\Users\Example User\source\Shelly Admin`;
  const destination = String.raw`C:\Users\Example User\source\Shelly Admin\dist`;
  let observed;

  packForRelease({
    projectRoot,
    destination,
    run(args, options) {
      return execNpmSync(args, options, {
        platform: "win32",
        env: { npm_execpath: npmCli },
        execPath: node,
        execFileSync(command, childArgs, childOptions) {
          observed = { command, args: childArgs, options: childOptions };
          return "";
        }
      });
    }
  });

  assert.equal(observed.command, node);
  assert.deepEqual(observed.args, [npmCli, "pack", "--pack-destination", destination]);
  assert.equal(observed.options.cwd, projectRoot);
  assert.equal(observed.options.stdio, "inherit");
  assert.equal(observed.options.shell, false);
});

test("build-release supports the Windows npm.cmd fallback without changing pack arguments", () => {
  const projectRoot = String.raw`C:\Users\Example User\source\Shelly Admin`;
  const destination = String.raw`C:\Users\Example User\source\Shelly Admin\dist`;
  let observed;

  packForRelease({
    projectRoot,
    destination,
    run(args, options) {
      return execNpmSync(args, options, {
        platform: "win32",
        env: {},
        execPath: "node.exe",
        execFileSync(command, childArgs, childOptions) {
          observed = { command, args: childArgs, options: childOptions };
          return "";
        }
      });
    }
  });

  assert.equal(observed.command, "npm.cmd");
  assert.deepEqual(observed.args, ["pack", "--pack-destination", destination]);
  assert.equal(observed.options.shell, true);
});

test("POSIX npm resolution remains extensionless and shell-free", () => {
  assert.deepEqual(resolveNpmInvocation({ platform: "linux", env: {}, execPath: "/usr/bin/node" }), {
    command: "npm",
    argsPrefix: [],
    shell: false,
    source: "posix-path"
  });
});

test("Windows npm 11 empty JSON pack output resolves the one tarball actually created", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "shelly-pack-result-win-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const filename = "impact0815-node-red-contrib-shelly-admin-1.0.5.tgz";
  fs.writeFileSync(path.join(directory, filename), "synthetic tarball fixture");

  const resolved = resolveNpmPackTarball({ output: "\r\n[]\r\n", directory });

  assert.equal(resolved, path.join(directory, filename));
});

test("npm pack filename extraction accepts object, array and noisy Windows output forms", () => {
  assert.deepEqual(npmPackFilenames('[{"filename":"package-1.0.0.tgz"}]'), ["package-1.0.0.tgz"]);
  assert.deepEqual(npmPackFilenames('{"result":{"filename":"package-1.0.0.tgz"}}'), ["package-1.0.0.tgz"]);
  assert.deepEqual(
    npmPackFilenames('npm notice windows shim\r\n[{"filename":"package-1.0.0.tgz"}]\r\n'),
    ["package-1.0.0.tgz"]
  );
});

test("npm pack tarball resolution fails closed when no exact package was created", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "shelly-pack-result-empty-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  assert.throws(
    () => resolveNpmPackTarball({ output: "[]", directory }),
    /did not create a tarball/
  );
});
