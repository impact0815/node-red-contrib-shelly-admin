# @impact0815/node-red-contrib-shelly-admin 0.8.1

## Purpose

0.8.1 is a patch release for the 0.8.0 sequential TLS fleet rollout. It fixes a run in which 27 devices were selected but processing stopped after 23 when one device returned `ERR_TLS_VERIFY_TIMEOUT`, leaving four devices unprocessed even though the message requested `failFast:false`.

## Fleet continuation and accounting

- An explicit message-level `failFast:false` now overrides a Maintenance node whose editor setting is `true`; the previous boolean-OR expression could silently turn the requested value back on.
- The TLS runtime treats only `failFast:true` as stop-on-first-failure. A retryable per-device verification failure is recorded and the next selected device is processed.
- Rollout remains strictly sequential with `maxSimultaneouslyUnavailable:1`.
- Final results include one outcome for every selected device. When a run intentionally stops early, unstarted devices use `status:"not-processed"` and `outcome:"not-processed"` instead of disappearing from the result.
- `summary`, `completion`, progress and final lifecycle data now consistently expose `selected`, `processed`, `completed`, `updated`, `failed`, `unsupported`, `skipped`, `alreadySecure`, `verified`, `rechecked` and `unprocessed`.
- `completed` means a selected device reached a non-failed terminal outcome; `updated` is the successful certificate deployment subset. `unsupported` and `alreadySecure` are explicit subsets of `skipped`. The invariant `selected = completed + failed + unprocessed` therefore remains auditable.
- `ERR_TLS_VERIFY_TIMEOUT` is counted as a timeout as well as a failed device, without being double-counted as a generic error.
- Unsupported capability is no longer the same as a DNS gate or deployment failure. Per-device `outcome` values distinguish `already-secure`, `unsupported`, `dns-gate-failed`, `updated`, `deployment-failed`, `verification-failed` and `not-processed`.

## TLS certificate capability

TLS server-certificate support is now fail-closed and evidence-based:

- Gen1 is unsupported.
- A Gen2/Plus device with known firmware below 2.0.0 is currently unsupported and receives `reason:"firmware-below-2.0.0"`.
- Any Gen2+ device that does not advertise both `Shelly.PutHTTPServerCert` and `Shelly.PutHTTPServerKey` is unsupported and receives `reason:"methods-not-advertised"` plus the exact missing RPC methods.
- A Gen2+ device is marked supported only when both required methods are actually advertised and the known firmware is not below 2.0.0.
- Capability output includes generation, firmware, minimum firmware, explanation, required/missing methods and a next-action code.

## Dashboard and editor

`examples/08-dashboard-safe-change-tls.json` now shows:

- per-device fleet outcome, generation and firmware;
- already-secure, unsupported, failed, DNS-gate and not-processed categories;
- capability reason and exact missing RPC methods;
- deployment/verification error details;
- a useful next action for each outcome; and
- expanded counters plus a clear color legend.

The regular fleet device-detail view and the Safe Change/TLS fleet view use the same outcome data. The Maintenance editor also exposes capability, firmware minimum, missing RPC methods, DNS-gate result and next action. Unsupported devices are not reported as generic deployment errors.

## Regression coverage

New tests verify:

- continuation after retryable `ERR_TLS_VERIFY_TIMEOUT` with `failFast:false`;
- message-level `failFast:false` overriding a true editor setting;
- exact final summary, completion and lifecycle accounting;
- explicit not-processed records for a real fail-fast stop;
- Gen1, pre-2.0.0, missing-RPC and supported capability decisions; and
- dashboard outcome categories, explanations, counters, legend and next actions.

## Compatibility and safety

- Version: `0.8.0` → `0.8.1` (patch only).
- Existing node types, config-node IDs, `admin` references, dashboard node IDs and the three-output contract are unchanged.
- Fleet mutation still requires `allowAll:true`, `confirm:true` and sequential processing.
- DNS-to-inventory-IP validation, fresh-backup gating, certificate/key reconstruction, reboot gate and post-reboot CA/SAN/fingerprint/device-identity validation remain mandatory.
- Hardware-in-the-loop fleet execution was not possible in the build container. Run the read-only fleet check first and supervise the first 0.8.1 `missing-only` rollout.
