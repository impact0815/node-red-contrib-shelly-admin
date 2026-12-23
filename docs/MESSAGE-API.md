# Message and action API — 0.6.1

The runtime accepts commands through a node input (`msg.action`) and through Start/Cancel controls in the deployed node's editor dialog. Both paths call the same action dispatcher and produce the same outputs. Unknown actions return `ERR_ACTION` and list the supported actions.

## Common lifecycle contract

Every run receives a unique `runId`. Result and progress messages expose:

```json
{
  "runId": "discovery-...",
  "operation": "discovery",
  "action": "scan",
  "state": "running",
  "phase": "scanning",
  "processed": 4,
  "total": 254,
  "unprocessed": 250,
  "lifecycle": {
    "schema": "shelly-admin.lifecycle/1",
    "state": "running",
    "startedAt": "...",
    "cancelRequestedAt": null,
    "completedAt": null
  }
}
```

States are `started`, `running`, `cancel-requested`, `cancelled`, `completed`, `completed-with-issues`, and `failed`. Phases are operation-specific. `status` is read-only. `cancel` is idempotent: it returns `accepted:false`, `state:"idle"`, and `reason:"no-active-run"` when nothing is running.

Cancellation uses `AbortController` from the node through runtime concurrency, HTTP requests, firmware checks, validation polling, and stagger waits. No new device work is started after cancellation. Completed device results are retained and persisted. A full discovery cancelled before completion does not advance the full-scan completion timestamp. A device-side update/reboot already accepted by the device cannot be rolled back; the final result identifies the current device and cancellation point.

All outputs preserve incoming message properties and add:

```json
{
  "topic": "shelly-admin/...",
  "payload": {},
  "shellyAdmin": {
    "schema": "...",
    "timestamp": "...",
    "runId": "...",
    "state": "..."
  }
}
```

Every device-specific observation/event in 0.6.0 contains:

```json
{
  "notify": true,
  "deviceClass": "critical",
  "device": {"id":"shellyplus1-aabbcc","name":"Kitchen","hostname":null,"ip":"192.0.2.20"}
}
```

`notify` is already resolved from device override → device class → general notification settings. External notification flows should filter with `item.notify === true` instead of reimplementing policy logic. `deviceClass` is one of `standard`, `critical`, `test`, or `poor-connection`. `device.name` is the name configured on the Shelly (or `null`); user-facing text falls back through hostname/device ID and IP.

## Discovery node

### Inputs

| `msg.action` | Effect |
|---|---|
| `start`, `scan` | Start a scan using `msg.mode` or the editor mode |
| `full` | Start a full scan |
| `incremental` | Validate known inventory addresses |
| `cancel` | Request cancellation of the active discovery run |
| `status` | Return the active-run snapshot without starting work |

Optional inputs: `msg.mode` (`initial`, `incremental`, `full`), `msg.targets` (temporary IP/range/CIDR list), `msg.allowScheduledFull`.

```json
{"action":"scan","mode":"full","targets":"192.0.2.0/24"}
```

### Outputs

1. `shelly-admin/inventory`: `shelly-admin.discovery-result/2`, full inventory, summary, run state and lifecycle.
2. `shelly-admin/discovery/progress`, `/events`, or `/lifecycle`: progress, changes and cancellation acknowledgements.
3. `shelly-admin/discovery/errors`: structured errors. Ordinary closed ports remain summarized in diagnostics.

A cancelled result includes `summary.processed`, `total`, `unprocessed`, and `cancelled:true`. Successful completed probes remain in inventory; unstarted addresses are not treated as unreachable.

`devices` is the persistent inventory and is intentionally not pruned by a Full scan. `foundDevices` is the subset actually found in this run. `summary.foundThisScan`, `notFoundThisScan`, and `inventoryNotScanned`, plus device `lastScan.status` (`found|not-found|not-scanned`), distinguish current evidence from stored state. `reachable` reflects the latest direct probe; `confirmedOffline` separately reflects the configured alert-confirmation threshold.

## Monitor node

### Inputs

