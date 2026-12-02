# @impact0815/node-red-contrib-shelly-admin 1.0.5

## Windows lint-gate compatibility

- Release ZIP creation and verification are now fully self-contained Node.js operations. Native Windows, Linux and macOS builds no longer require `zip`, `unzip`, WSL, Git Bash, 7-Zip or another ZIP archiver. Entry names use sorted UTF-8 forward-slash paths, fixed timestamps and traversal checks for deterministic, safe archives.
- The same ZIP reader verifies every created archive and powers the final distribution audit. Regression tests build source and release ZIPs through project/output/dist paths with spaces, verify expected entries and bytes (including the installable TGZ), extract them safely, compare deterministic hashes, and reject unsafe roots.
- `npm run release:build` now uses the same shared cross-platform npm resolver as the release audit for its real `npm pack --pack-destination` operation. Windows npm scripts use `npm_execpath` through the current Node binary, direct Windows builds support `npm.cmd`, paths with spaces remain exact, and Linux/macOS behavior is unchanged.
- Build-specific regression tests assert the Windows npm CLI and `npm.cmd` paths, exact build pack arguments, inherited output, project working directory, and spaced distribution path.
- Native Windows npm 11 can create the requested package while returning `[]` for `npm pack --json`. The audit now verifies the fresh private pack destination and accepts exactly one created TGZ as the authoritative package; zero or multiple ambiguous tarballs fail closed. The integration test still unpacks those exact bytes and detects the synthetic `pack:index.js: authorization-secret` finding.
- Exact npm-package auditing now resolves npm cross-platform. During npm scripts, the real `npm_execpath` JavaScript CLI is executed with the current Node binary; direct Windows runs use `npm.cmd` or an explicitly supplied batch shim with shell handling. This prevents `spawnSync npm ENOENT` while preserving the mandatory real `npm pack` gate.
- Regression tests cover Windows `npm-cli.js`, `npm.cmd`, extensionless npm shims, paths with spaces, and the unchanged shell-free POSIX invocation. Windows Node.js 24 is included in CI alongside the existing Windows job.
- Shell syntax validation now sends each script to `bash -n -s` through standard input instead of passing an absolute native path. This prevents Git Bash on Windows from interpreting `C:\Users\...` as `C:Users...` and failing to locate the script.
- Linux and macOS retain the same Bash syntax checks, Windows remains in the CI matrix, and regression tests cover both Windows-style paths and genuine shell syntax failures.

## Mandatory release gate and privacy hardening

- `npm run check`, `prepublishOnly`, CI, and the publish workflow now run the release audit against repository source and the exact `npm pack --ignore-scripts` contents.
- The audit rejects private keys (including encrypted, DSA, EC, RSA, and OpenSSH forms), Authorization secrets, common provider tokens, JWTs, URL credentials, populated secret fields, sensitive filenames, backup artifacts, email addresses, RFC1918 addresses, private DNS identifiers, MAC addresses, and Shelly device identifiers.
- Synthetic fixtures are accepted only through `tools/release-audit-allowlist.json`, with a path, rule, scope, and reason. Optional environment-specific values belong in the gitignored `.release-audit.local.json` or `SHELLY_RELEASE_AUDIT_FORBIDDEN_VALUES`.
- Release artifacts are rebuilt, unpacked, scanned, and covered by SHA-256 checksums.

## Transport and authorization hardening

- Automatic protocol mode no longer falls back from HTTPS to HTTP after TLS verification, certificate, authentication, abort, or application errors. Fallback is limited to explicit network/listener reachability failures and records the downgrade reason.
- TLS deployment records `keyTransport`; an HTTP private-key bootstrap produces an explicit security warning. Use only an isolated trusted local network for first bootstrap.
- Node-RED administrative routes return HTTP 403 when permission middleware is unavailable.
- The Easy-RSA broker supports optional Linux `SO_PEERCRED` UID restrictions plus DNS-suffix and IP-network SAN allowlists.

## Publishing, documentation, and compatibility

- Both READMEs now lead with a substantially expanded, Shelly-user-focused feature tour while English remains the default and German the corresponding secondary documentation. Safety guidance remains prominent immediately after the feature overview.
- npm publication uses Trusted Publishing/OIDC and provenance without a long-lived npm token; workflow actions are pinned to immutable commits.
- Historical release notes now live below `docs/releases/`; the redundant `.npmignore` and unused ESLint configuration were removed.
- Security-critical modules and supplied Function nodes now explain their purpose, input/output contract, and security assumptions. The central Dashboard examples include bilingual guidance with English as the default.
- Existing Node-RED node types, configuration-node IDs/references, credentials, flows, and public message contracts remain compatible. Node.js 18 remains accepted for the 1.0.x line, but Node.js 20 or newer is recommended because Node.js 18 is end-of-life.

## Safety

This is an unofficial community project. Administrative operations can cause device unavailability or configuration changes. Review dry-run and capability evidence, start with one non-critical recoverable Canary device, maintain a tested recovery path, and keep credentials and private CA keys out of flows, logs, screenshots, and repositories. Use at your own risk; no warranty is provided.
