# Build and release information — 1.1.0

Version: 1.1.0 (minor release). Build date: 2026-12-22. Status: release.

Scope: MQTT administration for Gen1 (allowlisted models) and Gen2–Gen4 with trusted brokers and guarded, confirmed writes; Maintenance/configuration Security tabs; off-site backups (editor **Backups** tab: download, passphrase-protected recovery-key export, check and confirmed import; read-only maintenance action `backup-list`); monitoring corrections (findings retention, run-start due stamps, idle-run persistence, scheduler safety) and per-run settings caching; Dashboard example 08 with **Stored backups** overview, plain step labels and translated run labels; release gate for links, version suffixes and status wording; fleet firmware summary with configurable notification frequency; maintenance-lock release fix (phantom active run after `ERR_BUSY`) and dashboard busy/blocked notices; firmware/reboot progress card with locked controls and cancel in Dashboard example 08.

Automated validation of this build (Linux, Node.js v24.22.1 / npm 11.21.2):

- Lint passed.
- Node.js tests: 522 passed, 0 failed, 0 skipped.
- Release status gate (source, npm pack, distribution) and secret/privacy audit (source, npm pack, distribution) passed with no unallowlisted findings.
- Release assets in `dist/` with `SHA256SUMS-1.1.0.txt`.

Not covered by automated tests: real Shelly devices and brokers, the Node-RED editor and Dashboard 2 in a real browser, Windows/macOS CI, and restoring a backup onto a device (not implemented; restore remains a preview). See the manual validation list in [RELEASE.md](RELEASE.md).

# Build and release information — 1.0.9 (2026-12-12)

Version: 1.0.9
Scope: documentation/release-gate patch based on 1.0.8 (reported published to npm by operator). No application feature changes; MQTT work originally deferred to 1.0.9 remains outstanding and is rescheduled.
The operator confirmed a successful real-world fleet rotation and Node-RED restart persistence; these observations do not validate every Gen1–Gen4 firmware or the optional config-sync/401-fallback path.
Local 1.0.9 validation (Linux, 2026-12-12, Node.js v24.22.1 / npm 11.21.2): `npm ci --offline`, lint, **397 Node.js tests passed, 0 failed/skipped**, experimental coverage 83.15% lines / 72.43% branches / 82.60% functions; mandatory source/npm-pack consistency and secret/privacy gates and exact distribution ZIP+TGZ status gate passed. Generated **10** assets; release privacy audit checked 237 source, 161 packed and 635 distribution text files, with 433 explicitly allowlisted synthetic findings (no unallowlisted findings). Independently verified 1.0.9 package installation and archive structures. Native Windows/macOS CI was not run locally and must pass after an operator pushes this patch. npm publication and any remote mutation were not performed here.

Run `npm run release:build` to repeat the checks and verify `SHA256SUMS-1.0.9.txt`; these local tests do not attest device behavior beyond the reported field tests.

## Historical 1.0.8 development verification (not the 1.0.9 test run)

Source: prepublication 1.0.8 candidate had credential synchronization and guarded HTTP-401 fallback corrections. User reported successful fleet rotation on an earlier field build; hardware acceptance of *this exact* bundle after the later UI fixes and restart/config-sync path remains an operator gate. MQTT was originally deferred to 1.0.9, now used exclusively for the documentation/release-gate patch; MQTT implementation remains deferred to a later feature release.

The following sections preserve earlier 1.0.8 and 1.0.7 development verification as historical context. They are not 1.0.9 test counts; the latest checks must be rerun for 1.0.9 with `npm run release:build`.


## 1.0.8 credential-sync and HTTP-401 fallback development verification

- 2026-12-12, Linux Node.js v24.22.1 / npm 11.21.2: 386/386 Node.js tests passed, 0 failed/skipped; dependency-free lint passed. Experimental coverage: 83.04% lines, 72.29% branches, 82.33% functions.
- `npm run release:build` passed the mandatory source + exact npm-pack + distribution archives/JSON + secrets/privacy scans (226 source, 154 packed, 606 distribution text files; 141 JSON files scanned; synthetic allowlist entries separately accounted for).
- New tests cover default-profile inheritance, IP-to-stable-ID discovery, authenticated request/control use, verified-401 one-shot fallback on unchanged HTTPS endpoint, no retry on non-401/TLS/timeouts/403, per-device serialized credential saves, store failure, concurrent/partial device outcomes and encrypted credential record replay into a new resolver.
- Local unit tests cannot attest the installed Node-RED engine's on-disk credential flush semantics or physical Shelly firmware support; later paths need separate firmware-specific checking; the operator reported successful fleet rotation and credential persistence across Node-RED restarts.

## Verification for this 1.0.8 candidate

