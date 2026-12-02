"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { checkShellSyntax } = require("../tools/lint");

test("shell syntax validation streams content instead of passing a Windows path to bash", () => {
  const sourcePath = String.raw`C:\Users\Example User\source\node-red-contrib-shelly-admin\tools\easyrsa\install-host-service.sh`;
  const content = "#!/usr/bin/env bash\nset -Eeuo pipefail\nprintf '%s\\n' ok\n";
  let invocation;

  const result = checkShellSyntax({
    sourcePath,
    content,
    run(command, args, options) {
      invocation = { command, args, options };
      return { status: 0, stderr: "" };
    }
  });

  assert.equal(result.status, 0);
  assert.equal(invocation.command, "bash");
  assert.deepEqual(invocation.args, ["-n", "-s"]);
  assert.equal(invocation.options.input, content);
  assert.equal(invocation.args.some((argument) => argument.includes("C:\\Users")), false);
});

test("shell syntax validation retains syntax errors reported from stdin", () => {
  const result = checkShellSyntax({
    sourcePath: String.raw`C:\Users\Example User\source\tools\easyrsa\shelly-tls-deploy.sh`,
    content: "if true; then\n"
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /syntax error|unexpected end of file/i);
});
