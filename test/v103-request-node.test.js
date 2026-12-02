"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { resolveAdminNode } = require("../nodes/shelly-admin-request");

test("request node selects the only deployed configuration when no explicit reference exists", () => {
  const instance = { runtime: {} };
  const RED = {
    nodes: {
      eachNode(callback) {
        callback({ id: "cfg", type: "shelly-admin-config" });
        callback({ id: "other", type: "inject" });
      },
      getNode(id) { return id === "cfg" ? instance : undefined; }
    }
  };
  assert.equal(resolveAdminNode(RED, ""), instance);
});

test("request node fails closed when automatic configuration selection is ambiguous", () => {
  const RED = {
    nodes: {
      eachNode(callback) {
        callback({ id: "cfg-a", type: "shelly-admin-config" });
        callback({ id: "cfg-b", type: "shelly-admin-config" });
      },
      getNode(id) { return { id }; }
    }
  };
  assert.equal(resolveAdminNode(RED, ""), undefined);
  assert.equal(resolveAdminNode(RED, "cfg-b").id, "cfg-b");
});