| `msg.action` | Effect |
|---|---|
| `start`, `poll`, `check` | Poll inventory and evaluate observations |
| `cancel` | Cancel active network requests/analysis |
| `status` | Return active run and periodic state |
| `enable`, `disable` | Enable/disable this node's periodic timer until redeploy |
| `refresh-device` | Directly reload all data for `msg.device` |
| `wait-device` | Poll `msg.device` until reachable or timeout |
| `remove-device` | Remove `msg.device`; requires `msg.confirm:true` |
| `finding-acks` | Read the central acknowledgement state (read-only, no device contact) |
| `finding-ack` | Acknowledge `msg.findingId` with `msg.mode` = `seen`, `accepted` or `clear` (no device contact) |

Per-run overrides: `msg.automationMode` (`off`, `notify`, `actions`), `msg.firmwarePolicy` (`stable`, `allow-beta`, `disabled`), `msg.outputMode` (`current`, `transitions`, `current-and-transitions`).

Scheduled runs skip devices whose effective monitoring setting is disabled or whose per-device polling interval is not due. Manual starts still respect monitoring enablement but ignore the due time. Offline opens only after the effective consecutive-failure threshold. Earlier failures remain structured technical errors and persisted incident counts. Recovery is emitted only after the effective minimum confirmed-offline duration.

#### Acknowledging findings (1.1.0)

A warning that the operator has looked at can be acknowledged centrally. The state is stored in the persisted runtime state, so the Monitor editor and every connected dashboard show the same result, also after a restart.

| `msg.mode` | Effect |
|---|---|
| `seen` | No longer a warning: not counted, no global warning, the device is shown as OK. Dashboards keep the note in the device details. |
| `accepted` | The current occurrence is removed from all active views, including the device details. |

Both modes apply only to the **current episode** (`openedAt`) at the acknowledged severity. A **new episode** (the finding cleared and occurred again) or a **higher severity** (for example warning → critical) is reported as a normal warning again. Acknowledgements are dropped automatically when their finding disappears.
| `clear` | Removes the acknowledgement; the finding is active again. |

```json
{ "action": "finding-ack", "findingId": "<finding id>", "mode": "seen" }
```

Both actions answer on output 1 with `topic: "shelly-admin/monitor/finding-acks"` and payload `shelly-admin.finding-acknowledgements/1` (`suppressed`: IDs currently hidden, `acknowledgements`: mode, timestamp, severity, kind and device per ID). Incoming message fields are not echoed. Acknowledged findings remain in the history, in `findings` and in all safety logic; they are only excluded from active warning counts and headlines. The editor's **Current Findings** tab offers the same three buttons (`POST /shelly-admin/nodes/:id/action`, `shelly-admin.write`) and lists acknowledged findings separately; its headline then counts only active findings and appends “N acknowledged” (unfiltered counts: `allFindingsSummary`).

### Outputs

1. `shelly-admin/health`: `shelly-admin.monitor-result/2`, devices, summaries, history-driven observations, actions and lifecycle. Additive fields `summaryText`, `summaryTextDe`, `humanSummary`, `findingsSummary`, and grouped `cards` provide a compact human-readable view without replacing observations.
2. `shelly-admin/alerts` and `shelly-admin/monitor/progress|lifecycle`: filtered observations, the same compact findings fields, and run telemetry.
3. `shelly-admin/monitor/errors`: structured per-device/runtime errors.

Observation lifecycle is `opened`, `present`, `updated`, `cleared`, or `suppressed`. Categories cover recovery, firmware, temperature safety, latency/temperature trends, restarts, resources, electrical behavior and peer/network context. Regular zero-power/off phases and ordinary off/load cycles do not open electrical anomalies; active-load changes need sufficient active history and sustained confirmation, and correlated power/rate findings are consolidated. A cancelled partial poll retains completed inventory results but does not run fleet-wide anomaly evaluation on an incomplete sample.

### Editor views and read API

