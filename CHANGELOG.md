# Changelog

## 1.1.0

### Added
- MQTT administration in the configuration node (**MQTT Settings**): fleet-wide standard with profiles and topic syntax, optional host/port import from a Node-RED `mqtt-broker`, per-device overrides with origin, room/floor filters.
- Gen2–Gen4 via MQTT RPC; allowlisted Gen1 models via authenticated `/settings` (enable, server, MQTT ID). Unknown models read-only, unknown generations excluded.
- Read-only actual/desired comparison; write preview from deployed settings only (single-use, 5 minutes); confirmed differential write with re-read before and verification after; separately confirmed reboots and **broker changes**; automatic post-write read.
- **Trusted brokers:** locally approved `host:port` list (empty by default, nothing shipped), required for switching MQTT on or changing the server; checked at preview and again per device before writing.
- Visible, localized reason and tooltip for a disabled **Confirm write / verify** button; server returns `blockedReasons`.
- Bilingual MQTT operator guide, upgrade guide and release notes; disabled documentation-only example `12-mqtt-standardization-1.1.0.json`.
- **Off-site backups:** **Backups** tab in the configuration node for listing, downloading (`.shellybackup`), passphrase-protected recovery-key export, file check and confirmed import. Editor-only admin routes with separate read/write permissions, same-origin and `X-Requested-With` checks, `no-store` responses and code-only errors. No device is changed.
- Read-only maintenance action `backup-list` (metadata only, per-device `fresh|stale|missing`).
- **Central finding acknowledgement:** Monitor actions `finding-ack` (`seen`, `accepted`, `clear`) and read-only `finding-acks`; persisted, shared by the Monitor editor (new buttons and an *Acknowledged findings* section) and Dashboard 08. Both cover only the current occurrence: a new episode or a higher severity is reported again. `seen` keeps the note in the dashboard device details, `accepted` removes it from all active views. Acknowledged findings stay in history and safety logic.
- Dashboard example 08: acknowledge buttons in the alert list and device details, separate list of acknowledged notes, inject *Quittierungen laden* (start + every 15 minutes); counters and status exclude acknowledged findings.
- **Fleet backup:** maintenance action `backup` with `allowAll` and no device list backs up all Gen2+ devices sequentially. Gen1, offline, current (scope `missing-or-stale`) and critical devices are skipped without contact; critical devices only with `includeCritical` plus `confirmCritical`. Optional `keepPerDevice` (1–50) removes older local backups only after the new archive passed its SHA-256 re-check; imported backups are never removed. An archive failing the re-check is removed from the index (`ERR_BACKUP_VERIFY`).
- Dashboard example 08: card **Create backups for all devices** with scope choice, optional inclusion of critical devices (extra confirmation), optional cleanup (default: keep 3), mandatory dry run with per-device preview (valid 30 minutes, same options), reboot acknowledgement and two-step confirmation.
- Dashboard example 08: **Stored backups** card with fleet freshness, per-device backup list and restore-preview selection; overview refreshed at start, every 15 minutes, after a real backup and on demand.

- Fleet backup progress: progress messages carry `fleetBackup` with the complete device list (state, phase, duration, error, cleanup), counters and a rough remaining-time estimate; dashboard example 08 shows progress bar, current device, ETA, device list and **Cancel**.
- Backup capability reports `reason:"firmware-below-2.0.0"` for known firmware 1.x (native backups need firmware 2.x), otherwise `methods-not-advertised`, or `not-eligible` for supported but currently unavailable devices.
- `tls-plan` without a usable CA probes port 443 read-only (certificate never trusted) and reports `missing` or `unverified`; Gen1 is not probed.
- Dashboard example 08: inject *TLS-Status prüfen (Start + täglich 03:30)*; TLS list shows Gen1 as unsupported and other devices as “not checked yet”, a last-check status line and a “not verifiable” counter; shared DE/EN switch for all cards; layout reorganized.
- Documentation: guided dashboard tour with anonymized screenshots (`docs/DASHBOARD-1.1.0.md`, German version), screenshots in the off-site backup and Security tab guides.

- **Firmware summary:** per-device stable firmware offers are condensed into one fleet observation `kind:"firmware-summary"` (`id:"fleet:firmware-summary"`, bilingual text, device count, target versions, beta count, offer list). New config option `firmwareNotificationFrequency` (`always` | `daily` default | `once`) controls its `notify` flag; state is persisted. Per-device `firmware-update` observations stay available with `notify:false` and `aggregatedInto`. Acknowledgements of the summary cover the current firmware episode and expire when a firmware is offered that was not offered before. Opt-in beta-only notices and devices with `notifyFirmware:false` are not aggregated.
- Dashboard examples 06 and 08: one firmware summary instead of one alert per device; device tiles are no longer set to *warning* by a stable firmware offer. Example 08 opens the Firmware view from the summary, shows the frequency and keeps per-device notes in the device details (*Notes (information only)*); kind labels translated.
- Dashboard example 08: refused maintenance requests (`ERR_BUSY`) are shown in plain language (requested and running action, start time, progress) in the backup and configuration center for 5 minutes and under *Technical errors*; competing maintenance buttons are disabled while a run reports progress (ignored after 15 minutes without progress).
- Dashboard example 08: **firmware/reboot progress card** in the Firmware view – running action and step, *n of m devices*, current device, counters (checked, updated/rebooted, failed, skipped, timeouts), progress bar from real counters only, **Cancel**; result stays 15 minutes. Selection, dry run and update are locked during any maintenance run with a visible reason; a refused start (`ERR_BUSY`) is also shown there. Bilingual (DE/EN), light and dark theme.
- Documentation: firmware notification guide (EN/DE) with anonymized screenshots; dashboard tour sections *Firmware updates* and *When an action is blocked*; Message API section *Firmware summary*.

### Changed
- Notification examples 03, 04 and 05 do not append an uptime text to fleet entries.
- Monitor editor *Current Findings*: headline and counters cover only active findings and add “N acknowledged”; unfiltered counts are kept as `allFindingsSummary`.
- Examples guide: `06-fleet-dashboard-flowfuse.json` is documented as the basic dashboard without the backup/configuration center and TLS management; migration to 08 is described.
- Maintenance **Security** groups all safeguards and the saved Message API password; the configuration node has a separate Security tab for credentials, TLS and PKI.
- Topic names use the name configured on the Shelly; existing equivalent prefixes and client IDs are preserved.
- Dashboard example 08: translated action/phase names for all maintenance runs (no raw `a_update`), no repeated terminal state; plain step labels instead of internal ticket numbers.

