# Importable examples

**English (default)** · [Deutsch](README.de.md)

Every JSON file is a complete Node-RED flow. Start with **one** example, understand its output, and only then add the next. Importing several complete flows at once can create duplicate config nodes, schedules, dashboard pages, and Link nodes.

## Before importing anything

1. Back up the Node-RED user directory or Docker `/data` volume.
2. Configure a `localfilesystem` Context store in `settings.js` and restart Node-RED.
3. Confirm the Node-RED host can reach the Shelly network.
4. Decide the exact authorized target, for example `192.0.2.0/24`.
5. Keep all real maintenance actions disabled while learning the flows.

Import path: **Menu → Import → select the JSON file → Import**. Open every imported config node before pressing **Deploy**.

## Which flow should I use?

| Flow | Start here when… | Changes devices? |
|---|---|---|
| `00-first-time-user.json` | this is your first installation | No, with the numbered default steps |
| `01-discovery-monitor.json` | you want a compact read-only scanner/monitor | No |
| `02-safe-maintenance.json` | you understand discovery and need guarded maintenance | Only after explicit dry-run/confirmation changes |
| `03-complete-operations-en.json` | you want the complete English operational example | Some paths can; real paths are gated |
| `04-kompletter-betrieb-de.json` | you want the equivalent German operational example | Some paths can; real paths are gated |
| `05-notify-routing.json` | you want to route only `notify === true` observations | No |
| `06-fleet-dashboard-flowfuse.json` | you want the standalone fleet dashboard with the 1.0.6 alert-cache recovery | Relay controls and maintenance buttons can change devices |
| `07-safe-change-pipeline.json` | you need backup, restore preview, snapshots, and drift | Backup can reboot; restore remains preview-only |
| `08-dashboard-safe-change-tls.json` | you want the complete 1.0.6 dashboard with authenticated channel requests, detailed TLS diagnostics, Safe Change, optional certificate preparation/deployment, and corrected alert lifecycles | Yes, but switching, issuance and destructive paths require explicit gates |

The 1.0.6 Dashboard replaces the generic HTTP Request node with **Shelly HTTP (authenticated)**. It automatically uses the sole deployed `shelly-admin-config`; when several configurations exist, open that request node and select the intended configuration before deployment.

The 1.0.6 Dashboard also builds a device web link conservatively: HTTPS is used only for a currently verified TLS state and a certificate-SAN-matching DNS name or IP; all other cases use the inventory IP over HTTP.

The 1.0.6 examples also correct the persistent Dashboard alert cache. They retain active `opened`, `updated`, and `present` observations, remove `cleared` and `suppressed` observations, and reconcile a stale `availability` alert only after a clean, structurally complete `shelly-admin.monitor-result/2` snapshot explicitly proves that device reachable. A normal poll may legitimately report `processed: 0` and `total: 0`; completeness is then established by the full `devices` list plus consistent `devices`, `reachable`, and `unreachable` summary counters. Devices absent from that snapshot remain stored, so a reserve or temporarily removed device is not deleted or silently marked online.

## First successful run

### Step 1 — import `00-first-time-user.json`

Open the Shelly Admin config node and set:

- **Targets:** replace `192.0.2.0/24` with your authorized range;
- **Context store:** select the file-backed store;
- **Credentials:** use the credential fields, never Function/Inject nodes;
- **Firmware policy:** keep Stable-only;
- **Scheduled reboots:** keep disabled.

Deploy, then use the numbered Inject nodes:

1. **Full scan** — expected output is an inventory containing discovered devices.
2. **Monitor once** — expected output is current health; missing measurements are reported as unavailable, not zero.
3. **Firmware check** — expected output lists availability but performs no update.

If no device appears, check target range, routing/firewall, local API access, and credentials. Discovery is local and does not use the Shelly cloud.

### Step 2 — inspect errors before continuing

Connect or open the supplied Debug nodes. Fix authentication, timeout, and reachability errors first. Do not compensate by widening the scan range or enabling `allowAll:true`.

### Step 3 — add safe changes

Import `07-safe-change-pipeline.json` only after the read-only flow works:

1. Copy an exact discovered device ID into the example.
2. Run the backup plan first.
3. Keep `dryRun:true` until the plan is correct.
4. A real backup uses `dryRun:false` and `confirm:true`; it can reboot the device.
5. Copy the returned `backup.id` into the restore-preview message. `restore-plan` never uploads an archive.

## Dashboard 1.0.6 walkthrough

### Prerequisite

Install FlowFuse Dashboard 2.0 in the Node-RED user directory:

```bash
cd ~/.node-red
npm install @flowfuse/node-red-dashboard
```

Restart Node-RED before importing the dashboard flow.