The normal deployed Monitor dialog provides **Settings**, **Current Findings**, **History**, and **Device Details** tabs. A result tab loads once when first selected in the currently open dialog, after reopening, or through its visible Refresh button. There is no periodic editor refresh. Each device view has one custom dropdown directly above details; its field order follows the sort mode (`Name · Type · IP`, `Type · Name · IP`, or `IP · Name · Type`) and the leading key is bold; there is no separate all-device button list. The active Type/Name/IP sort field is bold, fallback names remain muted/italic and long entries use ellipsis/tooltips. The dropdown supports Arrow Up/Down, Enter, Escape and outside-click closing. The model/type popover is width-bounded inside the dialog and wraps long labels so checkbox choices remain readable. Manual refresh preserves scroll position, selected device and persistent sort plus model/type multi-filter state. Name is the default, IPv4 sorting is numeric and Maintenance status filters combine with the type filter. Loading, request-error, and empty states are explicit.

All result routes require `shelly-admin.read`, set `Cache-Control: no-store`, and return allow-listed fields without credentials:

- `GET /shelly-admin/nodes/:id/findings` — current cards grouped into `firmware`, `temperature`, `recovery`, `trends`, `resources`, and `electrical`; the existing `anomalies` aggregate remains available for compatibility.
- `GET /shelly-admin/nodes/:id/history?limit=50` — latest-first human-readable `opened`, `updated`, `present`, `cleared`, and Recovery entries. The server clamps the request to 1–200 and does not return raw samples.
- `GET /shelly-admin/nodes/:id/devices` — inventory selector plus safe details for all inventoried devices: configured name and fallback metadata, model, generation, IP, reachability, firmware, temperature, latency, resources, active findings, resolved errors, and compact stored-history baselines. Device selection is then local and does not trigger another request.

Device Details mutations use `POST /shelly-admin/nodes/:id/action` with `shelly-admin.write`:

- `{"action":"refresh-device","device":"<id>"}` — fresh direct probe and full detail snapshot;
- `{"action":"wait-device","device":"<id>","timeoutMs":60000}` — bounded Retry/Wait polling;
- `{"action":"remove-device","device":"<id>","confirm":true}` — remove inventory and operational history/state. Class/override configuration is retained for safe rediscovery.

These actions return `ERR_BUSY` while discovery, monitor or maintenance work is active. A failed refresh records direct unreachability and the editor offers Retry, Retry/Wait and Remove.

Cards contain severity, a plain-language title and explanation, device/model, IP, current value, baseline/target, lifecycle, and timestamp. Missing device measurements are JSON `null` and render as **Not available**, so a genuine numeric `0` remains distinct. Stable-only beta information is Info rather than Warning.

### Recovery event example

```json
{
  "schema": "shelly-admin.observation/2",
  "kind": "availability",
  "category": "recovery",
  "notify": true,
  "deviceClass": "standard",
  "severity": "cleared",
  "lifecycle": "cleared",
  "observation": {"state":"online","resolvedError":{"code":"ETIMEDOUT"}}
}
```

### Temperature event example

```json
{
  "schema": "shelly-admin.observation/2",
  "kind": "temperature",
  "category": "temperatureSafety",
  "notify": true,
  "deviceClass": "standard",
  "severity": "warning",
  "lifecycle": "opened",
  "observation": {"temperatureC":72.5}
}
```

Automatic output shutdown still requires monitor `actions` mode and an exact per-device `temperature.autoShutdown:true` policy. It never re-enables outputs.

## Maintenance node

### Inputs

