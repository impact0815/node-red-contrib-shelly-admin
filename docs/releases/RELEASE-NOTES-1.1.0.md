# @impact0815/node-red-contrib-shelly-admin 1.1.0

Minor release: MQTT administration for Shelly Gen1 and Gen2+, broker trust management, monitoring corrections and performance improvements. Existing flows, node IDs, credentials and Dashboard configuration remain compatible; MQTT management is opt-in and changes no device on upgrade.

**After installing, restart Node-RED** – otherwise the previously loaded runtime stays active.

- Final OTA verification now retries read-only checks within the configured time limit. Dashboard 08 clears stale ERR_BUSY notices after 30 seconds or later completion.

## MQTT administration (new)

- **MQTT Settings** tab in the configuration node: fleet-wide standard (broker host/port, profile *Standard* / *Monitoring only* / *Custom*, topic syntax), optional copy of host and port from an existing Node-RED `mqtt-broker` (never credentials, TLS or certificates), per-device overrides with visible origin, room/floor filters.
- **Gen2–Gen4** via `MQTT.GetConfig`, `MQTT.SetConfig`, `MQTT.GetStatus`; **Gen1** (allowlisted model codes) via authenticated `/shelly`, `/settings`, `/status` for enable, server and MQTT ID. Unknown Gen1 models are read-only with an explanation; unknown generations are excluded.
- Topic names use the name configured **on the Shelly**; existing equivalent prefixes and client IDs are preserved; an ID-only fallback blocks writing until resolved.
- **Read actual state** is strictly read-only. **Prepare write preview** uses deployed settings only and issues a single-use authorization valid for 5 minutes. **Confirm write / verify** re-reads every device, writes only differing fields, verifies the result and reports `verified`, `broker-disconnected`, `drift`, `verification-pending`, `restart-required` or `error`.
- Reboots and **broker changes require separate confirmations**. Hostname and IP of a broker are never assumed to be equivalent.
- MQTT username/password, TLS and client certificates are never written or displayed.

## Trusted brokers (new)

- Switching MQTT on or changing the server is permitted only towards `host:port` targets the operator approved in the configuration node. The list is empty by default; **no broker address is shipped with the package**; Node-RED brokers are suggestions only.
- Checked when the write preview is prepared and again immediately before each device is written; revoking an approval blocks later writes.

## Editor usability

- A disabled **Confirm write / verify** button always shows a localized reason below the buttons and as tooltip (not prepared, unsaved changes, broker not approved, device not readable, unsupported model, name fallback, invalid target). The server returns the same codes as `blockedReasons`.
- All MQTT editor texts follow the Node-RED/browser language (English or German); no mixed-language labels.
- Maintenance **Security** contains all security safeguards and the saved Message API password; the configuration node has a separate Security tab for credentials, TLS and PKI.

## Monitoring corrections and performance

- Findings of devices that were not polled in an incremental run are kept; an idle scheduled run no longer clears warnings.
- Due-time stamps use the run start. Previously the stamp was taken after probing, so on the next regular tick a device looked "not yet due" and was polled up to one interval late.
- Idle scheduled runs (no device due) no longer persist the complete state.
- Periodic scheduler: self-rescheduling timer with generation guard – no overlapping runs, no `ERR_BUSY` from background ticks, no timer surviving close/redeploy; the effective interval is evaluated after the runtime is ready, so shorter per-category/per-device intervals apply immediately after start.
- Device settings are resolved once per device and run instead of repeatedly.

## Off-site backups (new)

