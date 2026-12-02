"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

function main() {
  const root = path.resolve(__dirname, "..");
  const sourceRoots = ["lib", "nodes", "test", "tools"];
  const files = sourceRoots.flatMap((directory) => walk(path.join(root, directory)));
  const errors = [];

  for (const file of files) {
    const relative = path.relative(root, file);
    const content = fs.readFileSync(file, "utf8");
    if (/\r/.test(content)) errors.push(`${relative}: CRLF line ending`);
    content.split("\n").forEach((line, index) => {
      if (/[ \t]+$/.test(line)) errors.push(`${relative}:${index + 1}: trailing whitespace`);
      if (/\t/.test(line) && file.endsWith(".js")) errors.push(`${relative}:${index + 1}: tab indentation`);
    });
    if (file.endsWith(".js")) {
      const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
      if (result.status !== 0) errors.push(`${relative}: ${processFailure(result)}`);
    }
    if (file.endsWith(".py")) {
      const result = spawnSync("python3", ["-c", "import ast,pathlib,sys; ast.parse(pathlib.Path(sys.argv[1]).read_text(encoding='utf-8'))", file], { encoding: "utf8" });
      if (result.status !== 0) errors.push(`${relative}: ${processFailure(result)}`);
    }
    if (file.endsWith(".sh")) {
      const result = checkShellSyntax({ sourcePath: file, content });
      if (result.status !== 0) errors.push(`${relative}: ${processFailure(result)}`);
    }
    if (file.endsWith(".json")) {
      try {
        JSON.parse(content);
      } catch (error) {
        errors.push(`${relative}: invalid JSON: ${error.message}`);
      }
    }
  }

  for (const example of walk(path.join(root, "examples")).filter((file) => file.endsWith(".json"))) {
    try {
      JSON.parse(fs.readFileSync(example, "utf8"));
    } catch (error) {
      errors.push(`${path.relative(root, example)}: invalid JSON: ${error.message}`);
    }
  }

  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
    return;
  }
  console.log(`Lint passed: ${files.length} source files and JSON examples validated.`);
}

function checkShellSyntax({ sourcePath, content, run = spawnSync }) {
  if (typeof sourcePath !== "string" || typeof content !== "string") throw new TypeError("sourcePath and content are required");
  // Read the script through stdin. Passing a native C:\... path to Git Bash
  // would consume backslashes and make bash look for a non-existent C:Users...
  // file. The caller still prefixes diagnostics with the original source path.
  return run("bash", ["-n", "-s"], { encoding: "utf8", input: content });
}

function processFailure(result) {
  if (result && result.error) return result.error.message;
  const stderr = result && typeof result.stderr === "string" ? result.stderr.trim() : "";
  return stderr || `syntax checker exited with status ${result && result.status}`;
}

function walk(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

if (require.main === module) main();

module.exports = { checkShellSyntax, main, processFailure, walk };