| `msg.action` | Effect |
|---|---|
| `start` | Run the action selected in the editor |
| `check` | Read-only firmware check |
| `update` | Firmware update workflow |
| `reboot` | Reboot and post-action validation |
| `backup` | Plan or create a rolling encrypted native backup; real execution reboots and requires confirmation |
| `restore-plan` | Preview compatibility and risks for `msg.backupRef`; never uploads or restores |
| `backup-list` | (1.1.0) Read-only overview of the backups stored in Node-RED: `schema:"shelly-admin.backup-list/1"`, `summary` (`backups`, `devices`, `fresh`, `stale`, `missing`), `fleet[]` per inventory device with `state` `fresh|stale|missing` and `ageDays`, `backups[]` with metadata only. Output 1, topic `shelly-admin/maintenance/backup-list`. Contacts no device and also runs while a maintenance run is active; optional `msg.deviceId`, `msg.limit` (1–500, default 200). Details: [Off-site backups](BACKUP-OFFLINE-1.1.0.md) |
| `snapshot` | Capture and persist a canonical secret-redacted Gen2+ configuration snapshot |
| `drift-check` | Capture a snapshot, compare it with baseline/desired state and update drift lifecycle |
| `set-baseline` | Preview or accept the latest/selected snapshot as the device baseline |
| `tls-plan` | Read-only Easy-RSA/HTTPS capability, broker, CA, inventory-name SAN, DNS-to-inventory-IP gate and backup-gate plan |
| `tls-prepare` | Confirmed fleet issuance for eligible Gen2+ devices without upload, reboot, or device change; private keys remain on the PKI host |
| `tls-deploy` | Confirmed sequential issue/upload/reboot/verification for upload-capable devices; fleet modes prepare manual-upload material for Gen2+ when upload RPCs are unavailable |
| `tls-renew` | Plan renewal by default; set `dryRun:false` and confirm for a real rotation |
| `cancel` | Abort active request, validation, or stagger wait |
| `status` | Return active-run snapshot |

Selection and safety inputs:

- `msg.devices`: exact IDs, IPs, or MACs (array or comma/newline-separated string).
- `msg.deviceClass`: class-wide selector: `standard`, `critical`, `test`, or `poor-connection`. It may be used without `allowAll`; when combined with `msg.devices`, both constraints form an intersection.
- `msg.allowAll:true`: explicit fleet-wide selection; an empty selection otherwise fails closed.
- `msg.dryRun`: defaults from editor and should remain true for planning.
- `msg.confirm:true`: mandatory for real input/editor-triggered `update`, `reboot`, `backup`, `tls-prepare`, `tls-deploy`, or real `tls-renew`.
- `msg.firmwarePolicy`: `stable` (default) or `allow-beta`.
- `msg.condition`: `{type:"always|restartRequired|uptimeAboveSec|ramFreeBelowPct|firmwareAvailable", value?:number}`.
- `msg.firmwareCheckTimeoutMs`, `deviceTimeoutSeconds`, `runTimeoutSeconds`, `staggerSeconds`, `waitBeforeValidationSeconds`, `validationTimeoutSeconds`, `failFast`.
- Backup/configuration inputs: `msg.encrypt` (default true), `msg.backupRef`, `msg.snapshotId`, and `msg.setBaseline`. Fleet backup (1.1.0, `allowAll` without `msg.devices`): `msg.backupScope`, `msg.includeCritical`, `msg.confirmCritical`, `msg.keepPerDevice` – see *Fleet backup* below.
- TLS inputs: `msg.certificate` may override `dnsName`, `dnsSuffix`, `includeIpSan`, `validDays`, and `renewBeforeDays` for the current operation. Without `dnsName`, the persisted inventory/device name is normalized; empty, unusable or colliding names use the stable `shelly-<device-id>` fallback. The generated/overridden DNS SAN must resolve to the current inventory IP or planning/deployment fails closed. Private key material is never accepted or emitted.
- `msg.deploymentMode` for `tls-deploy`: `selected` (default), `missing-only` (skip already verified HTTPS endpoints), or `force` (re-issue regardless of current state). Fleet modes require `allowAll:true`, `confirm:true`, and should use `failFast:false`. In fleet modes, non-upload-capable Gen2+ devices with a passing preparation gate return `prepared-manual-upload`; Gen1 and DNS failures remain blocked. A successful deployment includes a read-only `response.recheck` and compact `response.tlsStatus`.

For TLS fleet runs, an explicit message-level `failFast:false` overrides the editor setting. Retryable per-device failures are recorded and later devices continue sequentially. Per-device `outcome` distinguishes `already-secure`, `prepared-manual-upload`, `unsupported`, `dns-gate-failed`, `updated`, `preparation-failed`, `deployment-failed`, `verification-failed`, and `not-processed`. `results` contains one record per selected device; not-started devices are placeholders and do not increase `summary.processed`. Summary, completion and lifecycle additionally expose `prepared` and `manualUploadRequired`. Here `completed` is every processed non-failed terminal outcome, so `selected = completed + failed + unprocessed`; `unsupported` and `alreadySecure` are subsets of `skipped`.

