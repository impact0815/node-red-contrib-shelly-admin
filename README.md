# @impact0815/node-red-contrib-shelly-admin

**English (default)** · [Deutsch](README.de.md)

Safety-first, local Shelly fleet administration for Node-RED: discovery, inventory, monitoring, guarded firmware maintenance, encrypted native backups, configuration drift, scheduled reboots, and optional HTTPS certificate automation. The package supports Shelly Gen1–Gen4 through the local Gen1 and Gen2+ HTTP APIs; it does not require the Shelly cloud or MQTT.

## What is new in 1.1.0

**MQTT administration for Gen1 and Gen2+** in the **MQTT Settings** tab of the configuration node:

- One fleet-wide MQTT standard (broker host/port, profile, topic syntax), optionally copied from an existing Node-RED `mqtt-broker` (host and port only), plus per-device overrides with visible origin.
- **Trusted brokers:** switching MQTT on or changing the broker is only possible towards `host:port` targets the operator approved locally. No broker address is shipped with the package; Node-RED brokers are never trusted automatically.
- Read-only comparison of actual and desired state per device, including broker connection, room and floor filters.
- Guarded write: prepared from deployed settings only, single-use and valid for 5 minutes, explicit confirmation, a **separate confirmation for broker changes** and for reboots, re-read before writing and verification afterwards. A disabled write button always shows its reason.
- Gen2–Gen4 via MQTT RPC; allowlisted Gen1 models via authenticated `/settings` (enable, server, MQTT ID). MQTT credentials, TLS and client certificates are never written.

**Monitoring:** findings of devices that were not polled in a run are kept; due-time stamps use the run start (devices were previously polled up to one interval late); idle scheduled runs no longer write the persisted state; the periodic scheduler cannot overlap or survive a redeploy.

**Off-site backups:** new **Backups** tab in the configuration node. Download backups as `.shellybackup` files, export the key protected by a passphrase, and bring files back – for example after a reinstallation – checked first and imported only after confirmation. Protected by the Node-RED login; no device is changed. New read-only maintenance action `backup-list`. **Backups for all devices** in one sequential run (Gen1, offline and critical devices are skipped; critical ones only with an extra confirmation), optionally keeping only the newest backups per device.