### Fixed
- OTA reconciliation now retries read-only firmware verification until the configured deadline before reporting an old version; no second update is sent.
- Dashboard 08 expires stale ERR_BUSY notices after 30 seconds or a subsequent completed maintenance run.
- Maintenance lock: `tls-plan`/`tls-*` and `backup`/`snapshot`/`drift-check`/`restore-plan` published the active maintenance run **before** acquiring the operation coordinator. When the coordinator refused the start (`ERR_BUSY`, e.g. a monitor run was active), the run was never released and every later maintenance action failed with "A maintenance run is already active." until Node-RED was restarted. The coordinator is now acquired first; a failure during fleet-backup preparation releases all locks.
- Read-only TLS plans end at the configured run timeout even if a device probe ignores cancellation.
- Dashboard examples showed `shelly-admin.errors/1` messages as "Unknown error"; the individual errors are now listed.
- Dashboard example 08: results of “Prepare certificates” (`tls-prepare`) were ignored by the dashboard model.
- Dashboard example 08: several views stayed German after switching to English; status codes such as `unknown` were shown next to the translated label.
- Dashboard example 08: the hint shown when no backup overview arrives names both links (*Befehl an Maintenance* and *Shelly → Dashboard Wartung Ergebnis*) instead of only the outgoing one.
- Dashboard example 08: missing "Next step" label in the TLS fleet list (the raw key `tlsNextAction` was shown).
- Current documentation referred to the non-existent file `08-dashboard-safe-change-tls-1.0.7.json`; it now points to `examples/08-dashboard-safe-change-tls.json`.
- Monitoring: findings of devices not polled in a run are kept; due-time stamps use the run start (devices were polled up to one interval late); idle scheduled runs no longer persist the full state.
- Monitor scheduler: no overlapping timer chains after enable/disable, no rescheduling after close/redeploy, no `ERR_BUSY` from background ticks; the effective interval is evaluated after runtime start.

### Performance
- Device settings resolved once per device and monitor run.
- Idle scheduled monitor runs skip persistence.

### Release tooling
- Release gate: relative Markdown links must resolve; version suffixes such as `-rc` are rejected in package versions, release-note and example file names; development download archives use `…-<version>-<yyyymmdd>-<nn>.zip` outside `dist/`.

## 1.0.9 — documentation and release integrity patch (2026-12-12)

- Corrected release status across English/German README, device-authentication guides, upgrading docs and 1.0.8 release notes. Operator-confirmed fleet rotation and restart persistence are distinguished from unverified firmware-wide and optional-path coverage.
- Mandatory release-status/version/archive gate checks package and lockfile, READMEs, release notes, BUILD-INFO, CHANGELOG, npm pack, source/release ZIPs and checksums. Secret/privacy audits remain unchanged.
- No changes to Node-RED runtime, security controls or device-authentication behavior. MQTT management is not included; the originally planned 1.0.9 MQTT backlog remains open for rescheduling.

## 1.0.8 — released

### 1.0.8 security hardening

- Added English-first and German beginner Security-tab walkthroughs, linked from both READMEs, device-auth documentation and bilingual release notes; existing safety warnings retained.
- Bound dashboard request device credentials to verified inventory addresses, rejecting conflicting identities and keeping caller-provided device identity from overriding stored inventory generation.
- Removed private named credential identifiers from public credential summaries and HTTP connection metadata.
- Restricted dashboard output to safe correlation and result fields; redacted arbitrary input fields, untrusted remote error bodies, and internal error details.
- Added regression tests for cross-address credential misuse, metadata privacy, identity conflicts, and response sanitization. Published as 1.0.8; device-family canary validation remains necessary for additional firmware.

### 1.0.8 device authentication

- Corrected 1.0.8 runtime credential synchronization: IP-based discovery now resolves stable device overrides; default password updates refresh inherited (not explicit) profile passwords; a genuine 401 on a differing device credential permits only one same-endpoint, same-TLS general credential retry, followed by serialized per-device secure persistence after verified access. Includes failure/partial/restart fixture regressions; no universal firmware-family hardware acceptance.

- Verified credential-specific password comparison before changes: dry-run and live rotations skip an unchanged, verified device password safely; equality with the general config password alone warns without blocking an otherwise necessary rotation. Unknown/currently unverifiable credentials are never labeled reused. Both localized Security UI and message/progress API expose only status codes, not secrets or hashes.

- Added default-off, DE/EN localized „Neues Passwort auch in Config übernehmen“ / “Also save new password in config” for Rotate all discovered devices, with secret-free `updateConfigPassword` message API. The existing device rotation algorithm remains unchanged after a successful user-reported fleet test; general config password is committed only after all devices rotate, verify and save their per-device encrypted overrides. Partial outcomes preserve the old general config password, profiles and IDs. Added full/partial/failure/dry-run/UI/API regression tests and redacted config sync status; no new hardware sync acceptance claimed.
- Local Shelly authentication audit/set/default/rotate/remove, verification and secure credential-store updates.
- Fail-closed transport checks, dry-run default, explicit confirmation and per-device partial results.
- MQTT credential management was originally deferred to 1.0.9; that version is now a documentation/release-gate patch and MQTT work remains on the backlog. Operator-confirmed fleet rotation and restart persistence do not establish complete firmware-family or optional-path acceptance.

## 1.0.7