TLS automatic-upload capability is fail-closed. Gen1 is unsupported and cannot be prepared. A known Gen2/Plus firmware below 2.0.0 is `firmware-below-2.0.0`. Any Gen2+ device missing `Shelly.PutHTTPServerCert` or `Shelly.PutHTTPServerKey` is `methods-not-advertised`. Automatic-upload support is true only when both RPC methods are advertised and known firmware is not below 2.0.0. `certificatePreparationSupported` separately identifies Gen2+ devices. Preparation still requires automation, reachability/identity, broker/CA, and DNS gates, but not the deployment backup gate.

`response.observed.status` of a `tls-plan` (1.1.0): with a usable CA the certificate is verified (`valid`, `expiring`, `expired`, `untrusted`, `name-mismatch`, `missing`). Without a usable CA (TLS automation off or CA file missing) Gen2+ devices get a read-only presence probe of port 443 that never trusts the certificate: `missing` (no HTTPS listener), `unverified` (HTTPS answers, certificate not verifiable; `fingerprintSha256` and `notAfter` are informational only) or `unknown`. Gen1 is reported as `missing` without a probe.

TLS fleet rollout examples:

```json
{"action":"tls-deploy","allowAll":true,"deploymentMode":"missing-only","dryRun":false,"confirm":true,"failFast":false}
```

```json
{"action":"tls-deploy","allowAll":true,"deploymentMode":"force","dryRun":false,"confirm":true,"failFast":false}
```

```json
{"action":"tls-prepare","allowAll":true,"dryRun":false,"confirm":true,"failFast":false}
```

```json
{"action":"check","allowAll":true,"firmwarePolicy":"stable"}
```

Class-wide check:

```json
{"action":"check","deviceClass":"poor-connection","firmwarePolicy":"stable"}
```

```json
{"action":"update","devices":["shellyplus1pm-aabbccddeeff"],"dryRun":true,"firmwarePolicy":"stable"}
```

```json
{"action":"update","devices":["shellyplus1pm-aabbccddeeff"],"dryRun":false,"confirm":true,"firmwarePolicy":"stable"}
```

Encrypted native backup plan and execution:

```json
{"action":"backup","devices":["shellyplus1pm-aabbccddeeff"],"dryRun":true,"encrypt":true}
```

```json
{"action":"backup","devices":["shellyplus1pm-aabbccddeeff"],"dryRun":false,"confirm":true,"encrypt":true}
```

#### Fleet backup (1.1.0)

`allowAll:true` **without** `msg.devices` backs up the fleet sequentially (one device unavailable at a time). Each device reboots. Before any device is contacted, devices are reported as `status:"skipped"` with `reason`:

| `reason` | Meaning |
|---|---|
| `generation-1` | Gen1 has no native backup |
| `offline` | device is known to be unreachable |
| `critical-excluded` | device is marked critical (`dashboardCritical` / class `critical`) and `includeCritical` is not set |
| `backup-current` | scope `missing-or-stale` and the latest backup is still current |

Devices whose firmware does not advertise the backup methods (`Sys.CreateBackup`, `Sys.DownloadBackup`) are reported as `unsupported`; neither counts as an issue of the run. Native backups require Gen2+ firmware 2.x or newer. The advertised methods remain the only criterion; the `reason` of an `unsupported` device explains it:

| `reason` | Meaning |
|---|---|
| `firmware-below-2.0.0` | known firmware is 1.x – update the firmware first |
| `methods-not-advertised` | firmware is 2.x or unknown, but the backup methods are not offered |
| `not-eligible` | backup is supported, but the device is currently not eligible (unreachable, provisioning not complete) |

| Field | Values | Effect |
|---|---|---|
| `msg.backupScope` | `missing-or-stale` (default), `all` | which Gen2+ devices are backed up |
| `msg.includeCritical` | `true` | also back up critical devices; a **real** run additionally requires `msg.confirmCritical:true` |
| `msg.keepPerDevice` | integer 1–50 | after a backup whose stored archive passed its SHA-256 re-check, keep only the newest N **local** backups of that device. Imported offline backups and the new backup are never removed; failed or skipped devices are never cleaned up |

