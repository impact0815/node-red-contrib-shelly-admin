"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "nodes/shelly-admin-maintenance.html"), "utf8");
const locale = (lang) => require(path.join(root, "nodes/locales", lang, "shelly-admin-maintenance.json"))["shelly-admin-maintenance"];
const actions = ["auth-set", "auth-set-default", "auth-rotate"];
function editor(lang = "en-US") {
  const values = new Map([
    ["#node-input-security-action", "auth-set"],
    ["#node-input-security-new-password", "NewPass123!"],
    ["#node-input-security-password-confirm", "NewPass123!"],
    ["#node-input-security-dryRun", true],
    ["#node-input-security-http", false],
    ["#node-input-security-http-fallback", false],
    ["#node-input-security-all", false]
    , ["#node-input-security-config-password", false]
  ]);
  const notifications = [], requests = [], prompts = [], supplied = [];
  const fake = (key) => ({
    val(value) { if (arguments.length) { values.set(key, value); return this; } return values.get(key); },
    text(value) { if (arguments.length) { values.set(key, value); return this; } return values.get(key); },
    empty() { values.set(key, ""); return this; },
    toggle(value) { values.set(key + ":visible", value); return this; },
    prop(name, value) { if (arguments.length === 2) { values.set(key + ":" + name, value); return this; } return values.get(key + ":" + name) ?? values.get(key); },
    map(fn) { return { get: () => key === "#node-input-security-devices input:checked" ? ["shellyplus-1"] : [] }; },
    attr(name) { return key === "#node-input-security-devices input:checked" ? "shellyplus-1" : undefined; }
  });
  // Only the editor functions being tested are evaluated, using the same source,
  // so these tests exercise the actual preflight and branching logic without a browser.
  const start = html.indexOf('    function securityNeedsPassword(action) {');
  const stop = html.indexOf('    function maintenanceCategories(configNode) {', start);
  assert.ok(start > 0 && stop > start);
  const source = html.slice(start, stop);
  const context = {
    $: fake,
    RED: { notify: (message, kind) => notifications.push({ message, kind }) },
    timestampText: (_node, value) => new Date(value).toLocaleString(),
    label: (_node, key, english, deutsch) => {
      const keys = key.split(".");
      let item = locale(lang);
      for (const part of keys) item = item && item[part];
      return typeof item === "string" ? item : lang === "de" ? deutsch : english;
    },
    window: { confirm: (message) => { prompts.push(message); return true; }, prompt: (message) => { prompts.push(message); return "REMOVE AUTHENTICATION FROM ALL DEVICES"; } },
    postSecurityAction: (_node, req, password) => { requests.push(req); supplied.push(password); }
  };
  vm.runInNewContext(source + '\nthis.handlers={validateSecurityPassword, securityAction, updateSecurityAction, securityNeedsPassword, securityPasswordCompatibility};', context);
  return { values, notifications, requests, prompts, supplied, ...context.handlers };
}
test("security editor has two masked fields and localized labels for both languages", () => {
  assert.match(html, /id="node-input-security-new-password"[^>]*type="password"|type="password" id="node-input-security-new-password"/);
  assert.match(html, /type="password" id="node-input-security-password-confirm"/);
  assert.doesNotMatch(html, /Password management \/ Passwortverwaltung|Neues Gerätepasswort \/|EN: Save and deploy/);
  for (const lang of ["en-US", "de"]) {
    const messages = locale(lang).security;
    for (const name of actions) assert.ok(messages.actions[name] && messages.explain[name]);
    for (const name of ["newPassword", "confirmPassword", "confirmMissing", "confirmMismatch", "execution", "passwordHelp"]) assert.ok(messages[name]);
    for (const name of ["copyStatus", "statusCopied", "copyUnavailable", "requested", "skipped"]) assert.ok(messages[name]);
    for (const code of ["AUTH_PASSWORD_UNCHANGED", "AUTH_PASSWORD_CONFIG_MATCH", "AUTH_CURRENT_PASSWORD_UNKNOWN"]) assert.ok(messages.notices[code]);
    assert.ok(messages.outcomes["skipped-unchanged"]);
  }
  assert.equal(locale("de").security.confirmPassword, "Passwort bestätigen");
  assert.equal(locale("en-US").security.confirmPassword, "Confirm password");
  assert.match(html, /\.shelly-security-panel \.shelly-security-field > select \{ width:100%;max-width:100%;min-width:0/);
  assert.match(html, /#node-input-security-config-password-row > \.form-tips \{ grid-column:1 \/ -1; width:100%;/);
  assert.match(html, /#node-input-security-progress, #node-input-maintenance-status[^\n]*user-select:text;/);
  assert.match(html, /id="node-input-security-copy"/);
  assert.match(html, /id="node-input-maintenance-copy-status"/);
});
test("warning about independent Shelly nodes appears for all password changes in both languages", () => {
  assert.match(html, /id="node-input-security-external-nodes-warning"[^>]*data-i18n="shelly-admin-maintenance.security.externalNodesWarning"/);
  assert.match(html, /\.shelly-security-panel \.shelly-security-external-warning \{/);
  assert.ok(html.indexOf('id="node-input-security-external-nodes-warning"') > html.indexOf('id="node-input-security-password-fields"'));
  assert.ok(html.indexOf('id="node-input-security-external-nodes-warning"') < html.indexOf('id="node-input-security-dryRun"'));
  for (const lang of ["de", "en-US"]) {
    const warning = locale(lang).security.externalNodesWarning;
    assert.match(warning, /Shelly/);
    assert.match(warning, /429/);
    assert.match(warning, /old password|alten Passwort/);
    assert.match(warning, /not automatically|nicht automatisch/);
    for (const action of actions) {
      const ui = editor(lang);
      ui.values.set("#node-input-security-action", action);
      ui.updateSecurityAction({});
      assert.equal(ui.values.get("#node-input-security-password-fields:visible"), true);
      ui.values.set("#node-input-security-dryRun", true);
      ui.securityAction({});
      assert.equal(ui.prompts.length, 0, "dry run must not show a confirmation dialog");
      ui.values.set("#node-input-security-dryRun", false);
      ui.securityAction({});
      assert.equal(ui.prompts.length, 1);
      assert.ok(ui.prompts[0].includes(warning), `${lang}: ${action} confirmation should include warning`);
      assert.equal(ui.requests.length, 2);
    }
    const ui = editor(lang);
    ui.values.set("#node-input-security-action", "auth-remove");
    ui.updateSecurityAction({});
    assert.equal(ui.values.get("#node-input-security-password-fields:visible"), false);
    ui.values.set("#node-input-security-dryRun", false);
    ui.securityAction({});
    assert.equal(ui.prompts.some((prompt) => prompt.includes(warning)), false);
  }
});
test("Security editor uses one-time password for dry-run and live without deploy or flow changes", () => {
  for (const dryRun of [true, false]) {
    const ui = editor("de");
    ui.values.set("#node-input-security-action", "auth-rotate");
    ui.values.set("#node-input-security-dryRun", dryRun);
    const node = { _shellySecurityPasswordEdited: true };
    ui.securityAction(node);
    assert.equal(ui.requests.length, 1);
    assert.equal(ui.supplied[0], "NewPass123!");
    assert.equal(ui.prompts.length, dryRun ? 0 : 1);
    assert.equal(Object.hasOwn(ui.requests[0], "password"), false);
  }
  assert.match(html, /id="node-input-authPassword"/);
  assert.match(html, /security.messageCredentialHelp/);
  assert.doesNotMatch(html, /security\.deployPasswordFirst/);
});
test("HTTP fallback option is independently toggleable and localized", () => {
  assert.match(html, /id="node-input-security-http-fallback"/);
  for (const lang of ["en-US", "de"]) {
    assert.ok(locale(lang).security.httpFallback);
    assert.ok(locale(lang).security.httpFallbackHelp);
    const ui = editor(lang);
    ui.securityAction({});
    assert.equal(ui.requests[0].fallbackToHttp, false);
    assert.equal(ui.requests[0].allowHttp, false);
    ui.values.set("#node-input-security-http-fallback", true);
    ui.securityAction({});
    assert.equal(ui.requests[1].fallbackToHttp, true);
    assert.equal(ui.requests[1].allowHttp, false);
  }
});
test("optional config sync checkbox is bilingual, only shown for Rotate all and never submits a secret", () => {
  assert.match(html, /id="node-input-security-config-password"/);
  for (const lang of ["en-US", "de"]) {
    assert.ok(locale(lang).security.configPassword);
    assert.ok(locale(lang).security.configPasswordHelp);
    const ui = editor(lang);
    ui.values.set("#node-input-security-action", "auth-rotate");
    ui.values.set("#node-input-security-all", true);
    ui.updateSecurityAction({});
    assert.equal(ui.values.get("#node-input-security-config-password-row:visible"), true);
    ui.values.set("#node-input-security-config-password", true);
    ui.securityAction({});
    assert.equal(ui.requests.at(-1).updateConfigPassword, true);
    assert.equal(ui.requests.at(-1).allowAll, true);
    assert.doesNotMatch(JSON.stringify(ui.requests), /NewPass123!/);
    ui.values.set("#node-input-security-all", false);
    ui.updateSecurityAction({});
    assert.equal(ui.values.get("#node-input-security-config-password-row:visible"), false);
    assert.equal(ui.values.get("#node-input-security-config-password:checked"), false);
    ui.values.set("#node-input-security-all", true);
    ui.values.set("#node-input-security-action", "auth-remove");
    ui.updateSecurityAction({});
    assert.equal(ui.values.get("#node-input-security-config-password-row:visible"), false);
    ui.securityAction({});
    assert.equal(ui.requests.at(-1).updateConfigPassword, false);
  }
});
for (const lang of ["en-US", "de"]) for (const action of actions) for (const dryRun of [true, false]) {
  test(`${lang}: ${action} ${dryRun ? "dry-run" : "live"} blocks empty or mismatched confirmation before prompt/network`, () => {
    const ui = editor(lang);
    ui.values.set("#node-input-security-action", action);
    ui.values.set("#node-input-security-dryRun", dryRun);
    for (const value of ["", "wrong", "newpass123!", "NewPass123! "]) {
      ui.values.set("#node-input-security-password-confirm", value);
      ui.securityAction({});
    }
    assert.equal(ui.requests.length, 0);
    assert.equal(ui.prompts.length, 0);
    assert.equal(ui.notifications.length, 4);
    assert.equal(ui.notifications[0].message, locale(lang).security.confirmMissing);
    assert.equal(ui.notifications[1].message, locale(lang).security.confirmMismatch);
    ui.values.set("#node-input-security-password-confirm", "NewPass123!");
    ui.securityAction({});
    assert.equal(ui.requests.length, 1);
    assert.equal(ui.supplied[0], "NewPass123!");
    assert.equal(ui.prompts.length, dryRun ? 0 : 1);
    assert.equal(ui.requests[0].action, action);
    assert.equal(ui.requests[0].dryRun, dryRun);
    assert.equal(Object.keys(ui.requests[0]).some((key) => /password|secret/i.test(key) && key !== "updateConfigPassword"), false);
    assert.doesNotMatch(JSON.stringify(ui.requests), /NewPass123/);
  });
}
test("audit, verify, remove never require or show password confirmation", () => {
  const ui = editor("de");
  for (const action of ["auth-audit", "auth-verify", "auth-remove"]) {
    ui.values.set("#node-input-security-action", action);
    ui.values.set("#node-input-security-password-confirm", "");
    ui.updateSecurityAction({});
    assert.equal(ui.values.get("#node-input-security-password-fields:visible"), false);
    ui.securityAction({});
  }
  assert.equal(ui.notifications.length, 0);
  assert.equal(ui.requests.length, 3);
  ui.values.set("#node-input-security-action", "auth-rotate"); ui.updateSecurityAction({});
  assert.equal(ui.values.get("#node-input-security-password-fields:visible"), true);
});
test("each Execute click immediately clears stale output and shows an attempt timestamp even if rejected", () => {
  const ui = editor();
  const output = "#node-input-security-progress";
  ui.values.set(output, "Old device result with ERR_AUTH_TRANSPORT");
  ui.values.set("#node-input-security-password-confirm", "not matching");
  const first = {};
  ui.securityAction(first);
  assert.match(ui.values.get(output), /Attempt started: /);
  assert.doesNotMatch(ui.values.get(output), /Old device result|ERR_AUTH_TRANSPORT/);
  assert.ok(first._shellySecurityAttemptStartedAt);
  assert.equal(ui.requests.length, 0);
  ui.values.set(output, "Stale result again");
  ui.values.set("#node-input-security-password-confirm", "NewPass123!");
  ui.securityAction(first);
  assert.match(ui.values.get(output), /Attempt started: /);
  assert.doesNotMatch(ui.values.get(output), /Stale result again/);
  assert.equal(ui.requests.length, 1);
});
test("a delayed status poll cannot restore previous run after new Execute", () => {
  const from = html.indexOf('    function refreshSecurityStatus(node) {');
  const to = html.indexOf('    function securityNeedsPassword(action) {', from);
  assert.ok(from !== -1 && to > from);
  const output = { cleared: 0, text: "new attempt" };
  const old = { authentication: { active: false, run: { startedAt: "2026-01-01T00:00:00Z" }, latestResult: { summary: { failed: 1 } } } };
  const fresh = { authentication: { active: true, run: { startedAt: "2026-01-03T00:00:00Z", action: "auth-rotate", state: "running", processed: 0, total: 1 }, latestResult: null } };
  let response = old;
  const node = { id: "maintenance", _shellySecurityAttemptStartedAt: "2026-01-02T00:00:00Z" };
  const $ = (key) => ({
    empty() { if (key === "#node-input-security-progress") output.cleared++; return this; },
    text(value) { if (key === "#node-input-security-progress") output.text = value; return this; },
    appendTo() { return this; }
  });
  $.ajax = () => ({ done(callback) { callback(response); return this; }, fail() { return this; } });
  const context = {
    $, label: (_node, _key, english) => english,
    timestampText: (_node, value) => value,
    german: () => false,
    securityStatusTextSelected: () => false
  };
  vm.runInNewContext(html.slice(from, to) + "\nthis.refresh = refreshSecurityStatus;", context);
  context.refresh(node);
  assert.equal(output.cleared, 0);
  assert.equal(output.text, "new attempt");
  assert.equal(node._shellySecurityAttemptStartedAt, "2026-01-02T00:00:00Z");
  response = fresh;
  context.refresh(node);
  assert.equal(output.cleared, 1);
  assert.equal(node._shellySecurityAttemptStartedAt, null);
});
test("both localized Security status views render redacted password comparison notices", () => {
  const from = html.indexOf('    function refreshSecurityStatus(node) {');
  const to = html.indexOf('    function securityNeedsPassword(action) {', from);
  for (const lang of ["en-US", "de"]) {
    const chunks = [];
    const result = { authentication: { active: false, run: { action: "auth-rotate", state: "completed", processed: 2, total: 2 }, latestResult: {
      summary: { updated: 0, verified: 0, planned: 1, skipped: 1, failed: 0 }, results: [
        { device: { id: "device-1" }, outcome: "skipped-unchanged", before: "enabled", after: "enabled", notices: ["AUTH_PASSWORD_UNCHANGED"] },
        { device: { id: "device-2" }, outcome: "planned", before: "enabled", after: "unknown", notices: ["AUTH_PASSWORD_CONFIG_MATCH"] }
      ] } } };
    const fake = (key) => ({
      text(value) { if (arguments.length) chunks.push(String(value)); return this; },
      empty() { return this; },
      appendTo() { return this; }
    });
    fake.ajax = () => ({ done(fn) { fn(result); return this; }, fail() { return this; } });
    const context = {
      $: fake, german: () => lang === "de", securityStatusTextSelected: () => false, timestampText: (_n, date) => date,
      label: (_node, key, english, deutsch) => key.split(".").reduce((value, field) => value && value[field], locale(lang)) || (lang === "de" ? deutsch : english)
    };
    vm.runInNewContext(html.slice(from, to) + '\nthis.refresh = refreshSecurityStatus;', context);
    context.refresh({ id: "maintenance" });
    assert.ok(chunks.some((chunk) => chunk.includes(locale(lang).security.notices.AUTH_PASSWORD_UNCHANGED)));
    assert.ok(chunks.some((chunk) => chunk.includes(locale(lang).security.notices.AUTH_PASSWORD_CONFIG_MATCH)));
    assert.ok(chunks.some((chunk) => chunk.includes(locale(lang).security.outcomes["skipped-unchanged"])));
    assert.doesNotMatch(chunks.join(" "), /fixture-new|fixture-old|ha1|password=|sha256/);
  }
});
test("a status poll does not replace selected text during copying", () => {
  const from = html.indexOf('    function refreshSecurityStatus(node) {');
  const to = html.indexOf('    function securityNeedsPassword(action) {', from);
  let requests = 0;
  const context = {
    securityStatusTextSelected: () => true,
    $: Object.assign(() => ({}), { ajax: () => { requests++; return {}; } })
  };
  vm.runInNewContext(html.slice(from, to) + "\nthis.refresh = refreshSecurityStatus;", context);
  context.refresh({ id: "maintenance" });
  assert.equal(requests, 0);
});
test("persistent state README instructions identify runtime settings rather than Shelly Admin", () => {
  for (const name of ["README.md", "README.de.md"]) {
    const text = fs.readFileSync(path.join(root, name), "utf8");
    const section = text.split(/### 3\./)[1].split(/### 4\./)[0];
    for (const token of ["settings.js", "contextStorage", "module.exports", "~/.node-red/settings.js", "localfilesystem", "file", "Node-RED"]) assert.ok(section.includes(token), `${name}: ${token}`);
  }
});
test("password policy is shared, distinguishes hard compatibility checks from quality advice", () => {
  const { validateDeviceAuthPassword, passwordQuality } = require("../lib/device-auth-password-policy");
  for (const [value, code] of [
    ["", "ERR_AUTH_PASSWORD_REQUIRED"], ["short", "ERR_AUTH_PASSWORD_LENGTH"],
    ["A".repeat(129), "ERR_AUTH_PASSWORD_LENGTH"], ["Abcdefg1\n", "ERR_AUTH_PASSWORD_ENCODING"],
    ["pässwortABC123", "ERR_AUTH_PASSWORD_ENCODING"], ["password1234", "ERR_AUTH_PASSWORD_WEAK"],
    ["AaAaAaAa", "ERR_AUTH_PASSWORD_WEAK"], ["qwerty123", "ERR_AUTH_PASSWORD_WEAK"]
  ]) {
    assert.equal(validateDeviceAuthPassword(value).code, code);
    const ui = editor("en-US");
    assert.ok(ui.securityPasswordCompatibility(value));
  }
  for (const value of ["Long Camel Words Floating Cloud", "supercalifragilisticexpialidocious", "Pr0tected$2026!", "Aa1!bcdefghijklm", "8charsA!"]) {
    assert.equal(validateDeviceAuthPassword(value).ok, true, "unexpected rejection");
    const ui = editor(); assert.equal(ui.securityPasswordCompatibility(value), null);
  }
  assert.equal(passwordQuality("supercalifragilisticexpialidocious").advice, "long-passphrase");
  assert.equal(passwordQuality("8charsA!").advice, "strengthen");
});