- Replaced the four hard-coded device-class choices with centrally managed categories in the existing `shelly-admin-config` node while retaining the compatible `deviceClass` runtime/message field.
- Added rename, create, reorder, and delete operations with a hard maximum of 10 categories and at least one remaining category.
- Added explicit device reassignment before an occupied category can be deleted; device IDs and per-device overrides remain unchanged.
- Added category creation from general defaults or from another category's policy settings. Source assignments, IDs, names, per-device data, inventory, history, findings, maintenance data, and runtime state are never copied.
- Preserved the four stable IDs `standard`, `critical`, `test`, and `poor-connection`, existing config-node IDs/`admin` references, `deviceClassSettings`, `deviceSettings`, assignments, credentials, and persisted operational state through automatic migration.
- Added per-device local `displayName` and `room` metadata to `deviceSettings`. Values are normalized, limited to 80 characters, retained across inventory removal/rediscovery, and never written to the Shelly-reported `name`.
- Advanced the additive editor snapshot to `shelly-admin.device-settings/3`; inventory, maintenance, findings, and observation output expose display names and rooms while retaining existing IDs and raw device names.
- Updated both Dashboard examples to prefer local display names, display/search rooms and category names, and group cards by room without changing device-selection IDs or switching/maintenance behavior.
- Added optional room labels after device names in the Config, Monitor and Maintenance selection dropdowns, including selected-value and tooltip text. Sort priority and stable device-ID selection are unchanged; missing rooms do not add an empty label.
- Added a commented read-only category example, bilingual category/identity/room and upgrade guidance, bilingual release notes, and regression coverage for migration, copy/delete semantics, reassignment, stable IDs, limits, local metadata, Dashboard propagation, editor controls, and package contents.
- Fixed the 1.0.7 category editor so the `Order / delete` selector is the live category list rather than the reassignment-target list. Add, rename, move, and delete operations now refresh that selector immediately; occupied-category reassignment remains a separate, clearly labelled control.
- Retained the mandatory source, exact npm-pack, and distribution secret/privacy release gate.

## 1.0.6

- Fixed Node.js 24 HTTPS requests by omitting `checkServerIdentity` when no custom callback is configured; Node.js then applies its built-in certificate hostname verification instead of rejecting an explicitly passed `undefined` value.
- Preserved custom identity callbacks, CA trust, `rejectUnauthorized` behavior and SHA-256 certificate fingerprint pinning. The peer fingerprint is captured while the TLS socket is available and is still checked before a response is accepted.
- Added live local HTTP/HTTPS regression coverage for Node.js 24, successful CA/hostname/custom-identity/fingerprint verification, default hostname rejection and fingerprint mismatch rejection.
- Fixed both supplied FlowFuse Dashboard flows so a clean, non-cancelled, structurally complete `shelly-admin.monitor-result/2` snapshot removes stale persisted `availability` alerts only for devices explicitly proven reachable, while retaining genuine offline alerts, absent reserve devices and history.
- Dashboard model functions now retain active observation lifecycles (`opened`, `updated`, and `present`), remove matching `cleared`/`suppressed` alerts, accept valid complete poll snapshots whose work counters are `processed: 0` and `total: 0`, and reject cancelled, error-bearing, issue-state or structurally incomplete results.
- Added regression coverage in both Dashboard examples for 28 stored versus 27 monitored devices, all five alert lifecycles, zero and positive complete work counters, recovered-versus-offline devices, non-availability findings, invalid monitor results, and the included Trusted Publishing workflow.
- Included `.github/workflows/publish.yml` with Node.js 24, mandatory checks, `npm publish --dry-run`, npm Trusted Publishing/OIDC, provenance, immutable action commits, and no long-lived npm token.
- No node types, outputs, message contracts, persistence schemas, discovery behavior, device policy, credentials or maintenance actions changed.

## 1.0.5

- Removed the release builder's external `zip` dependency. Source and release ZIPs are now written and verified with a deterministic, traversal-safe Node.js implementation on native Windows, Linux and macOS.
- Reused the self-contained ZIP reader for post-build distribution auditing, so `npm run release:build` no longer needs `zip`, `unzip`, WSL, Git Bash, 7-Zip or another ZIP archiver. Added spaced-path, expected-entry, extraction, checksum, deterministic-output and unsafe-path regression coverage.
- Fixed native Windows `npm run release:build` by routing the build-time `npm pack --pack-destination` call through the same shared `npm_execpath`/Node and `npm.cmd` resolution used by the mandatory release audit.
- Added build-release regression coverage for Windows Node/npm CLI semantics, `npm.cmd` fallback, exact pack arguments, inherited output, and project/dist paths containing spaces.
- Made exact npm-pack detection robust to the native Windows npm 11 result that creates the requested TGZ but returns an empty JSON array. The audit now treats the single TGZ in its fresh private pack directory as authoritative, while failing closed on no tarball or ambiguous multiple tarballs.
- Added a prominent bilingual Shelly-user feature tour near the top of both READMEs, covering inventory, fleet health, Dashboard, measurements, findings, firmware, backups, drift, scheduled care, authenticated mixed fleets, optional private-CA HTTPS and local-only operation.
- Fixed the exact npm-pack release audit on native Windows by invoking the JavaScript CLI from `npm_execpath` through the current Node executable; direct Windows runs resolve `npm.cmd`/batch shims with the required shell behavior.
- Added regression coverage for Windows `npm-cli.js`, `npm.cmd`, extensionless npm shims, Windows paths containing spaces, the unchanged POSIX path, and the real exact-package audit integration.
- Fixed the mandatory lint gate on native Windows/PowerShell by streaming shell-script contents to `bash -n -s`; Git Bash no longer receives native `C:\...` paths whose backslashes would be consumed.
- Added regression coverage proving Windows-style paths are never passed to Bash while real shell syntax failures still fail the gate.
- Made source and exact `npm pack` privacy/secret inspection a mandatory `check`, `prepublishOnly`, CI, and publish gate with reasoned synthetic-fixture allowlisting.
- Prevented HTTPS-to-HTTP fallback after TLS/certificate failures; reachability-only fallback now records explicit downgrade evidence.
- Recorded the device-private-key upload transport and warned when the first certificate bootstrap used HTTP.
- Added optional PKI-broker peer-UID and SAN-scope restrictions and made Node-RED admin routes fail closed without permission middleware.
- Switched npm publication to Trusted Publishing/OIDC, pinned workflow actions, reorganized release notes, and expanded bilingual code/example documentation.
- Preserved existing node types, configuration-node IDs/references, credentials, and public message contracts.

## 1.0.4