These fields are rejected (`ERR_BACKUP_SCOPE`, `ERR_BACKUP_KEEP`) for explicit device selections or invalid values. A stored archive that fails its re-check is removed from the index and reported as `ERR_BACKUP_VERIFY`. The result carries `fleetBackup` (`scope`, `includeCritical`, `keepPerDevice`) and `summary.wouldBackUp`, `summary.criticalExcluded`, `summary.cleanedUp`.

**Progress:** every progress message of a fleet backup (output 2) carries `fleetBackup` with the complete device list from the start: per device `state` (`pending`, `running`, `completed`, `dry-run`, `failed`, `unsupported`, `skipped` with `reason`), the current `phase` (`planning`, `creating`, `rebooting`, `downloading`, `verifying`), `durationMs`, `error` code and `cleanupDeleted`; plus `total`, `toBackUp`, `done`, `completed`, `failed`, `unsupported`, `skipped`, `current`, `averageMs` and `estimatedRemainingMs` (rough estimate from the devices finished so far, `null` before the first one). Names, IDs and timings only – no archive contents or keys.

```json
{"action":"backup","allowAll":true,"dryRun":true,"backupScope":"missing-or-stale"}
```

```json
{"action":"backup","allowAll":true,"dryRun":false,"confirm":true,"failFast":false,"backupScope":"missing-or-stale","keepPerDevice":3}
```

Restore preview and drift check:

```json
{"action":"restore-plan","devices":["shellyplus1pm-aabbccddeeff"],"backupRef":"<backup-id>"}
```

```json
{"action":"drift-check","devices":["shellyplus1pm-aabbccddeeff"]}
```

### Outputs

1. `shelly-admin/maintenance/result`: result, per-device records, firmware assessment, validation, recovery events, completion and lifecycle.
2. `shelly-admin/maintenance/progress|lifecycle`: starting, checking/updating/rebooting, waiting, cancel-requested and final progress.
3. `shelly-admin/maintenance/errors`: structured errors with effective timeouts.

Firmware checks continue after individual failures/timeouts. For `update`, every selected device is checked before mutation starts. Results and progress expose `checked`, `eligible`, `skipped`, `updated`, `failed`, and `timeouts`; non-eligible devices use reason `no-policy-eligible-update`. Only policy-eligible candidates enter sequential update, stagger, restart and validation work, and update-phase `processed/total` is candidate-scoped. Dry-run returns `plannedUpdates` with device, channel and target version and performs no mutation or waiting. Stable-only rejects beta-only availability. `completion.checkedDevices`, `availableUpdates`, `timeouts`, `errors`, `unprocessed`, and `termination` make the end state auditable.

Every update result also carries `response.reconciliation` (`shelly-admin.ota-reconciliation/1`). Terminal state is `succeeded`, `failed-old-version`, `indeterminate`, or `timed-out`, based on target version, actual version and reconnect evidence.

Native backup capability is detected from the device method list rather than generation alone. A real backup calls `Sys.CreateBackup`, records the separately returned key, explicitly reboots, waits for a newer `Sys.GetStatus.backup.created`, downloads every `Sys.DownloadBackup` chunk, calculates SHA-256 and atomically stores the archive. Archives and keys are separate files; neither key material nor archive bytes enter Node-RED Context or outputs.

`restore-plan` is read-only. It reports exact model/application compatibility, restore-method capability, encryption-key availability, expected reboot/loss of contact, possible network/authentication and energy-counter changes, and `firmwareRollback:false`.

Configuration observations use `kind:"configuration-drift"`, category `configuration`, and lifecycle `opened|present|updated|cleared`. Snapshot values are canonical and secret-redacted; KVS values and script content are represented by hashes. Desired state can be keyed by device ID, class, or `default` in the config node.

### Editor views and read API