**Acknowledging warnings:** findings can be marked as **seen** (no global warning, the device turns green, the note stays in the device details) or **accepted** (the current occurrence disappears from all active views); a new occurrence or a higher severity is reported again, and the acknowledgement can be cleared. The state is stored centrally by the Monitor node and shared by the Monitor editor and Dashboard 08; acknowledged findings stay in history and safety checks. See [Message API](docs/MESSAGE-API.md#acknowledging-findings-110).

**Dashboard example 08:** buttons to acknowledge warnings in the alert list and device details; new **Stored backups** card (which devices have a current, outdated or no backup; imported backups can be chosen for the restore preview), plain step labels instead of internal numbers, translated action and phase names (for example "Firmware update" instead of `a_update`).

**Backups for all devices – progress:** a progress bar, the current device and step, counters, a rough remaining time and the state of every device; devices on firmware 1.x are reported as “backup requires firmware 2.x”.

**TLS fleet list:** Gen1 is shown as unsupported right away, other devices as “not checked yet” until the first result; a status line shows the last check; the read-only TLS check runs automatically after start and daily at 03:30. Without a CA it distinguishes “without HTTPS” and “HTTPS not verifiable”.

**Firmware summary:** new firmware for many devices produces **one** firmware summary instead of one warning per device. Choose how often it is flagged for notification – *every time*, *once a day* (default) or *once per new firmware*. Device cards keep the update badge but no longer turn orange only because of a stable update; *Seen* and *Accept* apply until a firmware is offered that was not offered before. See [Firmware notifications](docs/FIRMWARE-NOTIFICATIONS-1.1.0.md).

**Maintenance lock:** a TLS check or backup refused because another operation was running no longer leaves a phantom "maintenance run already active" behind (previously only a Node-RED restart helped). Dashboard 08 disables competing maintenance buttons while a run is active and explains a refused request in plain language.

**Language:** all dashboard cards follow one shared DE/EN switch; without a stored choice the browser language is used.

![Fleet overview of dashboard example 08](docs/images/fleet-overview-1.1.0.png)

Guided tour with screenshots: [Dashboard example 08](docs/DASHBOARD-1.1.0.md) · Details: [off-site backups](docs/BACKUP-OFFLINE-1.1.0.md)

Details: [MQTT operator guide](docs/MQTT-1.1.0.md) · [release notes](docs/releases/RELEASE-NOTES-1.1.0.md) · [upgrade guide](docs/UPGRADING.md). After installing a new package version, **restart Node-RED** so the new runtime is loaded.

### Security tab (device authentication, since 1.0.8)

**First time using the “Security” / “Secret” tab?** Follow the [beginner-friendly, step-by-step Security tab guide (English, default)](docs/SECURITY-TAB-BEGINNER-1.0.8.md) or [German guide](docs/SECURITY-TAB-BEGINNER-1.0.8.de.md). It includes a safe one-device walkthrough, action descriptions, password confirmation, dry-run, HTTPS/HTTP risks, credential recovery, and troubleshooting. The Maintenance node supports `auth-audit`, `auth-set`, `auth-set-default`, `auth-rotate`, double-confirmed `auth-remove`, and read-only `auth-verify`. In the Security editor, a new password is entered and confirmed once for an HTTPS-only, authorized one-time operation; no save/deploy cycle is required. Message API actions instead use the separately saved/deployed encrypted Maintenance credential and never accept plaintext passwords in messages. Dry-run is the default. See also [device authentication and safety](docs/DEVICE-AUTH-1.0.8.md).

## A practical control center for Shelly users

Shelly Admin turns Node-RED into a local operations console for a mixed Shelly installation. Instead of opening devices one by one, you can discover the fleet, see what is healthy or needs attention, compare firmware, inspect switch and measurement data, and run carefully gated maintenance workflows from one place.

### Useful things you can do

- **Find and organize local devices:** scan authorized networks, build a persistent inventory, retain friendly device names, and distinguish Gen1 through Gen4 devices, models, profiles, firmware, IP addresses, reachability, and capabilities.
- **See fleet health at a glance:** poll devices locally and track latency, Wi-Fi signal where available, memory/filesystem evidence, temperature, power, voltage, current, energy, uptime, restart evidence, firmware availability, and structured observations.
- **Use the supplied fleet Dashboard:** get searchable/sortable device cards and tables, channel states, measurements, findings, firmware status, HTTPS status, detail views, clickable diagnostic counters, and guarded device actions through the optional FlowFuse Dashboard example.
- **Spot changes and unusual behavior:** keep bounded history, conservative baselines, anomaly/trend evidence, peer comparisons, offline/recovery transitions, unexpected restart evidence, and human-readable findings without claiming to predict failures.
- **Handle firmware maintenance more safely:** check stable or beta availability, preview eligible targets with dry-run, require explicit confirmation for real updates, serialize risky work, expose progress, and reconcile device state after reconnect.
- **Back up supported devices:** create encrypted native backups, keep archive and encryption key separate, verify checksums and retention metadata, and inspect a restore plan before any recovery work. Restore execution intentionally remains preview-only.
- **Track configuration drift:** capture redacted canonical snapshots, compare desired/current state, set baselines, and follow open/present/cleared drift findings without putting credentials into browser-facing data.
- **Organize policy by category:** keep the four compatible defaults, rename or reorder them, add up to six more, copy policy settings, and safely reassign devices when deleting an occupied category.
- **Automate planned care:** apply per-device and per-category policies, maintenance windows, scheduled reboots, firmware-check intervals, history retention, and carefully opt-in temperature actions.
- **Work with authenticated and mixed fleets:** reuse the configuration node's default or per-device credential profiles with Digest/Basic authentication, protocol/TLS settings, retries, timeouts, and request serialization.
- **Optionally bring your own CA:** plan, prepare, deploy, renew, and verify Shelly HTTPS server certificates with DNS, SAN, CA, fingerprint, capability, backup, reboot, and post-deployment identity gates—while keeping the CA private key outside Node-RED.
- **Stay local:** normal discovery, monitoring, Dashboard requests, and maintenance use the devices' local APIs; Shelly Cloud and MQTT are not required.

The package includes beginner, read-only monitoring, guarded maintenance, notification routing, safe-change, and full Dashboard example flows. Start with the read-only beginner flow and add only the workflows you actually need.

> **Safety first:** this project can perform real administrative operations. Write actions are deliberately gated, but firmware updates, backups, reboots, switching, configuration work, and certificate deployment can still interrupt devices or connectivity. Review dry-runs, start with one non-critical recoverable device, keep current backups and a tested recovery path, and read the full [Safety and disclaimer](#safety-and-disclaimer) section before enabling mutations.

## What is new in 1.0.7

- Adds central category management to the existing Shelly Admin config node: rename, create, reorder, and delete categories with a maximum of 10.
- Preserves the four 1.0.6 category IDs, existing device assignments, config-node IDs, `admin` references, per-device overrides, inventory, history, and runtime state through automatic migration.
- Creates a category from general defaults or copies the settings of an existing category. Assignments, IDs, names, per-device data, history, and runtime status are never copied.
- Requires an explicit target before deleting an occupied category and moves assigned devices without changing device IDs or per-device overrides.
- Stores one user-defined name per category rather than separate language-specific names.
- Adds optional per-device local display names and room assignments in Node-RED. The Shelly-reported name is retained unchanged, while `displayName` and `room` are available to inventory, monitoring, maintenance, findings, and Dashboard consumers.
- Updates both supplied Dashboard flows to show and search local display names, show room assignments, and group cards by room.
- Adds bilingual documentation, a commented importable example, regression coverage, and the mandatory source/package/distribution secret and privacy gate.

## Quick start for first-time users

### 1. Check the prerequisites

You need:

- Node.js 18 or later (18 is supported for 1.0.x compatibility but is end-of-life; Node.js 20 or newer is recommended);
- Node-RED 3.1 or later;
- network access from Node-RED to the Shelly devices;
- credentials for the devices, if authentication is enabled; and
- authorization to scan the target network.

FlowFuse Dashboard is only needed for the optional dashboard example:

```bash
cd ~/.node-red
npm install @flowfuse/node-red-dashboard
```

### 2. Install the package

Published package:

```bash
cd ~/.node-red
npm install @impact0815/node-red-contrib-shelly-admin@1.0.9
```

Supplied release archive:

```bash
cd ~/.node-red
npm install /path/to/impact0815-node-red-contrib-shelly-admin-1.0.9.tgz
```

Restart Node-RED after installation.

### 3. Make state persistent

This is a change to **Node-RED's own runtime configuration**, **not a Shelly Admin setting**. Edit the `settings.js` used by the Node-RED process: normally `~/.node-red/settings.js` for a standard user-directory installation (for example `/home/<user>/.node-red/settings.js`); Docker, add-ons and custom `--userDir` installations may use another path. Check the Node-RED startup log for the effective **Settings file** path before editing. Do not edit Shelly Admin package files or the Shelly Admin config node to define a Context store.

In that Node-RED `settings.js` file, add or adapt the top-level `contextStorage` property **inside `module.exports = { ... }`** (merge with any existing configuration rather than defining it twice):

```js
contextStorage: {
  default: "memoryOnly",
  memoryOnly: { module: "memory" },
  file: { module: "localfilesystem", config: { flushInterval: 30 } }
}
```

Save `settings.js` and **restart the Node-RED runtime** (not merely Deploy flows) to load the modified `contextStorage` configuration. Then open the Shelly Admin config node, select the newly available **`file` persistent Context store**, and Deploy the flows. The name `file` must exactly match the named store in `settings.js`; only the data stored in that file-backed store survives Node-RED restarts. A previously memory-only store is not automatically migrated. The local filesystem store flushes periodically, so keep a regular backup and avoid hard power loss during writes.

### 4. Import the beginner flow

1. Open **Menu → Import** in Node-RED.
2. Import [`examples/00-first-time-user.json`](examples/00-first-time-user.json).
3. Open the `shelly-admin-config` node **before deploying**.
4. Replace the example target `192.0.2.0/24` with an authorized network.
5. Enter credentials in the config node. Never put passwords in Function nodes, Inject nodes, or `msg` objects.
6. Select the file-backed Context store.
7. Deploy.

### 5. Run the safe read-only checks

Run the numbered Inject nodes in order:

1. **Full scan** — finds devices and builds the inventory.
2. **Monitor once** — reads current health and measurements.
3. **Firmware check** — checks availability but installs nothing.

Confirm device names, models, IP addresses, generation, firmware, and reachability before enabling schedules or importing maintenance examples.

### 6. Back up before changing devices

Use [`examples/07-safe-change-pipeline.json`](examples/07-safe-change-pipeline.json). Start with the backup plan and keep `dryRun:true`. A real backup can reboot the device and requires `confirm:true`. Native backup is only available when the device advertises the required firmware 2.2 backup methods.

## Dashboard and HTTPS status

Import [`examples/08-dashboard-safe-change-tls.json`](examples/08-dashboard-safe-change-tls.json) after installing FlowFuse Dashboard 2.0. It expects the Discovery, Monitor, and Maintenance outputs to be connected through the named Link nodes documented in [the examples guide](examples/README.md).

Each device card displays one of these HTTPS states:

| Card state | Meaning | Recommended action |
|---|---|---|
| **HTTPS verified** | CA, hostname/SAN, fingerprint, and device identity passed the latest recorded check | Monitor expiry |
| **HTTPS not verified** | The device is capable or was checked, but a fully verified HTTPS result is not recorded | Run the read-only TLS check |
| **HTTPS unsupported** | Capability evidence says the device cannot currently accept a server certificate | Keep HTTP, update supported firmware, or replace the device |
| **HTTPS error** | DNS gate, deployment, or post-deployment verification failed | Open device details and resolve the recorded error |
| **HTTPS unchecked** | No TLS capability/status result has been recorded yet | Run the read-only fleet recheck |

Gen2+ devices that cannot use automatic upload can additionally show **Certificate prepared**. The matching certificate and key remain on the PKI host until an administrator deliberately exports them for manual upload. Gen1 never receives a prepared certificate.

The detail view retains certificate expiry, CA trust, SANs, fingerprint, device identity, capability reason, missing RPC methods, and the next action. It also shows the inventory/device name, technical ID, generation, firmware, inventory IP, generated DNS name, resolved DNS addresses, exact reason code, and a bilingual explanation. Fleet counters are clickable filters that reveal the affected devices. DNS mismatches explicitly compare DNS IP with inventory IP.

> **Important:** “Unsupported” is evidence-based. Gen1 is unsupported. Gen2+ is supported only when both `Shelly.PutHTTPServerCert` and `Shelly.PutHTTPServerKey` are actually advertised and known firmware is not below 2.0.0.

## Safe operation rules

- Use `dryRun:true` until the selected devices and plan are correct.
- Real update, reboot, backup, and certificate operations require explicit confirmation.
- Fleet certificate changes additionally require `allowAll:true` and are always sequential (`maxSimultaneouslyUnavailable:1`).
- `missing-only` skips verified devices, deploys to upload-capable devices, and prepares Gen2+ certificates for manual upload when upload RPCs are unavailable.
- `tls-prepare` issues certificates for eligible Gen2+ devices without upload, reboot, or device change.
- `force` reissues and deploys to upload-capable devices; non-upload-capable Gen2+ devices receive prepared material for manual upload.
- With `failFast:false`, a per-device error is recorded and the next device is processed. With `failFast:true`, unstarted devices are explicitly marked `not-processed`.
- Test one non-critical, physically recoverable device before any fleet-wide operation.

## Optional: use your own CA

The package works over ordinary HTTP without a private CA. HTTPS certificate automation is optional and disabled by default.

If you want certificates issued by your own Easy-RSA CA, follow:

- [Optional custom-CA guide — English](docs/OPTIONAL-CUSTOM-CA.md)
- [Optionale Anleitung für eine eigene CA — Deutsch](docs/OPTIONAL-CUSTOM-CA.de.md)
- [TLS acceptance tests — German](docs/TLS-ABNAHMETESTS.de.md)

The CA private key must remain on the host. During initial certificate bootstrap, the device private key may be uploaded over HTTP when the device has no verified HTTPS endpoint; perform that operation only on an isolated trusted network and review the returned `keyTransport` field. Do not mount the PKI, Docker socket, or CA key into Node-RED. Node-RED communicates with the supplied allow-listed broker over a Unix socket and receives only the short-lived device certificate material needed for a confirmed operation.

## Upgrade from 1.0.6 or earlier

1. Back up the Node-RED user directory or Docker `/data` volume.
2. Install `1.0.7` and restart Node-RED.
3. Keep the existing `shelly-admin-config` node and its references; do not recreate or rewire it.
4. Open **Categories & Devices → Category configuration** and verify the four migrated category IDs/names and the existing assignments before saving.
5. Import the new `examples/08-dashboard-safe-change-tls.json` if you use the Dashboard. An npm package update cannot modify a flow that was already imported.
6. With multiple Shelly Admin configurations, select the intended configuration in **Shelly HTTP (authenticated)**; a sole deployed configuration is selected automatically.
7. Test a read-only channel-state request on one Gen1 and one Gen2+ device before any switch command.

## Nodes

| Node | Purpose | Outputs |
|---|---|---|
| `shelly-admin-config` | Credentials, transport, discovery, persistence, backups, desired state, history, TLS, and safety | Configuration node |
| `shelly-admin-discovery` | Full/incremental discovery and inventory validation | Inventory · events · errors |
| `shelly-admin-monitor` | Polling, history, observations, and temperature safety | Health · alerts · errors |
| `shelly-admin-maintenance` | Firmware, backup/restore planning, snapshots/drift, reboots, and optional certificates | Result · progress · errors |
| `shelly-admin-request` | Authenticated Dashboard status/configuration/switch requests using the shared credential resolver | Result or structured error |

## Message examples

Read-only full scan:

```json
{"action":"scan","mode":"full","targets":"192.0.2.0/24"}
```

Read-only TLS fleet check:

```json
{"action":"tls-plan","allowAll":true,"dryRun":true,"failFast":false}
```

Deploy only where verified HTTPS is missing:

```json
{"action":"tls-deploy","allowAll":true,"deploymentMode":"missing-only","dryRun":false,"confirm":true,"failFast":false}
```

Reissue for every eligible device:

```json
{"action":"tls-deploy","allowAll":true,"deploymentMode":"force","dryRun":false,"confirm":true,"failFast":false}
```

The complete contract is in [Message API](docs/MESSAGE-API.md) ([Deutsch](docs/MESSAGE-API.de.md)). For a guided first installation, see the [Beginner guide](docs/BEGINNER-GUIDE.md) ([Deutsch](docs/BEGINNER-GUIDE.de.md)); for upgrades, see [Upgrading](docs/UPGRADING.md) ([Deutsch](docs/UPGRADING.de.md)).

## Examples

Start with one flow, not all flows at once:

- [`00-first-time-user.json`](examples/00-first-time-user.json) — discovery, monitor, and read-only firmware check;
- [`01-discovery-monitor.json`](examples/01-discovery-monitor.json) — compact read-only starter;
- [`02-safe-maintenance.json`](examples/02-safe-maintenance.json) — guarded maintenance;
- [`03-complete-operations-en.json`](examples/03-complete-operations-en.json) — complete English operation flow;
- [`04-kompletter-betrieb-de.json`](examples/04-kompletter-betrieb-de.json) — equivalent German flow;
- [`07-safe-change-pipeline.json`](examples/07-safe-change-pipeline.json) — backup, restore preview, snapshot, and drift;
- [`08-dashboard-safe-change-tls.json`](examples/08-dashboard-safe-change-tls.json) — FlowFuse Dashboard, Safe Change, and optional TLS fleet operations.
- [`12-mqtt-standardization-1.1.0.json`](examples/12-mqtt-standardization-1.1.0.json) — MQTT administration walkthrough (documentation only; see the [MQTT guide](docs/MQTT-1.1.0.md)).

See [examples/README.md](examples/README.md) for prerequisites, wiring, safe first runs, and expected output.

## Safety and disclaimer

This project performs administrative operations on real Shelly devices, including configuration changes, firmware maintenance, backup creation and restore planning, reboots, optional TLS certificate deployment, and multi-device fleet operations. Restore execution is not implemented; the current restore feature is preview-only.

Although the project includes dry-run modes, capability checks, confirmation and backup gates, DNS validation, sequential rollout, post-operation verification, and other safeguards, administrative operations can still cause temporary device unavailability, configuration changes, failed updates, loss of connectivity, incomplete recovery, or other unexpected effects.

Before using write or fleet operations:

- review the dry-run, capability, DNS, and target-selection results;
- test changes on one non-critical, physically recoverable Canary device first;
- create and verify a current backup before relying on it;
- keep a tested recovery path and local access available;
- use sequential rollout and stop when verification evidence is incomplete; and
- keep private CA keys and device credentials out of Node-RED flows, messages, logs, dashboards, screenshots, support bundles, and public repositories.

The Easy-RSA/private-CA integration is **optional**, disabled by default, and intended only for users who understand their local PKI, certificate trust model, key protection, DNS, and device recovery process. The CA private key must remain outside Node-RED.

This software is provided without warranty. You are responsible for deciding whether an operation is appropriate for your devices and environment. **Use the software and its administrative functions at your own risk.** This is an unofficial community project and is not affiliated with or supported by Shelly/Allterco.

The complete legal and operational disclaimer is also available as [English](docs/DISCLAIMER.md) and [Deutsch](docs/DISCLAIMER.de.md).

Additional limits:

- Trend observations are not guaranteed failure predictions.
- The project does not replace manufacturer protection, smoke alarms, professional electrical work, inspection, or supervised maintenance.
- Automatic temperature shutdown remains off unless both explicit policy-action mode and an exact device policy enable it. Outputs are never automatically re-enabled.
- Configuration restore remains preview-only and is not firmware rollback.
- Hardware and firmware capabilities vary. The software fails closed when required methods are not proven.

## Documentation map

- [Dashboard example 08 – guided tour with screenshots](docs/DASHBOARD-1.1.0.md) · [Deutsch](docs/DASHBOARD-1.1.0.de.md)
- [Release notes 1.1.0](docs/releases/RELEASE-NOTES-1.1.0.md) · [Deutsch](docs/releases/RELEASE-NOTES-1.1.0.de.md)
- [Examples guide](examples/README.md) · [Deutsch](examples/README.de.md)
- [Category management](docs/CATEGORY-MANAGEMENT.md) · [Deutsch](docs/CATEGORY-MANAGEMENT.de.md)
- [Message API](docs/MESSAGE-API.md) · [Deutsch](docs/MESSAGE-API.de.md)
- [Optional custom CA](docs/OPTIONAL-CUSTOM-CA.md) · [Deutsch](docs/OPTIONAL-CUSTOM-CA.de.md)
- [Release operations](RELEASE.md)
- [Release notes 1.0.7](docs/releases/RELEASE-NOTES-1.0.7.md) · [Deutsch](docs/releases/RELEASE-NOTES-1.0.7.de.md)
- [Changelog](CHANGELOG.md)
- [Security policy](SECURITY.md)

## Development and verification

```bash
npm ci
npm run lint
npm test
npm run test:coverage
npm pack --dry-run
```

Build release artifacts with:

```bash
npm run release:build
```


## Optional floors and the updated Dashboard (introduced in 1.0.7)

The **Categories & Devices** editor now stores `floor` in the existing per-device `deviceSettings` map, alongside `displayName` and `room`. All three values are presentation-only and keyed by the unchanged Shelly ID; none is pushed to the Shelly device. Floor is optional, max. 80 characters. The input is an editable datalist with initial suggestions `KG`, `EG`, `OG`, `DG`, `Sonstige` and all previously used custom floors. No floor taxonomy or building administrator is required. A room name can occur on more than one floor. An empty floor means *Not assigned*. Legacy 1.0.6/earlier or 1.0.7 configs without a `floor` load with an empty floor, keeping original room, category, name, IP, credentials and device ID. Clearing a floor removes the floor assignment on the next inventory refresh, not the room or name.

The complete importable FlowFuse Dashboard 2 example, `examples/08-dashboard-safe-change-tls.json`, consumes `displayName`, `room`, `floor`, `categoryName` and unchanged `name`. It retains the previous TLS, safe-change, firmware, backup/restore planning, power, health and Findings components and guards. You can search the local name, original name, floor, room, model, category or IP; use independent floor/room/category/status filters; sort by name, floor, room, device category, status or numeric IP; and group cards by floor or by floor-qualified room (two bathrooms on separate floors remain distinct). The existing hardware-type, generation, firmware, power and other controls remain. Unassigned floors/rooms are shown as such and are filterable. The Node-RED Config, Monitor and Maintenance selectors show `Floor: ...`/`Etage: ...` only when set, followed by the room, while selection remains based on the stable ID.

For an existing Dashboard, **export and disable** the old tab before importing the replacement; avoid parallel copies. On the imported `Shelly HTTP (authenticated)` request node, choose your existing Shelly Admin configuration; credentials are not embedded in the example. Deploy then run a read-only inventory refresh and check that the assigned floor and room are visible. Node-RED and FlowFuse Dashboard must already be installed; `@flowfuse/node-red-dashboard` is declared in the flow's `global-config`. The full release set includes a ready-to-install npm TGZ and source/release ZIPs; previous packages are available from npm. For future releases run `npm run release:build`, including the status, source, pack and distribution privacy gates.

## 1.0.7 Dashboard Critical safeguard

The optional per-category **Mark as critical** checkbox in the shared Shelly Admin config is independent of category names. Enable it to display the Crit shield and require two-step switching, including server-side enforcement. Migration keeps protection on the original stable `critical` ID even when renamed; a newly named “Critical” category is not automatically protected. Existing Dashboard installations must import the updated `08-dashboard-safe-change-tls.json` flow (replace, do not run a duplicate tab) to receive the flag. No devices are renamed or reconfigured by this change.

The 1.0.7 category editor now has a single prominent selector, contextual policy heading, separate management actions and conditional device transfer. All persisted category fields keep their existing format; dashboard Critical is a per-category boolean.

1.0.8 includes a separate **Security** tab with Authentication overview, Password management and Execution & verification, plus read-only `auth-verify`. The [message API](docs/DEVICE-AUTH-MESSAGE-API-1.0.8.md) supports the same six actions; live mutations cannot bypass server-side confirmation.

For local device-auth password compatibility, the documented Shelly Gen1/Gen2+ API does not specify universal limits. Shelly Admin 1.0.8 applies a conservative operator-side policy and localized strength guidance; see [device-auth password policy](docs/DEVICE-AUTH-PASSWORD-POLICY-1.0.8.md).