- On Linux / Node 24.22.1 / npm 11.21.2, `npm ci`, lint, **375/375** Node.js tests, and `npm run test:coverage` passed (82.95% lines, 72.20% branches, 82.22% functions overall).
- `npm run release:build` passed source, exact npm-pack, ZIP/distribution, Secret/Privacy and SHA-256 manifest gates, generating **10** files (9 payloads plus manifest).
- `npm publish --dry-run --access public --registry=https://registry.npmjs.org` completed with the prepublishOnly check and without publication. The unauthenticated-login warning is expected for the local dry run and does not validate npm owner permissions/OIDC credentials.
- The Windows CI matrix and regression tests cover native npm resolver, Windows shim paths, archive path spacing and cross-platform ZIP output, but **native Windows and macOS runners were not executed in this workspace**; CI must pass on GitHub before release.
- A real fleet rotation and restart persistence were confirmed by the operator; the later optional general-config sync and fallback paths and additional firmware still require separate checks.
- These historical local 1.0.8 build results did not themselves modify or validate GitHub/npm state. The operator subsequently confirmed npm publication of 1.0.8.

# Historical 1.0.7 build and verification information

Build date: 2026-12-11
Historical version: 1.0.7
Source baseline: published 1.0.6 release archive `impact0815-node-red-contrib-shelly-admin-1.0.6-release.zip`
Node.js used for local verification: v24.22.1
npm used for local verification: 11.21.2

## Compatibility retained

- Existing Node-RED node type names, configuration-node IDs and `admin` references are unchanged.
- State schema 2, inventory schema 3, history schema 2, observation schema 2, lifecycle schema 1, backup-manifest schema 1, configuration-snapshot schema 1 and OTA-reconciliation schema 1 remain compatible. The protected editor snapshot advances additively to device-settings schema 3 and category definitions use schema 1.
- The four published category IDs, existing device assignments, config-node IDs, `admin` references, per-device overrides, credentials, inventory, history, findings and runtime state are preserved automatically.
- Node.js `>=18` remains declared for the 1.0.x line; Node.js 20+ is recommended because 18 is end-of-life.

## Completed automated verification

- Dependency-free JavaScript/JSON lint plus Python AST and shell syntax validation.
- Dependency-free lint validated 128 source files and JSON examples.
- 301 Node.js regression tests passed; 0 failed, skipped, cancelled or todo.
- Historical experimental coverage (pre-floor draft): 83.17% lines, 70.56% branches and 81.78% functions; not re-measured for the floor extension. The measured set includes the HTTP/TLS hotfix, Dashboard availability reconciliation, category-editor synchronization, lint, npm-pack, import-safe release-build, and self-contained ZIP helpers loaded by their regression tests.
- Release ZIP creation, verification and audit extraction use only Node.js built-ins. Tests cover deterministic hashes, UTF-8/safe forward-slash names, expected source/release entries, embedded TGZ bytes, extraction, unsafe roots, and project/output/dist paths with spaces.
- Release building and release auditing share one cross-platform npm resolver. Build regression tests cover Windows Node/npm JavaScript CLI execution, `npm.cmd` fallback, exact `pack --pack-destination` arguments, inherited output, and spaced project/dist paths.
- Native Windows npm 11 empty-array pack output is covered: the audit resolves exactly one TGZ from its fresh private destination, rejects no/ambiguous tarballs, unpacks the resolved bytes, and still detects package-only secrets.
- Windows npm execution is regression-tested for `npm_execpath` JavaScript CLIs, `npm.cmd`/batch shims, extensionless npm shims, paths with spaces, and exact `npm pack` argument preservation. POSIX remains shell-free.
- Windows/PowerShell lint compatibility is regression-tested: shell contents are streamed to `bash -n -s`, no native `C:\...` path is passed to Git Bash, and real shell syntax failures still fail the gate.
- Mandatory release audit passed for repository source and exact `npm pack --ignore-scripts` contents.
- The preceding 1.0.7 room draft passed `npm publish --dry-run`; for this floor update the confirmed checks are `npm run release:build` (including tests and three-scope secret/privacy gate), archive checks and an isolated offline TGZ install.
- npm pack inventory: 140 files, approximately 522 kB packed, 1.9 MB unpacked. No npm publish action was performed during this floor update.
- Source and package audit includes private-key variants, Authorization secrets, provider tokens, JWTs, URL credentials, populated secret fields, sensitive files, backups, email addresses, RFC1918/private DNS/MAC/device identifiers and optional local environment values.
- Synthetic fixtures are admitted only by rule-specific, path-specific allowlist entries carrying a reason.
- HTTPS automatic-protocol regression verifies fail-closed TLS/certificate handling and reachability-only HTTP fallback with recorded downgrade evidence.
- Node.js 24 HTTP/HTTPS regression verifies that an undefined `checkServerIdentity` option is omitted while CA trust, default/custom hostname verification and SHA-256 fingerprint pinning remain enforced.
- Dashboard regression verifies both supplied flows against 28 stored versus 27 monitored devices, valid 0/0 poll counters, all five alert lifecycles, positive complete work counters, genuine offline devices, non-availability findings, cancellations, runtime errors, issue states and structurally incomplete snapshots.
- TLS upload regression verifies `keyTransport` reporting for device-private-key bootstrap.
- Node-RED admin-route regression verifies HTTP 403 when permission middleware is unavailable.
- PKI broker regression verifies optional `SO_PEERCRED` UID restrictions and DNS/IP SAN scope controls.
- CI and publication workflows use immutable action commits; publication uses npm Trusted Publishing/OIDC and provenance without `NPM_TOKEN`.
- The included publication workflow is regression-checked for Node.js 24, `npm ci`, the mandatory source/package gate, publication dry-run, Trusted Publishing/OIDC, provenance, and absence of long-lived npm tokens.
- Every supplied Function node has an Info contract; every example has a guide/comment node; security-sensitive runtime modules have module/security-boundary comments.
- English and German READMEs lead with an aligned Shelly-user feature tour covering fleet inventory, health, Dashboard, measurements, findings, firmware, backups, drift, scheduled care, authentication, optional HTTPS and local operation; safety guidance remains directly adjacent.
- Floor regression covers editable floor suggestions, stable categories and IDs, independent room clearing, real Dashboard filter/sort/group behavior, both examples and the three selectors.
- Category and identity regression covers lossless 1.0.6 migration, stable IDs, editable category names, immediate `Order / delete` synchronization for the rename-then-add fifth-category workflow, ordering, the ten-category ceiling, settings-only copies, occupied-category reassignment, per-device override preservation, local display-name/room normalization, raw-name preservation, inventory/observation/maintenance propagation, Dashboard use and editor controls. Device dropdown regression checks room labels, unassigned-room fallback, selected values, tooltips, stable IDs, and all sort modes in the Config, Monitor and Maintenance editors.
- Built TGZ, source ZIP, release ZIP, Dashboard JSON, category example and bilingual release notes are re-opened by the final audit and covered by `SHA256SUMS-1.0.7.txt`.