The deployed Maintenance dialog provides **Settings**, **Current Status**, **Device Overview**, and **History**. Settings includes a class selector plus dedicated class-wide Check, Update and Reboot buttons. They submit the same `deviceClass` option as messages; real class updates/reboots still require non-dry-run confirmation and remain rolling/sequential. Current Status shows an active run and the latest completed run. Device Overview shows human-readable identity, reachability, policy-aware Stable/Beta firmware availability and eligibility, last check/update/success/failure, errors/timeouts, post-update recovery and active/completed run data. Filters are Update available, Error, Offline, Successfully updated, and Skipped. Missing values render as **Not available**.

The same one-time-on-first-selection/reopen/manual-Refresh rule applies; status filter, model/type multi-filter, dropdown sort, selected device and scroll position are preserved where possible. These no-store routes require `shelly-admin.read` and expose only allow-listed operational fields:

- `GET /shelly-admin/nodes/:id/maintenance/status`
- `GET /shelly-admin/nodes/:id/maintenance/devices`
- `GET /shelly-admin/nodes/:id/maintenance/history?limit=50`

## Config node

The config node has no message input/output. It owns credentials/transport, authorized scan targets, concurrency/timeouts, backup retention, desired state, Context-store persistence, history limits, anomaly profiles/categories, temperature thresholds, exact device policies, and the ordered device-category definitions. Credentials and optional CA material stay in Node-RED credentials. Persisted operational state uses only `node.context().get/set`; binary backup archives use the dedicated filesystem repository. Use a `localfilesystem` Context store for restart durability.

### Mixed credentials and HTTPS

The secret credential-profile map accepts named objects with `username`, `password`, `protocol` (`http|https|auto`), optional `port`, `tls.rejectUnauthorized`, `tls.ca`/credential CA, `tls.fingerprint256`, `maxRetries`, and `retryBaseMs`. The non-secret device map assigns an inventory ID, IP or MAC to a profile name. Runtime/editor summaries expose only profile names/counts, never passwords.

Requests are serialized per device/origin. Digest challenges reuse the nonce with increasing nonce counters; stale challenges are renewed. Transient `408`, `429`, `500`, `502`, `503`, and `504` responses use bounded exponential backoff. TLS verification defaults on; disabling it should be a temporary diagnostic choice, not normal operation.

### Backup and snapshot configuration

The config editor provides localized inline purpose/default/unit/impact help for every 0.6.x transport, credential, backup and snapshot field. An empty backup directory resolves to `<Node-RED userDir>/shelly-admin/backups`. Retention is the intersection of the per-device count (default 10) and maximum age (default 90 days); pruning removes both an archive and its separately stored key. Freshness (default 30 days) is status-only. Native downloads use 8192-byte chunks by default and wait up to 120 seconds for the backup reboot.

Automatic configuration snapshots are enabled by default for reachable Gen2+ devices when no snapshot exists or the reported revision changes. The repository keeps 20 snapshots per device by default. Disabling automatic capture does not delete existing snapshots or disable the explicit `snapshot` action. Desired-state JSON resolves by device ID, then device class, then `default`; it is comparison-only and never applies configuration.


### Three-level device settings and categories (1.0.7)

Effective settings resolve as device override → category → general. Category and device mappings are stored as ordinary configuration-node properties; runtime inventory/history remains in Node-RED Context. The compatible `deviceClass` field contains the stable category ID. Missing 1.0.6 category metadata is materialized as `shelly-admin.device-categories/1` without changing assignments. The protected no-store endpoint `GET /shelly-admin/config/:id/device-settings` returns `shelly-admin.device-settings/3` with safe inventory summaries, ordered category metadata, category defaults, overrides, effective values, an origin map, and optional per-device `displayName` and `room` values.

The four stable presets remain `standard`, `critical`, `test`, and `poor-connection`. Up to ten categories can be named and ordered centrally. New categories start from general defaults or copy another category's policy settings only. Config Device Settings exposes reboot enablement, interval, immediate/maintenance-window mode and time per category and shows assigned devices plus each device's `scheduledReboot.scheduledFor`. Deleting an occupied category requires explicit reassignment; device IDs and per-device overrides remain unchanged.

`displayName` and `room` are additive Node-RED-local presentation metadata keyed by the stable device ID. They are normalized to at most 80 characters and never replace the Shelly-reported `name`. Inventory, observation/finding and maintenance views expose the local values while retaining the raw name and technical ID for compatible automation and safe device selection.