- Preserved the 1.0.3 Basic/Digest authentication fixes, shared credential resolution, and non-success/HTTP 401 classification before JSON decoding.
- Updated the supplied Dashboard device link to use HTTPS only for a currently verified TLS result and a DNS name or IP covered by the certificate SAN; otherwise it falls back to HTTP on the inventory IP.
- Ensured a current failed or unverified TLS state overrides older successful TLS outcomes.
- Added English and German beginner, upgrade, disclaimer, release-note and publication documentation.
- Re-ran source, npm-package, Dashboard-flow, example, documentation and release-archive privacy/secret audits and added 1.0.4 regression checks.

## 1.0.3

- Fixed Dashboard channel-state, channel-name and switching requests for password-protected Shelly devices by routing them through the shared configuration-node credential resolver.
- Added the `shelly-admin-request` node for authenticated Dashboard requests across Gen1 `/status`/`/settings`/`/relay` and Gen2+ `Shelly.GetStatus`/`Shelly.GetConfig`/`Switch.Set` APIs.
- Classified non-success HTTP status codes before JSON decoding, so a plain-text or HTML 401 response remains an authentication error instead of becoming a misleading JSON parse error.
- Preserved per-device credential profiles, Digest/Basic authentication, protocol/TLS settings, timeout handling and request serialization for Dashboard reads and writes.
- Fixed pre-publication Basic-challenge dispatch: `WWW-Authenticate: Basic realm="Shelly"` is now recognized case-insensitively and can never be passed to the Digest parser.
- Added safe selection across multiple authentication challenges, explicit malformed/unsupported-scheme errors, and regression protection against credential or Authorization-value disclosure.
- Updated the supplied Dashboard flows and added authenticated Gen1/Gen2+ regression coverage, including clearing a stored channel error after the next successful read.

## 1.0.2

- Based exclusively on the finalized, sanitized 1.0.1 release; retained all 1.0.1 privacy, disclaimer, safety, test, Dashboard, and release-hygiene changes.
- Added certificate preparation for Gen2+ devices that cannot use the automatic certificate/key upload RPCs. Prepared results require manual upload and never change or reboot the device.
- Extended `missing-only` and `force` fleet behavior to prepare material for manual upload when automatic upload is unavailable; Gen1 and DNS-gated devices remain blocked.
- Added the confirmed `tls-prepare` fleet action for issuance without upload, reboot, or device change.
- Added a root-only, non-overwriting PKI-host export helper with certificate/key/CA verification, mode-0700 export directories, mode-0600 private keys, checksums, and handling instructions.
- Added clickable Fleet/TLS diagnostic counters and detailed bilingual per-device evidence: name, ID, generation, firmware, inventory IP, generated DNS name, resolved DNS addresses, exact reason code, explanation, and next action.
- Added explicit DNS-IP versus inventory-IP mismatch rendering and diagnosis for DNS, capability, backup-gate, preparation, deployment, and HTTPS verification failures.

## 1.0.1

- Removed environment-specific device names, DNS suffixes, device identifiers, and private-network examples that were unintentionally retained in historical documentation and regression fixtures.
- Replaced those values with clearly synthetic hostnames, identifiers, and RFC 5737 documentation addresses while preserving the tested behavior.
- Added a release-privacy regression test so the disclosed values cannot re-enter source or package artifacts unnoticed.
- Added bilingual 1.0.1 release notes and updated installation, upgrade, release, and build documentation.
- Expanded both READMEs with aligned English/German safety disclaimers covering configuration, firmware, backup/restore planning, reboot, TLS, fleet, Canary, dry-run, recovery, credential, and private-CA risks.
- Kept the 1.0.0 runtime, node contracts, dashboard behavior, TLS safeguards, and optional private-CA architecture unchanged.

## 1.0.0

- Promoted the tested 0.8.1 runtime and fail-closed TLS fleet behavior to the first stable release.
- Made the PKI broker-client contract tests portable across Windows, Linux, and macOS while retaining a real Unix-domain-socket integration test on supported platforms.
- Expanded CI to cover native Windows and macOS in addition to the existing Linux Node.js matrix.
- Added five explicit HTTPS states to every FlowFuse Dashboard device card: verified, not verified, unsupported, error and unchecked.
- Added HTTPS verified/attention/unchecked counters to the overview tile.
- Reorganized the English default and German READMEs around a beginner-safe quick start, read-only first run, safe upgrade and dashboard workflow.
- Rewrote both example guides with exact Dashboard Link-node wiring, expected output, mutation warnings and troubleshooting.
- Added separate optional English/German custom-CA guides that keep the private CA key outside Node-RED and require Canary-first verification.
- Added regression coverage for card classification, overview aggregation, bilingual labels and documentation links.

## 0.8.1

- Fixed TLS fleet continuation so an explicit `failFast:false` overrides the node setting and retryable per-device errors such as `ERR_TLS_VERIFY_TIMEOUT` do not stop later selected devices.
- Added complete per-device outcomes and consistent summary/completion/lifecycle counters, including explicit `not-processed` records when a true fail-fast or cancellation leaves devices unstarted.
- Separated already-secure, unsupported, DNS-gate, deployment-failure, verification-failure and not-processed outcomes; unsupported devices are no longer generic errors.
- Made TLS certificate capability fail closed: Gen1 is unsupported, known firmware below 2.0.0 is unsupported, and Gen2+ is supported only when both certificate/key RPC methods are advertised.
- Expanded the normal fleet dashboard, Safe Change TLS view and Maintenance editor with generation, firmware, capability reason, missing RPC methods, error details, next action, counters and legend.
- Added regression coverage for timeout continuation, fail-fast override, final accounting, not-processed outcomes, capability decisions and dashboard wiring.

## 0.8.0

- Added explicit `missing-only` and `force` TLS fleet deployment modes while keeping `selected` as the backward-compatible default.
- Required explicit `allowAll:true` plus `confirm:true` for fleet-wide certificate mutations and kept all device work strictly sequential.
- Made `missing-only` skip already verified HTTPS endpoints and made `force` re-issue/redeploy for every eligible device regardless of previous state.
- Added a read-only TLS recheck after every successful deployment and retained safe status, CA/SAN/fingerprint/expiry/identity metadata.
- Exposed fleet recheck, both rollout modes, counters, per-device TLS evidence and Canary results in the normal Dashboard and Maintenance editor views.
- Added regression coverage for all-device scope gating, skip/force behavior, sequential rechecks, summaries and Dashboard wiring.

## 0.7.3

