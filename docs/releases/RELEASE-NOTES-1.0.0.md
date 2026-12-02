# @impact0815/node-red-contrib-shelly-admin 1.0.0

## Purpose

1.0.0 marks the first stable release of the safety-first local Shelly administration package. It promotes the tested 0.8.1 runtime and fleet-TLS behavior without weakening any maintenance, confirmation, capability, DNS, backup, or post-deployment verification gate.

## Visible HTTPS status

The 1.0.0 FlowFuse Dashboard shows HTTPS state directly on every device card:

- **HTTPS verified** — the latest retained result is fully verified;
- **HTTPS not verified** — capability/evidence exists but full verification does not;
- **HTTPS unsupported** — capability checks fail closed;
- **HTTPS error** — DNS, deployment, or post-deployment verification failed; and
- **HTTPS unchecked** — no TLS evidence has been recorded.

The overview tile also counts verified, unsupported, attention, and unchecked devices. The detailed view remains the authoritative place for CA trust, SANs, fingerprint, expiry, identity, capability reason, missing RPC methods, error details, and the next action.

## Documentation

- Reorganized the English default README and German README around a beginner-safe quick start, read-only first run, backup-before-change workflow, dashboard import, safe upgrade, and operational limits.
- Rewrote the English and German example guides with exact FlowFuse Link-node wiring, expected first-run output, mutation warnings, and troubleshooting.
- Moved custom-CA onboarding into separate, clearly optional English and German guides. The guides keep the private CA key outside Node-RED and require a read-only Canary plan, supervised Canary deployment, and independent HTTPS verification.
- Retained the deeper legacy German Easy-RSA operations reference and acceptance tests.

## Stable runtime baseline

1.0.0 includes the 0.8.1 fleet-continuation and capability corrections:

- explicit `failFast:false` continues after a per-device error;
- `failFast:true` marks every unstarted device `not-processed`;
- per-device outcomes and selected/processed/completed/failed/unsupported/verified/rechecked/unprocessed counters remain auditable;
- Gen1 is unsupported, known firmware below 2.0.0 is unsupported, and Gen2+ requires both certificate/key RPC methods;
- `missing-only` skips already verified HTTPS and `force` reissues every eligible device;
- all device changes remain strictly sequential; and
- successful deployment is followed by a fresh read-only TLS recheck.

## Cross-platform release verification

- The broker-client HTTP contract tests are portable and run on native Windows, Linux, and macOS without creating a Unix-domain socket.
- A separate integration test still exercises the real Unix-domain socket on Linux and macOS; only that integration test is skipped on native Windows.
- The production broker transport remains Unix-socket-only and continues to default to `/run/shelly-pki/broker.sock`.
- CI now verifies Node.js 18, 20, and 22 on Linux plus Node.js 22 on native Windows and macOS.

## Compatibility and upgrade

- Existing node types, config-node IDs/references, three-output contracts, Context state, inventory, history, and flows remain compatible.
- Keep the existing config node when upgrading from 0.8.x.
- Import the new `examples/08-dashboard-safe-change-tls.json` to receive the card labels; npm cannot modify a previously imported flow.
- FlowFuse Dashboard remains optional.
- Private-CA automation remains optional and disabled by default.

## Verification boundary

The release is fully covered by the automated lint, regression, package-content, JSON, and release-build checks listed in `BUILD-INFO.md`. This build environment cannot perform a hardware-in-the-loop run. Users must still verify one non-critical, physically recoverable device before a fleet rollout and should use the read-only fleet recheck before `missing-only`.
