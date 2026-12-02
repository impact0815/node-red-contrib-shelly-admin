"use strict";

/**
 * Node-RED adapter for bounded authenticated Dashboard requests through the selected existing configuration node.
 */

const { dashboardRequestError, executeDashboardRequest } = require("../lib/dashboard-request");
const { safeNodeCall, settleNodeCallback, translate } = require("../lib/node-red");

module.exports = function registerShellyAdminRequest(RED) {
  function ShellyAdminRequestNode(config) {
    RED.nodes.createNode(this, config);
    const node = this;
    const text = (key, parameters, fallback) => translate(RED, node, key, parameters, fallback);
    node.admin = resolveAdminNode(RED, config.admin);

    async function execute(msg = {}) {
      if (!node.admin || !node.admin.runtime) {
        const error = Object.assign(new Error(text("shelly-admin-request.error.noConfig", {}, "Shelly Admin configuration is unavailable.")), { code: "ERR_CONFIG" });
        const output = dashboardRequestError(msg, error);
        safeNodeCall(node, "status", { fill: "red", shape: "ring", text: text("shelly-admin-request.status.error", {}, "Request failed") });
        safeNodeCall(node, "send", output);
        return output;
      }
      try {
        safeNodeCall(node, "status", { fill: "blue", shape: "dot", text: text("shelly-admin-request.status.requesting", {}, "Authenticated request") });
        const output = await executeDashboardRequest(node.admin.runtime, msg);
        safeNodeCall(node, "status", { fill: "green", shape: "dot", text: `${output.kind} · ${output.deviceId}` });
        safeNodeCall(node, "send", output);
        return output;
      } catch (error) {
        const output = dashboardRequestError(msg, error);
        const label = output.statusCode === 401
          ? text("shelly-admin-request.status.authError", {}, "Authentication failed")
          : text("shelly-admin-request.status.error", {}, "Request failed");
        safeNodeCall(node, "status", { fill: "red", shape: "ring", text: label });
        safeNodeCall(node, "send", output);
        return output;
      }
    }

    node.on("input", (msg, _send, done) => settleNodeCallback(node, () => execute(msg), done));
  }

  RED.nodes.registerType("shelly-admin-request", ShellyAdminRequestNode);
};

function resolveAdminNode(RED, configuredId) {
  if (configuredId) return RED.nodes.getNode(configuredId);
  if (!RED.nodes || typeof RED.nodes.eachNode !== "function") return undefined;
  const candidates = [];
  RED.nodes.eachNode((definition) => {
    if (definition && definition.type === "shelly-admin-config" && definition.id) {
      const instance = RED.nodes.getNode(definition.id);
      if (instance) candidates.push(instance);
    }
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

module.exports.resolveAdminNode = resolveAdminNode;