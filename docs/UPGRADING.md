# Upgrading to 1.0.6

## Before the upgrade

1. Export the current Node-RED flows, especially an imported Shelly Dashboard tab.
2. Stop write operations and wait for active maintenance to finish.
3. Back up the Node-RED user directory or Docker `/data` volume.
4. Record the current package version and confirm that a rollback copy is usable.

## Install

Published package:

```bash
cd ~/.node-red
npm install --omit=dev --no-audit --no-fund @impact0815/node-red-contrib-shelly-admin@1.0.6
```

Supplied TGZ:

```bash
cd ~/.node-red
npm install --omit=dev --no-audit --no-fund /path/to/impact0815-node-red-contrib-shelly-admin-1.0.6.tgz
```

Restart Node-RED. Keep the existing `shelly-admin-config` node and stored credentials; do not recreate node IDs or links.

## Dashboard replacement

An npm update does not change a Dashboard flow that was already imported. Back up and disable the previous Dashboard tab, then import `08-dashboard-safe-change-tls-1.0.6.json`. Avoid running old and new Dashboard copies in parallel. If several Shelly Admin configurations are deployed, open **Shelly HTTP (authenticated)** and select the correct configuration.

## Verify

1. Confirm that Node-RED starts without module or credential errors.
2. Run a read-only full/incremental scan and one complete monitor cycle.
3. Confirm that stale availability warnings disappear only for devices explicitly reported reachable. Devices absent from the monitor snapshot, including intentionally stored reserve devices, must remain stored and must not be marked online.
4. Test authenticated status/config reads on one Gen1 and one Gen2+ device.
5. Run a read-only TLS fleet check.
6. In the Dashboard, confirm that a currently verified device opens with HTTPS and a SAN-matching DNS name/IP.
7. Confirm that unverified, failed or SAN-mismatched TLS evidence opens the inventory IP with HTTP.
8. Test a non-critical switch only after the read-only checks pass.

## Rollback

Stop Node-RED, restore the saved user directory or `/data` volume, reinstall the previous package if needed, and restore the previous Dashboard export. Do not retain a 1.0.6 Dashboard copy alongside the restored older copy.
