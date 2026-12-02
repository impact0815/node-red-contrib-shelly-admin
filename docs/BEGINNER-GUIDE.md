# Beginner guide

This guide starts with read-only operations. Do not enable maintenance, reboot, backup or TLS deployment until discovery and monitoring are correct.

## 1. Prerequisites

- Node.js 18 or later and Node-RED 3.1 or later
- Network access from Node-RED to the Shelly devices
- Authorization to scan the target network
- Device credentials if authentication is enabled
- FlowFuse Dashboard 2.x only if you want the optional Dashboard

Back up the Node-RED user directory or Docker `/data` volume before installation. Read the [disclaimer](DISCLAIMER.md).

## 2. Install

```bash
cd ~/.node-red
npm install @impact0815/node-red-contrib-shelly-admin@1.0.4
# Optional Dashboard dependency:
npm install @flowfuse/node-red-dashboard
```

Restart Node-RED.

## 3. Configure persistent state

Configure a file-backed Context store in `settings.js`:

```js
contextStorage: {
  default: "memoryOnly",
  memoryOnly: { module: "memory" },
  file: { module: "localfilesystem", config: { flushInterval: 30 } }
}
```

Restart Node-RED and select `file` in the Shelly Admin configuration node.

## 4. Import the starter flow

1. In Node-RED choose **Menu → Import**.
2. Import `examples/00-first-time-user.json`.
3. Open `shelly-admin-config` before deploying.
4. Replace the documentation subnet with an authorized network.
5. Enter credentials only in the configuration node credential fields.
6. Select the file-backed Context store and deploy.

## 5. Run read-only checks

Run the numbered Inject nodes in order: **Full scan**, **Monitor once**, then **Firmware check**. Confirm the expected devices, names, models, IPs, firmware and reachability. A firmware check does not install anything.

## 6. Optional Dashboard

Import `examples/08-dashboard-safe-change-tls.json` and connect the named Link nodes as described in `examples/README.md`. With multiple Shelly Admin configurations, select the intended one in **Shelly HTTP (authenticated)**.

Run a TLS fleet check before relying on device links. The link uses HTTPS only when TLS is currently verified and the chosen DNS name or IP is covered by the certificate SAN; otherwise it uses HTTP with the inventory IP.

## 7. Before any change

Use `examples/07-safe-change-pipeline.json`, keep `dryRun:true`, verify the exact target and test one non-critical device. Real device-changing operations require explicit confirmation. Keep backups and local recovery access.
