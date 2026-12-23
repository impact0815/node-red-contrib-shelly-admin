"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execNpmSync } = require("./npm-command");
const { createZipArchive } = require("./zip-archive");

const root = path.resolve(__dirname, "..");
function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const stem = `impact0815-node-red-contrib-shelly-admin-${pkg.version}`;
  const dist = path.join(root, "dist");
  fs.mkdirSync(dist, { recursive: true });
  for (const name of fs.readdirSync(dist)) fs.rmSync(path.join(dist, name), { recursive: true, force: true });

  packForRelease({ projectRoot: root, destination: dist });
  const tarball = path.join(dist, `${stem}.tgz`);
  if (!fs.existsSync(tarball)) throw new Error(`npm pack did not create ${tarball}`);

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "shelly-admin-release-"));
  try {
    const projectStage = path.join(temp, "project", "node-red-contrib-shelly-admin");
    copyProject(root, projectStage, false);
    const projectZip = path.join(dist, `${stem}.zip`);
    zipDirectory(path.dirname(projectStage), "node-red-contrib-shelly-admin", projectZip);

    const releaseStage = path.join(temp, "release", "node-red-contrib-shelly-admin");
    copyProject(root, releaseStage, false);
    fs.mkdirSync(path.join(releaseStage, "dist"), { recursive: true });
    fs.copyFileSync(tarball, path.join(releaseStage, "dist", path.basename(tarball)));
    const releaseZip = path.join(dist, `${stem}-release.zip`);
    zipDirectory(path.dirname(releaseStage), "node-red-contrib-shelly-admin", releaseZip);

    const releaseNotes = path.join(dist, `RELEASE-NOTES-${pkg.version}.md`);
    fs.copyFileSync(path.join(root, "docs", "releases", `RELEASE-NOTES-${pkg.version}.md`), releaseNotes);
    const releaseNotesDe = path.join(dist, `RELEASE-NOTES-${pkg.version}.de.md`);
    fs.copyFileSync(path.join(root, "docs", "releases", `RELEASE-NOTES-${pkg.version}.de.md`), releaseNotesDe);
    const dashboardFlow = path.join(dist, `08-dashboard-safe-change-tls-${pkg.version}.json`);
    fs.copyFileSync(path.join(root, "examples", "08-dashboard-safe-change-tls.json"), dashboardFlow);
    const categoryExample = path.join(dist, `09-category-management-${pkg.version}.json`);
    fs.copyFileSync(path.join(root, "examples", `09-category-management-${pkg.version}.json`), categoryExample);
    const authExample = path.join(dist, `10-device-auth-audit-${pkg.version}.json`);
    fs.copyFileSync(path.join(root, "examples", `10-device-auth-audit-${pkg.version}.json`), authExample);
    const messageExample = path.join(dist, `11-security-message-api-${pkg.version}.json`);
    fs.copyFileSync(path.join(root, "examples", `11-security-message-api-${pkg.version}.json`), messageExample);
    const mqttExample = path.join(dist, `12-mqtt-standardization-${pkg.version}.json`);
    fs.copyFileSync(path.join(root, "examples", `12-mqtt-standardization-${pkg.version}.json`), mqttExample);
    const artifacts = [tarball, projectZip, releaseZip, dashboardFlow, categoryExample, authExample, messageExample, mqttExample, releaseNotes, releaseNotesDe];
    const sums = artifacts.map((file) => `${sha256(file)}  ${path.basename(file)}`).join("\n") + "\n";
    fs.writeFileSync(path.join(dist, `SHA256SUMS-${pkg.version}.txt`), sums);
    console.log(`Created ${artifacts.length + 1} release files in ${dist}`);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function packForRelease({ projectRoot, destination, run = execNpmSync }) {
  if (!projectRoot || !destination) throw new TypeError("projectRoot and destination are required");
  return run(["pack", "--pack-destination", destination], { cwd: projectRoot, stdio: "inherit" });
}

function copyProject(source, destination, includeDist) {
  fs.cpSync(source, destination, {
    recursive: true,
    filter(item) {
      const relative = path.relative(source, item);
      if (!relative) return true;
      const first = relative.split(path.sep)[0];
      if ([".git", "node_modules", "coverage", "__pycache__", "downloads"].includes(first)) return false;
      if (path.basename(relative) === ".release-audit.local.json" || path.basename(relative) === "__pycache__") return false;
      if (!includeDist && first === "dist") return false;
      if (/\.(?:tgz|zip|pyc)$/i.test(relative)) return false;
      return true;
    }
  });
}

function zipDirectory(cwd, directory, output) {
  return createZipArchive({
    sourceDirectory: path.join(cwd, directory),
    rootName: directory,
    outputFile: output
  });
}

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

if (require.main === module) main();

module.exports = { copyProject, main, packForRelease, sha256, zipDirectory };