### Uptime, reboot status and effective scheduling

`GET /shelly-admin/config/:id/device-settings`, Monitor Device Details and Maintenance Device Overview expose `currentUptimeSec`, `uptimeBeforeLastRebootSec`, `lastRebootAt`, `lastRebootDetectedAt`, `lastRebootType` (`planned|requested|unexpected`), `lastRebootReason`, and `scheduledReboot.scheduledFor`. `scheduledReboot.settingOrigins` identifies the `global`, `class`, or `device` source independently for enablement, interval, mode and time. Missing measurements are JSON `null`.

The scheduler resolves every reboot field per device. A class value does not overwrite an unrelated device override, and resetting one field to Inherit does not reset the others. Scheduled automatic restarts are `planned`; explicit maintenance/firmware restart requests are `requested`; uptime decreases without an active marker are `unexpected`. Restart events and pre-reboot uptime are persisted in device history.

### Beta-only notice contract

General config property `showBetaFirmwareNotices` defaults to `false`. When false, beta-only availability is retained in firmware/inventory data but produces no observation, card, status count or notification. When true, the runtime emits one `firmware-update` observation with lifecycle `opened` per device and beta version; the persisted de-duplication state suppresses repeats until the advertised beta version changes. Stable-update behavior is unchanged.

### Firmware summary (1.1.0)

Config property `firmwareNotificationFrequency` (`always` | `daily` | `once`, default `daily`) controls how often the fleet firmware summary is flagged with `notify: true`.

Every monitor result and alerts message contains at most one observation `kind: "firmware-summary"` (`id: "fleet:firmware-summary"`, `fleet: true`, `deviceId: "global"`, `device: null`). It condenses the policy-eligible **stable** offers of all devices; fields: `severity` (`warning`), `lifecycle` (`present`, once `cleared` after the last update), `notify`, `notificationFrequency`, `nextNotificationAt`, `newOffers`, `openedAt` (start of the current firmware episode), `title`/`titleDe`, `summaryText`/`summaryTextDe` and `firmwareSummary` (`devices`, `versions`, `latestStable`, `currentVersions`, `betaOffers`, `offers[]` with `deviceId`, `name`, `current`, `stable`, `beta`). The result also carries `firmwareNotification` (`frequency`, `notify`, `devices`, `nextNotificationAt`).

Per-device stable `firmware-update` observations are still emitted and still produce editor finding cards, but carry `notify: false` and `aggregatedInto: "fleet:firmware-summary"`. Opt-in beta-only notices are not aggregated. Devices whose effective `notifyFirmware` is `false` are excluded from the summary. `finding-ack` accepts `findingId: "fleet:firmware-summary"`; the acknowledgement covers the current episode and expires when a firmware is offered that was not offered before. Guide: [Firmware notifications](FIRMWARE-NOTIFICATIONS-1.1.0.md).

### Warning/Critical uptime fields

Every Warning/Critical observation and temperature event includes:

```json
{
  "severity": "warning",
  "uptimeSec": 532800,
  "uptimeText": "Uptime: 6 days 4 h",
  "uptimeTextDe": "Uptime: 6 Tage 4 Std",
  "summaryText": "... Uptime: 6 days 4 h",
  "summaryTextDe": "... Uptime: 6 Tage 4 Std",
  "observation": { "uptimeSec": 532800 }
}
```

Finding cards copy the same machine-readable and bilingual fields and append uptime to `summary`/`summaryDe`. If telemetry is missing, `uptimeSec` is `null` and the human value is `Uptime: not available` / `Uptime: nicht verfügbar`. Notification flows should still require `notify === true`; `examples/05-notify-routing.json` demonstrates `notificationText` with uptime.


## 1.0.8 local device authentication (released in 1.0.8)

See [Security tab and complete input/output contract](DEVICE-AUTH-MESSAGE-API-1.0.8.md). Six `auth-*` actions, explicit device selection, default dry run, double-confirmed removal and secret-free results/progress/errors use the existing Maintenance node. No MQTT writes.