- Moved `Shelly.PutHTTPServerCert` and `Shelly.PutHTTPServerKey` PEM chunks from URL query parameters to exact JSON POST bodies, matching the successful Shelly Web UI transport.
- Enforced certificate-before-key ordering, replace-then-append chunk semantics and cumulative device `len` checks so truncated or duplicated uploads fail before reboot.
- Delayed pair acceptance until both complete files are present; intermediate `restart_required:false` responses are expected, while the final key response must be `true`.
- Validated the broker certificate/key public keys, fingerprint, configured CA signature, DNS SAN and IP SAN before device mutation, and uploaded canonical PEM blocks only.
- De-duplicated concurrent deployments per device so one in-flight deployment causes one certificate issuance.
- Gated reboot on complete matching-pair acceptance and made post-reboot success require CA trust, DNS SAN, IP SAN, fingerprint and technical device identity.
- Added regression coverage for POST transport, ordering, reconstruction, single issuance, matching-pair propagation, reboot gating and all post-reboot validation dimensions.
- Preserved config-node ID `fdf7289dd829149e`, references, Broker/CA integration, Dashboard, flows and existing working features.

## 0.7.2

- Derived the default certificate DNS SAN from the persisted inventory/device name instead of the technical Shelly device ID; `Shelly-Canary` now plans `shelly-canary.home.arpa`.
- Added deterministic DNS-safe normalization, collision detection and a documented stable `shelly-<device-id>` fallback for empty, unusable or colliding names.
- Added a fail-closed DNS gate to TLS planning and deployment. The generated DNS SAN must resolve and one resolved address must equal the current inventory IP; the gate is repeated immediately before certificate issuance.
- Retained the technical device ID for inventory keys, selection, broker request names and pre-/post-deployment device-identity verification.
- Added regression coverage for the Canary SAN/IP pair, normalization, fallback, collisions, DNS lookup failure, address mismatch and device-identity enforcement.
- Kept the existing config-node ID `fdf7289dd829149e`, references, broker/CA integration, dashboard flow and existing working flows compatible.
- Deferred an explicit supported-device fleet certificate rollout mechanic to the next version; this release remains Canary-first and does not add fleet rollout behavior.

## 0.7.1

- Fixed the config-node editor so Easy-RSA/TLS controls are captured from their live inputs without reapplying migration defaults during save.
- Preserved `tlsAutomationEnabled: true`, custom DNS suffixes such as `home.arpa`, and every other Easy-RSA setting through save, flow serialization/export and editor reload.
- Added regression coverage for the existing config-node ID `fdf7289dd829149e`, its Discovery/Monitor/Maintenance references, runtime normalization and the 0.7.0 migration path.
- Kept Discovery, Maintenance, Monitor, Dashboard, PKI broker and public-CA behavior unchanged.

## 0.7.0

- Added opt-in Easy-RSA HTTPS certificate planning, confirmed sequential deployment and renewal actions through the existing Maintenance node.
- Added a Unix-socket PKI broker client, capability-based certificate planner, fresh-backup gate, chunked certificate/key upload, controlled reboot and CA/hostname/SAN/fingerprint/device-identity verification.
- Added Raspberry Pi host installer, systemd broker, independent canary helper, Compose override and German operations/acceptance documentation.
- Kept the CA private key outside Node-RED and left Enhanced Security/mTLS disabled for a recoverable pilot.
- Excluded `config.sys.cfg_rev` from semantic drift while retaining its baseline/current revision evidence as a capture trigger.
- Returned understandable negative backup capability plans during dry runs and added bilingual dashboard explanations.
- Repaired empty dashboard toasts with non-empty success/warning/error fallbacks and authoritative terminal maintenance outcomes.
- Preserved existing node types, config-node IDs, `admin` references and output wiring; TLS settings migrate disabled by default.

## 0.6.1

- Fixed migration/editor validation so persisted 0.5.x config nodes remain valid when 0.6.x numeric properties are absent; existing discovery `admin` references and config-node IDs are preserved.
- Missing legacy numbers continue to receive documented defaults, while non-empty malformed values remain invalid.
- Added bilingual inline purpose/default/unit/impact help for all 0.6.x transport, TLS, credential, backup, snapshot and desired-state settings.
- Added the trusted-CA credential editor, and exposed existing backup chunk-size and post-reboot wait settings.
- Added editor-level regression coverage for upgrading and explicitly re-selecting an existing discovery/config reference.
- Updated the English/German READMEs, Message API documentation and release notes.

## 0.6.0

* Split the runtime foundation into focused repositories/services, an explicit operation coordinator and a serialized/coalescing persistence queue while retaining public node compatibility.
* Added per-device credential profiles, HTTP/HTTPS policy, CA/fingerprint verification, digest nonce reuse/counters, per-device request serialization and bounded 408/429/5xx retry/backoff.
* Added reconnect-based OTA terminal reconciliation (`succeeded`, `failed-old-version`, `indeterminate`, `timed-out`).
* Added capability-gated, encrypted native Shelly backup with rolling reboot, chunked download, SHA-256, atomic filesystem storage, separate keys, retention and freshness.
* Added preview-only restore planning with model/application/key checks and explicit network/authentication/counter/reboot warnings.
* Added secret-redacted canonical configuration snapshots, optional schedule/webhook/KVS/script hashes, baselines, class/device desired state and `configuration-drift` lifecycle observations.
* Added `backup`, `restore-plan`, `snapshot`, `drift-check` and `set-baseline` Maintenance actions plus JSON Schemas.
* Reworked bilingual first-time-user documentation and added `00-first-time-user.json` and `07-safe-change-pipeline.json` examples.

## 0.5.1

