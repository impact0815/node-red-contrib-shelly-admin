"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const beginner = "docs/SECURITY-TAB-BEGINNER-1.0.8.md";
const german = "docs/SECURITY-TAB-BEGINNER-1.0.8.de.md";
const actions = ["auth-audit", "auth-set", "auth-set-default", "auth-rotate", "auth-remove", "auth-verify"];

test("beginner documentation is bilingual, linked from readmes and release notes, and covers security workflow", () => {
  const ui = read("nodes/shelly-admin-maintenance.html");
  for (const file of [beginner, german]) {
    const content = read(file);
    for (const action of actions) {
      assert.match(ui, new RegExp(`value="${action}"`), `UI missing ${action}`);
      assert.ok(content.includes(`\`${action}\``), `${file} missing ${action}`);
    }
    for (const term of ["Dry", "HTTPS", "HTTP", "401", "429", "configPasswordSync", "skipped-unchanged", "verified-credential-save-failed", "fallbackToHttp", "allowHttp", "16", "8", "128", "1.0.9"]) {
      assert.ok(content.includes(term), `${file} missing ${term}`);
    }
    assert.doesNotMatch(content, /(?:unpublished|unveröffentlicht)/i);
    assert.match(content, /(?:restart|neu starten)/i);
    assert.match(content, /(?:other Shelly|andere Shelly)/i);
    assert.match(content, /(?:recover|wiederherstellen|Wiederherstellung)/i);
  }
  for (const [file, guide] of [
    ["README.md", beginner], ["README.de.md", german],
    ["docs/DEVICE-AUTH-1.0.8.md", beginner], ["docs/DEVICE-AUTH-1.0.8.de.md", german],
    ["docs/releases/RELEASE-NOTES-1.0.8.md", beginner], ["docs/releases/RELEASE-NOTES-1.0.8.de.md", german]
  ]) {
    assert.ok(read(file).includes(path.basename(guide)), `${file} must link to ${guide}`);
  }
  assert.ok(read("README.md").includes("Safety and disclaimer"));
  assert.ok(read("README.de.md").includes("Sicherheit und Haftungshinweis"));
});

test("all local links in beginner guides resolve to packaged documentation", () => {
  for (const file of [beginner, german]) {
    const content = read(file);
    const markdownLinks = /\]\(([^)]+)\)/g;
    for (const [, href] of content.matchAll(markdownLinks)) {
      if (/^(?:https?:|mailto:)/i.test(href)) continue;
      const relative = href.split("#")[0];
      const destination = path.resolve(root, path.dirname(file), relative);
      assert.ok(destination.startsWith(`${root}${path.sep}`), `unsafe link in ${file}: ${href}`);
      assert.ok(fs.existsSync(destination), `broken link in ${file}: ${href}`);
    }
  }
});