# Build and verification information

Build date: 2026-12-10
Version: 1.0.6
Source baseline: complete 1.0.5 release archive `impact0815-node-red-contrib-shelly-admin-1.0.5-release.zip`
Node.js used for local verification: v24.22.1
npm used for local verification: 11.21.2

## Compatibility retained

- Existing Node-RED node type names, configuration-node IDs and `admin` references are unchanged.
- State schema 2, inventory schema 3, history schema 2, observation schema 2, lifecycle schema 1, device-settings schema 1, backup-manifest schema 1, configuration-snapshot schema 1 and OTA-reconciliation schema 1 remain compatible.
- Node.js `>=18` remains declared for the 1.0.x line; Node.js 20+ is recommended because 18 is end-of-life.

## Completed automated verification

- Dependency-free JavaScript/JSON lint plus Python AST and shell syntax validation.
- Dependency-free lint validated 125 source files and JSON examples.
- 284 Node.js regression tests passed; 0 failed, skipped, cancelled or todo.
- Experimental coverage: 87.62% lines, 70.28% branches and 85.66% functions. The measured set includes the HTTP/TLS hotfix, Dashboard availability reconciliation, lint, npm-pack, import-safe release-build, and self-contained ZIP helpers loaded by their regression tests.
- Release ZIP creation, verification and audit extraction use only Node.js built-ins. Tests cover deterministic hashes, UTF-8/safe forward-slash names, expected source/release entries, embedded TGZ bytes, extraction, unsafe roots, and project/output/dist paths with spaces.
- Release building and release auditing share one cross-platform npm resolver. Build regression tests cover Windows Node/npm JavaScript CLI execution, `npm.cmd` fallback, exact `pack --pack-destination` arguments, inherited output, and spaced project/dist paths.
- Native Windows npm 11 empty-array pack output is covered: the audit resolves exactly one TGZ from its fresh private destination, rejects no/ambiguous tarballs, unpacks the resolved bytes, and still detects package-only secrets.
- Windows npm execution is regression-tested for `npm_execpath` JavaScript CLIs, `npm.cmd`/batch shims, extensionless npm shims, paths with spaces, and exact `npm pack` argument preservation. POSIX remains shell-free.
- Windows/PowerShell lint compatibility is regression-tested: shell contents are streamed to `bash -n -s`, no native `C:\...` path is passed to Git Bash, and real shell syntax failures still fail the gate.
- Mandatory release audit passed for repository source and exact `npm pack --ignore-scripts` contents.
- `npm publish --dry-run` passed its full `prepublishOnly` lifecycle and produced the expected 1.0.6 package inventory.
- npm dry-run package inventory: 135 files, 489.9 kB packed, 1.8 MB unpacked.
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
- Built TGZ, source ZIP, release ZIP, Dashboard JSON and bilingual release notes are re-opened by the final audit and covered by `SHA256SUMS-1.0.6.txt`.

## Environment limitations

- No hardware-in-the-loop Shelly test was available in this container.
- Native backup/restore must be piloted on devices that advertise the required firmware 2.2 backup RPC methods.
- No live Easy-RSA issuance/upload/reboot/HTTPS validation or fleet certificate rollout was run. Start with read-only checks and one non-critical, physically recoverable Canary device.
- Native Windows and macOS runners were not available locally; the CI matrix covers Linux Node.js 18/20/22/24, native Windows Node.js 22/24, and native macOS Node.js 22.
- Restore remains preview-only; automatic restore execution is not implemented.

Operational recommendation: use Stable-only, dry-run, exact pilot selection, encrypted backups, stable power/network, authorized scan ranges, an isolated trusted network for first private-key bootstrap, and supervised sequential rollout. Complete representative Gen1/Gen2/Gen3/Gen4 hardware tests before broad production use.