- Added configured Shelly names to inventory: Gen2+ uses `Shelly.GetDeviceInfo.name` or `Sys.GetConfig.device.name`; Gen1 uses `/settings.name`.
- Discovery and Monitor refresh names after every successful probe, including device-side renames and cleared names; inventory schema 3 migrates older entries with `name: null`.
- Added visible fallback order name → hostname/device ID → IP, with italic/muted fallback labels.
- Removed the separate all-device button list from Monitor Device Details, Maintenance Device Overview and Config Device Settings; each view now has one slim, dependency-free custom dropdown followed directly by details.
- Device dropdowns put the bold active sort key first in both selected and opened rows: `Name · Type · IP`, `Type · Name · IP`, or `IP · Name · Type`, while retaining fallback styling, ellipsis/tooltips, bounded scrolling, keyboard operation and outside-click closing.
- Added persistent per-view model/type multi-filters with All/None controls and corrected their popovers to stay left-anchored, width-bounded and fully readable inside the editor dialog; existing Maintenance status filters combine with them. Manual refresh preserves sort, type/status filters, selection and scroll.
- Added class-wide Maintenance checks, updates and reboots through editor buttons and `msg.deviceClass`, retaining dry-run, confirmation, policy, timeout and rolling-execution safeguards.
- Expanded Config class management with effective maintenance-window summaries, assigned-device membership and each member's next planned reboot.
- Separated persistent inventory from current scan evidence: `foundDevices`, `foundThisScan`, `notFoundThisScan`, `inventoryNotScanned` and per-device `lastScan` now show what a Full scan actually found without automatically deleting historical inventory.
- Added immediate `directReachable` state so failed direct probes no longer display as online while Offline notification confirmation is still pending; scheduled reboots and safety evaluation also use the latest direct result.
- Added Monitor Device Details actions **Reload all data**, bounded **Retry / Wait**, and confirmed **Remove**, including operational-state/history cleanup and explicit retention of class/override configuration for safe rediscovery.
- Recalculated finding summaries after removal and documented the code/test-based architecture review in `docs/ARCHITECTURE-REVIEW-0.5.1.md`.
- Separated device-probe failures from persistence failures so a successful manual reload is never falsely marked unreachable merely because the Context-store save failed.
- Made manual Remove transactional across inventory/history/analysis/scheduler state by rolling back in-memory deletion when persistence fails.
- Added the device name as heading and dedicated detail field, including a clear no-name hint.
- Added `device.name`/`device.hostname` to structured observations and events and made human finding/notification text lead with the device display name.
- Updated bilingual README, Node help, Message API and regression coverage.

## 0.5.0

- Added three-level device settings resolution: explicit device override, device class, then general configuration.
- Added editable Standard, Critical, Test device and Poor connection class presets plus independent per-field inheritance controls.
- Added per-device monitoring, polling cadence, offline confirmation, recovery duration, notification categories, firmware policy, automatic reboot policy, temperature thresholds, history retention, detail level and note/label.
- Added consecutive-failure Offline confirmation and minimum-offline-duration Recovery suppression while retaining technical error counts and history.
- Added additive `notify` and `deviceClass` fields to observations and emitted device events without changing existing schema identifiers or output positions.
- Added the lazy-loading, manually refreshed Device Settings configuration tab and its read-protected, no-store inventory endpoint.
- Added device class and active override information to Monitor Device Details and Maintenance Device Overview.
- Added a `notify === true` routing example and full English/German documentation and help updates.
- Existing 0.4.x configurations migrate to Standard/no overrides with concrete defaults.
- Completed per-device and per-class reboot interval, immediate/maintenance-window mode and window-time inheritance; the scheduler now demonstrably selects devices from each effective value and exposes value origins plus `scheduledFor`.
- Added persistent planned/requested/unexpected reboot classification, estimated reboot/detection times, current uptime and uptime before the last reboot to Monitor Device Details, Maintenance Device Overview and Config Device Settings.
- Added the general, migration-safe **Show beta firmware notices** option (default off). Beta-only availability remains machine-readable when off; when enabled, a notice opens only once per device and beta version, with persisted de-duplication.
- Added `uptimeSec`, `uptimeText` and `uptimeTextDe` to every Warning/Critical observation, finding card and temperature event, including explicit unavailable text in human summaries and notification examples.
- Expanded regression coverage for reboot-history persistence, Standard/named class inheritance, real scheduler selection, beta-notice suppression/de-duplication, bilingual uptime text and migration.

## 0.4.1

- Added immediate and maintenance-window scheduled reboot modes.
- Added configurable local maintenance-window time, default 03:00.
- Scheduled reboot success, failure, validation, recovery, and pre-reboot uptime are retained in Maintenance History.

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## 0.4.0

- Added opt-in uptime-based scheduled reboots for every reachable Shelly device.
- Added `Enable scheduled reboots` and `Time between reboots (days)` to the shared configuration node; the safe defaults are disabled and 7 days.
- Scheduled reboots run sequentially, wait for device recovery, respect maintenance locks, skip offline devices and devices without uptime, and persist per-device outcomes.
- Added scheduled-reboot status and lifecycle events plus maintenance device-overview fields for uptime, due time, last attempt and last result.
- Added `msg.action` values `scheduled-reboot-check` and `scheduled-reboot-now` to the maintenance node.
- Existing 0.3.0 configurations migrate with concrete defaults and do not enable reboots automatically.

## [Unreleased]

## [0.3.0] - 2026-10-03

### Added

- Unified `msg.action` contract for Discovery, Monitor and Maintenance with start/run, cancel and read-only status actions; Monitor also supports runtime enable/disable of periodic polling.
- Start and Cancel controls in each deployed operational node's editor dialog, backed by an authenticated Node-RED admin endpoint.
- Run IDs, common lifecycle schema, explicit started/running/cancel-requested/cancelled/completed/completed-with-issues/failed states, and discovery/monitor progress records.
- Abort propagation through bounded discovery/monitor work, HTTP requests, firmware checks, post-restart validation and maintenance stagger waits.
- Complete English/German Message API documentation, expanded Node-RED help and complete importable bilingual operation flows with notification routing and a core-node HTTP dashboard.
- Regression tests for actions, editor controls/endpoints, progress, cancellation consistency, low-level abort behavior and example-flow integrity.
- On-demand **Current Findings / Aktuelle Befunde** monitor-editor view through a `shelly-admin.read`-protected Admin endpoint, plus additive `summaryText`, `findingsSummary`, and grouped `cards` outputs.
- Two-phase firmware update planning with explicit `checked`, `eligible`, `skipped`, `updated`, `failed`, and `timeouts` counters and compact `plannedUpdates` dry-run output.
- Regression coverage for normal zero-power/off phases, cyclic load profiles, first load after a zero baseline, sustained active-load deviations, correlated electrical de-duplication, eligibility-only updates, no-wait skips, findings summaries, and protected editor loading.
- Functional Monitor editor navigation with visible Settings, Current Findings, History and Device Details tabs; result views load once per open dialog and then only on explicit Refresh, with preserved scroll/device selection where possible and explicit loading, error and empty states.
- `shelly-admin.read`-protected, no-store History and Device Details endpoints with bounded human-readable transitions, safe inventory fields, resolved errors and compact per-device baselines.
- Separate Firmware, Temperature, Offline/Recovery, Trends, Resources and Electrical card groups, localized titles/explanations, Critical/Warning/Info/Cleared styling and additive `humanSummary` output metadata.
- Browser-behavior regression tests that click every result tab, verify panel switching and endpoint calls, and exercise loading, error, empty and rendered-finding states in English plus localization contract checks for German.
- Functional bilingual Maintenance editor navigation with Settings, Current Status, Device Overview and History; policy-aware per-device firmware/check/update/error/recovery fields, filters, bounded persisted run history and `shelly-admin.read`-protected no-store endpoints.
- Regression coverage proving that Monitor and Maintenance tabs do not schedule periodic editor refresh, load only on first selection/reopen/manual Refresh, keep filters/selection/scroll where possible and render missing values as Not available/Nicht verfügbar.