- New **Backups** tab in the configuration node: list and filter stored backups, download them as `.shellybackup` files, export the key as a key file protected by a passphrase (at least 16 characters), and check backup files before importing them only after explicit confirmation. Every step explains why a button is disabled.
- Available only in the Node-RED editor and protected by the Node-RED login and permissions (read: list/check; write: download/key/import). Passphrases are never stored or logged. **No device is changed**; restoring onto a device remains a preview.
- New read-only maintenance action `backup-list` (metadata, freshness per device).
- **Backups for all devices:** `backup` with `allowAll` (no device list) backs up all Gen2+ devices one after another. Gen1, offline, critical and – by default – devices with a current backup are skipped without contact. Critical devices need an extra confirmation. Optionally keep only the newest N local backups per device, removed only after the new backup was verified; imported backups are never removed. See [Message API](../MESSAGE-API.md#fleet-backup-110).
- Guide: [off-site backups](../BACKUP-OFFLINE-1.1.0.md).

## Acknowledging warnings (new)

- Every current finding can be **marked as seen**, **accepted** or have its acknowledgement **cleared** – in the Monitor editor (*Current Findings*) and in Dashboard 08.
- *Seen* removes the global warning and turns the device green; the note stays in the device details. *Accepted* removes the current occurrence from all active views.
- Both apply to the current occurrence only: a new occurrence or a higher severity is reported as a normal warning again.
- Stored centrally and persistently by the Monitor node; the editor headline counts only active findings. Acknowledged findings stay in history and safety checks.
- Message API: `finding-ack` / `finding-acks` on the Monitor node, answer on output 1 ([Message API](../MESSAGE-API.md#acknowledging-findings-110)).

## Dashboard example 08

- Acknowledge buttons in the alert list and device details; acknowledged notes are listed separately and no longer count as warnings. New inject *Quittierungen laden* (start and every 15 minutes) via the *Befehl an Monitor* link.
- Users of the older `06-fleet-dashboard-flowfuse.json`: 06 has no backup/configuration center and no TLS management. Switch to 08 as described in the [examples guide](../../examples/README.md#coming-from-example-06).
- *Backup & configuration center* shows translated action and phase names for all maintenance runs (for example "Firmware update" instead of `a_update`) and no longer repeats terminal states ("completed · completed"). Existing installations: re-import `08-dashboard-safe-change-tls.json` and choose **Replace** for existing nodes.
- New card **Create backups for all devices**: choose scope, optionally include critical devices (extra confirmation) and clean up (default: keep 3 per device). A dry run lists per device what will be backed up or why it is skipped; the real run needs the maintenance unlock, a matching dry run not older than 30 minutes, a reboot acknowledgement and two clicks.
- New **Stored backups** card: counters *current / outdated / without backup* (clickable filters), device list with the age of the latest backup, the selected device's backups marked *encrypted*, *key missing*, *imported*, and selection for the restore preview. A hint explains where to store backups off-site.
- The overview refreshes at start, every 15 minutes, after a real backup and on demand (new inject *Sicherungsübersicht laden*, fourth output of the *Maintenance-Ergebnis + Firmware-Refresh* function). Requirement: the *Befehl an Maintenance* link is connected to the Maintenance node.
- Plain step labels (*STEP 1–3*, *OPTIONAL*) instead of internal numbers; added the missing "Next step" label in the TLS fleet list.
- Live **progress** for backups of all devices: progress bar, current device and step, counters, rough remaining time and the state of every device; **Cancel** finishes the current device and stops.
- Live **firmware/reboot progress** in the Firmware view: running action and step, *n of m devices*, current device, counters and **Cancel** – also for runs started elsewhere (e.g. a scheduled reboot). Selection, dry run and update are locked with a visible reason while any maintenance run is active, instead of only showing “Update running …”. Only real counters are shown; no estimated percentage or remaining time.
- Devices on firmware 1.x are reported as **“backup requires firmware 2.x”** (`reason:"firmware-below-2.0.0"`); with nothing to back up the disabled start button explains why.
- **TLS fleet list:** Gen1 shown as unsupported right away, other devices “not checked yet” instead of “unknown”; status line with the last check; new inject *TLS-Status prüfen (Start + täglich 03:30)* runs the read-only check automatically; new counter “not verifiable”. Results of “Prepare certificates” are now stored.
- **Language:** all cards follow one shared DE/EN switch (stored in the browser, otherwise the browser language); status labels and feedback are translated.
- New guided tour with screenshots: [Dashboard example 08](../DASHBOARD-1.1.0.md).

## Firmware summary (new)

- New firmware for many devices produces **one** summary (*Stable firmware updates are available for 10 device(s) (version 2.2.2)*) instead of one warning per device. Device cards keep the update badge but are no longer set to warning by a stable offer; device details list the note as information.
- Configuration node → *Firmware notifications*: **Every time**, **Once a day** (default) or **Once per new firmware**. The setting controls the `notify` flag used by notification flows; the state survives restarts. Updated devices never re-open the summary; a briefly unreachable device does not trigger a new notification.
- *Seen* and *Accept* apply to the current firmware episode; a firmware that was not offered before shows the summary again. Beta offers are counted but never treated as stable updates.
- Message API: observation `kind:"firmware-summary"`; per-device `firmware-update` observations carry `notify:false` and `aggregatedInto`. Guide: [Firmware notifications](../FIRMWARE-NOTIFICATIONS-1.1.0.md).

## Maintenance lock fix

- A TLS check or backup that was refused because another operation was active (`ERR_BUSY`) left a phantom active maintenance run; all later maintenance actions failed until Node-RED was restarted. Fixed: the run is published only after the operation coordinator accepted it.
- Read-only TLS plans end at the run timeout even if a device probe hangs.
- Dashboard 08 disables competing maintenance buttons during a run and shows a refused request in plain language, e.g. *Backup not started: TLS check is already running since 15:37 (0/27)*.

## HTTPS check without a CA

A read-only `tls-plan` without a usable CA no longer reports every Gen2+ device as `unknown`: a port-443 probe (the certificate is never trusted) reports `missing` or `unverified`; Gen1 is not probed.

## Validation

Automated: lint, Node.js test suite, source/npm-pack/distribution release and privacy audits, documentation link check. On your installation, first check one device per generation in use (read, prepare, write, verify, broker connection, subscriptions) before changing further devices – see [MQTT operator guide](../MQTT-1.1.0.md).