## Environment limitations

- No hardware-in-the-loop Shelly test was available in this container.
- Native backup/restore must be piloted on devices that advertise the required firmware 2.2 backup RPC methods.
- No live Easy-RSA issuance/upload/reboot/HTTPS validation or fleet certificate rollout was run. Start with read-only checks and one non-critical, physically recoverable Canary device.
- Native Windows and macOS runners were not available locally; the CI matrix covers Linux Node.js 18/20/22/24, native Windows Node.js 22/24, and native macOS Node.js 22.
- Restore remains preview-only; automatic restore execution is not implemented.

Operational recommendation: use Stable-only, dry-run, exact pilot selection, encrypted backups, stable power/network, authorized scan ranges, an isolated trusted network for first private-key bootstrap, and supervised sequential rollout. Complete representative Gen1/Gen2/Gen3/Gen4 hardware tests before broad production use.


## Optional floors and the updated Dashboard (introduced in 1.0.7)

The **Device settings** editor now stores `floor` in the existing per-device `deviceSettings` map, alongside `displayName` and `room`. All three values are presentation-only and keyed by the unchanged Shelly ID; none is pushed to the Shelly device. Floor is optional, max. 80 characters. The input is an editable datalist with initial suggestions `KG`, `EG`, `OG`, `DG`, `Sonstige` and all previously used custom floors. No floor taxonomy or building administrator is required. A room name can occur on more than one floor. An empty floor means *Not assigned*. Legacy 1.0.6/earlier or 1.0.7 configs without a `floor` load with an empty floor, keeping original room, category, name, IP, credentials and device ID. Clearing a floor removes the floor assignment on the next inventory refresh, not the room or name.

The complete importable FlowFuse Dashboard 2 example, `08-dashboard-safe-change-tls-1.0.7.json`, consumes `displayName`, `room`, `floor`, `categoryName` and unchanged `name`. It retains the previous TLS, safe-change, firmware, backup/restore planning, power, health and Findings components and guards. You can search the local name, original name, floor, room, model, category or IP; use independent floor/room/category/status filters; sort by name, floor, room, device category, status or numeric IP; and group cards by floor or by floor-qualified room (two bathrooms on separate floors remain distinct). The existing hardware-type, generation, firmware, power and other controls remain. Unassigned floors/rooms are shown as such and are filterable. The Node-RED Config, Monitor and Maintenance selectors show `Floor: ...`/`Etage: ...` only when set, followed by the room, while selection remains based on the stable ID.

For an existing Dashboard, **export and disable** the old tab before importing the replacement; avoid parallel copies. On the imported `Shelly HTTP (authenticated)` request node, choose your existing Shelly Admin configuration; credentials are not embedded in the example. Deploy then run a read-only inventory refresh and check that the assigned floor and room are visible. Node-RED and FlowFuse Dashboard must already be installed; `@flowfuse/node-red-dashboard` is declared in the flow's `global-config`. The full release set includes a ready-to-install npm TGZ and source/release ZIPs; previous packages are available from npm. For future releases run `npm run release:build`, including the status, source, pack and distribution privacy gates.

## 1.0.7 history: category-scoped Dashboard Crit

Added a persistent, independently configurable `dashboardCritical` boolean per category, backwards-compatible migration from stable category IDs, settings-copy behavior, and matching Dashboard UI/server-side switching protection. Updated both dashboard examples, bilingual docs and regressions. Historical development note (release later completed).

The 1.0.7 category editor now has a single prominent selector, contextual policy heading, separate management actions and conditional device transfer. All persisted category fields keep their existing format; dashboard Critical is a per-category boolean.