### Changed

- Cancelled full scans retain completed probes without advancing the full-scan completion timestamp or treating unstarted targets as unreachable.
- Cancelled monitor cycles retain completed device results but skip fleet anomaly evaluation on an incomplete sample.
- Maintenance completion now also exposes the common lifecycle/state contract while retaining the 0.2.0 result and completion structures.
- Firmware updates check all selected devices first and then run update/stagger/restart validation only for policy-eligible candidates; Stable-only beta/no-update devices finish immediately with `no-policy-eligible-update`.
- Electrical baselines separate normal off samples from active-load history, require longer confirmation, and consolidate correlated `powerW`/`energyRateWhPerHour` findings.

### Compatibility and safety

- Existing node types, three-output wiring, state schema 2, Gen1–Gen4 support, history/baselines, recovery, anomaly categories, Stable/Beta policy and temperature safety behavior remain intact.
- Real update/reboot retains exact-selection/allow-all, dry-run and confirmation gates. Device-side operations already accepted before cancellation are not claimed to be rolled back.

## [0.2.0] - 2026-10-02

### Added

- State schema 2 with section-isolated migration of 0.1.x inventory, history, temperature/anomaly state, errors and Context-store use.
- History schema 2 with sparse raw samples, aggregate buckets, age/count/byte limits, save-time compaction and coverage/missing/warm-up metadata.
- Robust device baselines using median, MAD and percentiles, segmented by firmware and configuration revision.
- Conservative peer groups based on generation, model/model-code, profile, capabilities and optional firmware major version, with a default minimum group size of three.
- Latency, temperature, restart-pattern, RAM/filesystem, power, voltage and energy-counter/rate observations, including possible fleet-wide network-factor correlation.
- Observation Schema 2 lifecycle fields: `opened`, `present`, `updated`, `cleared` and `suppressed`, with baseline, peer comparison, confidence, data quality, reasons and disclaimers.
- Monitor output modes for current state, transitions, or both, plus expanded online/offline/warning/critical/anomaly/firmware/warm-up status.
- Conservative, Balanced, Sensitive and Custom profiles and separately enabled observation categories in the bilingual configuration editor.
- Migration, synthetic long-term, lifecycle, peer, history-bound, missing-data, restart and config-default regression tests.

### Changed

- Recovery now closes one active error exactly once, preserves occurrence count/timestamps and persists the resolution reason in `lastResolvedError`.
- Firmware/update/reboot validation shares the same recovery lifecycle and records expected-restart markers.
- Empty legacy numeric config values receive visible documented defaults and are saved as concrete numbers; `firmwareCheckTimeoutMs: ""` migrates to `2500`.
- Temperature trends are separate from static safety warning/critical/hardware-overtemperature classification.

### Compatibility and safety

- Existing node types, output counts, Gen1–Gen4 handling, Stable/Beta policy, Context API persistence, structured errors and exact-device shutdown opt-in remain intact.
- No MQTT dependency, automatic re-enable, opaque health grade, defect claim or guaranteed failure prediction was introduced.

## [0.1.4.1] - 2026-10-02

### Fixed

- Preserved the configuration node's `firmwareCheckTimeoutMs` value unchanged, in milliseconds, through the maintenance node, runtime, complete-check guard, Shelly client and Gen1/Gen2+ HTTP requests.
- Removed the firmware-check dependency on the update/reboot device timeout and remaining maintenance-run deadline, preventing configured 5000 ms checks from being reduced to values such as 45 ms, 50 ms or 250 ms.
- Normalized firmware timeout errors to the effective configured value and exposed that same value in status, structured progress, error output, result and completion data.
- Kept read-only firmware checks running through every selected device after individual timeouts or other device errors; `failFast` and the mutating-run deadline remain limited to update/reboot work, while explicit abort remains available.

### Added

- Added regression coverage for exact 5000 ms propagation, no scaling, responses lasting longer than 250 ms, Gen1 multi-request propagation, timeout-message consistency and full processed/total completion after an individual timeout.

## [0.1.4] - 2026-10-02

### Fixed

- Firmware-check device errors and timeouts no longer stop the remaining devices, even when the legacy update/reboot `failFast` option is enabled.
- A firmware run is reported as complete only after every selected device has a result; explicit aborts, whole-run deadlines and update/reboot fail-fast stops are reported as controlled termination with an unprocessed count.
- Maintenance status and progress now consistently show processed/total, eligible updates, timeouts and non-timeout errors instead of stopping at the first timeout.
- A successful direct request after `ETIMEDOUT` clears the active `lastError`, records it as resolved in `lastResolvedError`, and emits a cleared recovery observation without removing the inventory entry.

### Added

- Added the configuration-node field **Firmware Check Timeout (ms)** with a documented 2500 ms default and an enforced 250–60000 ms range.
- Propagated the firmware timeout to Gen1 and Gen2+ firmware API requests and the complete per-device check guard; optional `msg.firmwareCheckTimeoutMs` override is supported.
- Added a structured `completion` record listing checked devices, available updates, timeouts, errors, unprocessed devices and controlled termination details.
- Added English/German editor labels, help text, README documentation, examples and regression tests for the new timeout, timeout/error continuation, full processing and recovery/error cleanup.