### Import and connect `08-dashboard-safe-change-tls.json`

The example contains the dashboard pages and named Link nodes. Connect your existing Shelly Admin outputs as follows:

| Source output | Dashboard Link node |
|---|---|
| Discovery inventory | `Dashboard Inventar` |
| Discovery events | `Dashboard Ereignisse` |
| Monitor health | `Dashboard Health` |
| Monitor alerts | `Dashboard Hinweise` |
| Maintenance progress | `Dashboard Wartung Fortschritt` |
| Maintenance result | `Dashboard Wartung Ergebnis` |
| Any structured error path | `Dashboard Fehler` |

Connect dashboard command Link outputs back to the matching deployed nodes:

- `Befehl an Discovery` → Discovery input;
- `Befehl an Monitor` → Monitor input;
- `Befehl an Maintenance` → Maintenance input.

Do not replace the existing shared config node. Keep its ID and all `admin` references.

### What the HTTPS labels mean

The device cards and overview tile use the latest recorded Safe Change/TLS evidence:

- **HTTPS verified** — latest evidence passed CA, SAN, fingerprint, and identity checks;
- **HTTPS not verified** — capable/checked but no complete verified result;
- **HTTPS unsupported** — capability evidence says deployment is unavailable;
- **HTTPS error** — DNS gate, deployment, or verification failed;
- **HTTPS unchecked** — no TLS result is recorded yet.

Open a card for certificate expiry, CA trust, SANs, fingerprint, capability reason, missing RPC methods, inventory/device name, technical ID, generation, firmware, inventory IP, generated DNS name, resolved DNS addresses, exact reason code, explanation, and next action. Fleet counters are clickable filters that immediately list affected devices; DNS mismatch rows explicitly compare DNS IP with inventory IP.

After importing a newer dashboard flow, remove or disable the older imported dashboard nodes/pages to avoid duplicate UIs. Updating the npm package alone cannot modify an already imported flow.

## Optional custom CA and TLS operations

Ordinary HTTP operation does not require a CA. Leave certificate automation disabled unless you intentionally want private HTTPS certificates.

For the optional setup, follow [Optional custom CA](../docs/OPTIONAL-CUSTOM-CA.md) ([Deutsch](../docs/OPTIONAL-CUSTOM-CA.de.md)). Complete one read-only Canary plan and one supervised Canary deployment before a fleet operation.

Read-only fleet check:

```json
{"action":"tls-plan","allowAll":true,"dryRun":true,"failFast":false}
```

Preferred first fleet rollout:

```json
{"action":"tls-deploy","allowAll":true,"deploymentMode":"missing-only","dryRun":false,"confirm":true,"failFast":false}
```

In 1.0.2 the same action prepares a certificate for manual upload when a Gen2+ device lacks the automatic upload RPCs. Gen1 and DNS-gated devices remain blocked. Prepare-only mode is:

```json
{"action":"tls-prepare","allowAll":true,"dryRun":false,"confirm":true,"failFast":false}
```

Preparation changes no device and causes no reboot. The private key remains on the PKI host and must be exported deliberately with the documented root-only helper.

`force` reissues every eligible device certificate. Use it only for a planned rotation. Device work remains strictly sequential.

## Mixed credentials

Store profile secrets in the config node's credential field:

```json
{"garage":{"username":"admin","password":"secret","protocol":"https","tls":{"rejectUnauthorized":true}}}
```

Map device ID/IP to the profile in the non-secret field:

```json
{"shellyplus1pm-aabbcc":"garage","192.0.2.55":"garage"}
```

Do not export real secrets with a flow.

## Real maintenance safety checklist

Before any update, reboot, backup, or certificate deployment:

- [ ] Exact devices are selected.
- [ ] Dry-run/plan output is reviewed.
- [ ] Stable power and network are available.
- [ ] Current Node-RED and device backups exist.
- [ ] A physical recovery procedure is known.
- [ ] The maintenance window is supervised.
- [ ] `confirm:true` is set only for the intended run.
- [ ] Final result includes every selected device or explicit `not-processed` records.

## Troubleshooting imports

- **Unknown dashboard node:** install `@flowfuse/node-red-dashboard`, restart Node-RED, and import again.
- **Duplicate config nodes:** keep the one already referenced by your flows and point imported operational nodes to it.
- **No persistent inventory after restart:** select the configured file Context store.
- **Only one device changes:** inspect the Maintenance result/progress and verify `allowAll:true`, the deployment mode, and final per-device outcomes.
- **HTTPS card remains unchecked:** run the read-only TLS plan/recheck; a package update cannot create TLS evidence by itself.
- **Card shows unsupported:** inspect firmware and the exact missing RPC methods; generation alone is not enough.
