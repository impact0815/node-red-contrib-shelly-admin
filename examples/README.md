- `10-device-auth-audit-1.0.8.json`: safe, read-only local device authentication audit example; passwords never in flow data. See `docs/DEVICE-AUTH-1.0.8.md`.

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
| `06-fleet-dashboard-flowfuse.json` | you want the **basic** standalone fleet dashboard (no backup/configuration center, no TLS management, no acknowledgement buttons – use 08 for these) | Relay controls and maintenance buttons can change devices |
| `07-safe-change-pipeline.json` | you need backup, restore preview, snapshots, and drift | Backup can reboot; restore remains preview-only |
| `08-dashboard-safe-change-tls.json` | you want the complete dashboard (from 1.1.0 with the **Stored backups** overview) with authenticated channel requests, detailed TLS diagnostics, Safe Change, optional certificate preparation/deployment, and corrected alert lifecycles | Yes, but switching, issuance and destructive paths require explicit gates |
| `09-category-management-1.0.7.json` | you want a commented, read-only example of the 1.0.7 category model and settings-only copy | No |
| `10-device-auth-audit-1.1.0.json` | you want a read-only device-authentication audit and the guarded Security actions as messages | Only `auth-audit`/`auth-verify` are read-only; changes need confirmation |
| `11-security-message-api-1.1.0.json` | you want the secret-free message API for Security actions | Dry-run by default; live actions need confirmation |
| `12-mqtt-standardization-1.1.0.json` | you want the commented MQTT administration walkthrough (disabled, documentation only) | No – MQTT is operated in the config node; see [MQTT guide](../docs/MQTT-1.1.0.md) |

The 1.0.7 Dashboard replaces the generic HTTP Request node with **Shelly HTTP (authenticated)**. It automatically uses the sole deployed `shelly-admin-config`; when several configurations exist, open that request node and select the intended configuration before deployment.

The 1.0.7 Dashboard also builds a device web link conservatively: HTTPS is used only for a currently verified TLS state and a certificate-SAN-matching DNS name or IP; all other cases use the inventory IP over HTTP.

The 1.0.7 examples also correct the persistent Dashboard alert cache. They retain active `opened`, `updated`, and `present` observations, remove `cleared` and `suppressed` observations, and reconcile a stale `availability` alert only after a clean, structurally complete `shelly-admin.monitor-result/2` snapshot explicitly proves that device reachable. A normal poll may legitimately report `processed: 0` and `total: 0`; completeness is then established by the full `devices` list plus consistent `devices`, `reachable`, and `unreachable` summary counters. Devices absent from that snapshot remain stored, so a reserve or temporarily removed device is not deleted or silently marked online.

Both Dashboard examples prefer the optional Node-RED-local `displayName` while retaining the Shelly-reported `name`. They show `room`, include local names, rooms, and category names in search, and add **Room** as a card-grouping option. Configure those fields in the shared config node under **Categories & Devices** and deploy before refreshing the Dashboard.

### Category-management example

`09-category-management-1.0.7.json` contains a shared config node with the four stable migrated IDs plus one synthetic **Outdoor devices** category. Its policy values demonstrate a settings-only copy of **Poor connection**. The example deliberately has no credentials and no device assignments. Open the Discovery node, edit its shared config, then use **Categories & Devices → Category configuration**. Read the three Comment nodes before saving or deleting a category.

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

## Dashboard 1.0.7 walkthrough

### Prerequisite

Install FlowFuse Dashboard 2.0 in the Node-RED user directory:

```bash
cd ~/.node-red
npm install @flowfuse/node-red-dashboard
```

Restart Node-RED before importing the dashboard flow.

### Coming from example 06

Example 06 and 08 share the same node names, Link nodes and flow-context keys (`shellyDash`), so 08 is a functional superset of 06. Switching keeps the collected device data.

1. Export the current dashboard tab as a backup (**Export → Current flow**).
2. Note your own additions to the tab (extra nodes or changed functions); **Replace** overwrites example nodes, but nodes you added yourself stay.
3. Import `08-dashboard-safe-change-tls.json`. If Node-RED reports existing nodes, choose **Replace** only when the node IDs match; otherwise delete the old 06 tab first, so that two dashboards never run in parallel.
4. Reconnect the Link nodes as listed below, including `Befehl an Monitor` (acknowledgements) and `Befehl an Maintenance` (backup overview), and deploy.
5. Check that the **Backup & configuration center** card appears and *Stored backups* loads.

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

**Updating an existing dashboard:** import the new file and choose **Replace** for existing nodes. Node IDs and Link names stay unchanged between versions, so the Link connections above remain intact – only newly added Link nodes would have to be connected (none in 1.1.0).

**Automatic TLS check (1.1.0):** inject *TLS-Status prüfen (Start + täglich 03:30)* starts the read-only TLS check 2 minutes after start and daily at 03:30. If another maintenance run is active, it is rejected and repeated at the next scheduled time.

Screenshots of every card: [Dashboard example 08 – guided tour](../docs/DASHBOARD-1.1.0.md).

### "Stored backups" overview (1.1.0 and later)

The card shows which devices have a current, outdated or no backup yet and lists the selected device's backups – including imported ones. It uses the read-only maintenance action `backup-list` and needs **no unlock**.

- It loads at start (inject *Sicherungsübersicht laden (Start + alle 15 min)*), every 15 minutes, right after a real backup and via **Refresh**.
- If the card keeps showing "No overview loaded yet", `Befehl an Maintenance` is not connected to a Maintenance node of 1.1.0 or later.
- Downloading, key export and importing backup files are intentionally **not** in the dashboard but in the Node-RED editor (Shelly Admin configuration → **Backups** tab), where the Node-RED login protects them. Guide: [off-site backups](../docs/BACKUP-OFFLINE-1.1.0.md).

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

## 1.0.7 Dashboard Critical safeguard

The optional per-category **Mark as critical** checkbox in the shared Shelly Admin config is independent of category names. Enable it to display the Crit shield and require two-step switching, including server-side enforcement. Migration keeps protection on the original stable `critical` ID even when renamed; a newly named “Critical” category is not automatically protected. Existing Dashboard installations must import the updated `08-dashboard-safe-change-tls.json` flow (replace, do not run a duplicate tab) to receive the flag. No devices are renamed or reconfigured by this change.

## Category editor workflow

1. In the shared Config node open **Categories & Devices**, and select a category with **Select category**.
2. Change the name or Dashboard Critical checkbox; the heading **Category policies: [category]** names the policy being edited.
3. In **Add, reorder or delete categories**, enter a name, choose **General defaults** or an existing category, and click **Add category**. The new category is selected immediately.
4. Move the selection with **Move up / Move down**. For a category with devices, **Delete category** reveals the transfer target; choose it and confirm the operation.
5. Save and Deploy; refresh the imported Dashboard to see the Crit shield and enforced two-step switching. Device IDs, floors, rooms and names are unchanged.