### Compatibility and safety

- Retained Stable-only as the default firmware policy and preserved explicit Allow-beta behavior.
- Retained Context-store-only persistence, Gen1-to-Gen4 discovery, firmware observations, temperature hysteresis/cooldown/consecutive-sample controls, structured outputs and inventory retention.

## [0.1.3] - 2026-10-02

### Fixed

- Interpolated status and warning parameters after Node-RED translation so no visible `{{...}}` placeholders remain in Discovery, Monitor, Maintenance, Config or Context-store messages.
- Added hard wall-clock limits around device HTTP requests and maintenance work so firmware checks cannot leave the run lock permanently active.
- Released the shared maintenance lock on success, error and timeout, while returning structured `ERR_BUSY` details for a concurrent trigger.
- Removed rollout stagger delays from read-only firmware checks; staggering remains active for updates and reboots.
- Kept timed-out devices in persistent inventory while retaining retryable technical errors and emitting offline/recovered observations.
- Distinguished Stable and Beta firmware availability so beta-only releases are not eligible under the default Stable-only policy.

### Added

- Added structured maintenance start, per-device, waiting, completion, timeout and final progress records with checked devices, Stable/Beta availability, policy-eligible updates, failures and timeouts.
- Added configurable Stable-only/Allow-beta firmware policy and per-device/whole-run maintenance timeouts.
- Added policy-aware firmware, offline/recovered, restart and temperature observations to monitor output; existing baseline-driven Wi-Fi and latency observations remain active when enough data exists.
- Added explicit cached-inventory Discovery status and richer online/offline/warning/critical Monitor status.
- Added documented temperature defaults, separate hardware-overtemperature classification, hysteresis, cooldown and minimum-observation state handling.
- Added regression tests for interpolation, status rendering, maintenance locking and release, timeout completion, progress, firmware policy, availability transitions and temperature classification.

### Compatibility and safety

- Retained Node-RED Context API-only persistence, actual-store enumeration, durable `file` store reporting, persistent inventory, generation 1–4 discovery through the Gen1/Gen2+ APIs, structured outputs and no built-in MQTT dependency.
- Retained exact-device opt-in for automatic temperature shutdown, no automatic re-enable, and the certified-fire-protection disclaimer.

## [0.1.1] - 2026-10-02

### Fixed

- Prevented `TypeError: node._ is not a function` during asynchronous configuration-runtime readiness by using guarded Node-RED translation with an English fallback.
- Contained exceptions and rejected promises from runtime event listeners, input handlers, scheduled callbacks, startup timers, persistence saves and initialization so a node failure cannot escape as an unhandled process-level exception.
- Resolved default Context-store aliases before classifying durability.

### Added

- Added an authenticated editor endpoint and dropdown populated with the Context stores actually configured in Node-RED.
- Added localized editor and runtime warnings when no `localfilesystem` store exists, when a saved store is unavailable, or when the selected store is non-durable/unverified.
- Added regression coverage for missing/broken translation functions, throwing runtime listeners, rejected initialization, guarded callbacks, Context-store enumeration and English/German locale parity.

### Security

- Persistence remains restricted to the supported `node.context().get/set` API; the editor endpoint exposes store names and module classifications only and performs no direct access to private Node-RED files.

## [0.1.0] - 2026-10-02

### Added

- Modular Node-RED configuration, discovery, monitoring and maintenance nodes.
- Automatic local IPv4 subnet detection and manual CIDR/range/address targets with safety limits.
- Shelly Gen1 and Gen2+ probing, normalization, model/type evidence and health extraction.
- Inventory persistence through named Node-RED Context stores, verified fallback and durability reporting.
- Incremental startup validation with periodic/explicit full inventory scans.
- Bounded raw history, time-bucket aggregation and change-aware warm-up.
- Transparent median/MAD anomaly hints, peer comparison, data quality, hysteresis and cooldown.
- Temperature notification and exact-device opt-in shutdown with no automatic re-enable.
- Firmware checks, dry-run, confirmation gates, sequential updates and conditional reboots.
- Complete English and German editor labels, runtime messages, help and README documentation.
- Tests, ESLint configuration, examples and GitHub Actions for CI and npm publishing preparation.

[Unreleased]: https://github.com/impact0815/node-red-contrib-shelly-admin/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/impact0815/node-red-contrib-shelly-admin/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/impact0815/node-red-contrib-shelly-admin/compare/v0.1.4.1...v0.2.0
[0.1.4.1]: https://github.com/impact0815/node-red-contrib-shelly-admin/compare/v0.1.4...v0.1.4.1
[0.1.4]: https://github.com/impact0815/node-red-contrib-shelly-admin/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/impact0815/node-red-contrib-shelly-admin/compare/v0.1.1...v0.1.3
[0.1.1]: https://github.com/impact0815/node-red-contrib-shelly-admin/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/impact0815/node-red-contrib-shelly-admin/releases/tag/v0.1.0

### 1.0.7 historical floor metadata and Dashboard update
Local optional floor is stored alongside existing display name and room under the stable ID, without changing Shelly names or categories. The full FlowFuse example gains floor/room/category/status filters, sorting and grouping while retaining TLS, backups, maintenance, power and Findings. Verify regression tests, install from TGZ and run the mandatory release privacy audit before any publication. No publication has been performed.

## 1.0.7 historical: category-scoped Dashboard Crit

Added a persistent, independently configurable `dashboardCritical` boolean per category, backwards-compatible migration from stable category IDs, settings-copy behavior, and matching Dashboard UI/server-side switching protection. Updated both dashboard examples, bilingual docs and regressions. Historical development note (release later completed).

The 1.0.7 category editor now has a single prominent selector, contextual policy heading, separate management actions and conditional device transfer. All persisted category fields keep their existing format; dashboard Critical is a per-category boolean.

### 1.1.0 corrected candidate (2026-12-13)

- Restored Security transport-setting placement; repaired localized EN/DE MQTT and maintenance detail labels.
- Decoupled MQTT read-only actual-state preview from target-profile validation, with no write capability for incomplete desired state.
- Enriched MQTT result details and added prevention/regression tests for status, locale and tab placement. No publication.
