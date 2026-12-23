"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { buildFindings } = require("../lib/findings");
const finding = (id, lifecycle = "opened") => ({ id: `finding-${id}`, kind: "availability", category: "recovery", severity: "warning", lifecycle, device: { id, name: id }, observation: { state: "offline" } });
test("incremental findings retain omitted devices and clear only observed devices", () => {
  const initial = buildFindings([finding("a"), finding("b")]);
  assert.equal(initial.findings.length, 2);
  const partial = buildFindings([], Date.now(), initial, new Set(["a"]));
  assert.deepEqual(partial.findings.map((x) => x.device.id), ["b"]);
  const noTick = buildFindings([], Date.now(), initial, new Set());
  assert.equal(noTick.findings.length, 2);
  const updated = buildFindings([finding("a")], Date.now(), initial, new Set(["a"]));
  assert.equal(updated.findings.length, 2);
});
