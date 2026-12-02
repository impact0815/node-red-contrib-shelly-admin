# @impact0815/node-red-contrib-shelly-admin 0.6.0

## Summary

0.6.0 is the **Safe Change Pipeline** test release on the path to 1.0.0. It implements the planned P0, P1 and P2 work together while retaining the existing Node-RED node types, three-output wiring, Gen1–Gen4 discovery/monitoring, device classes, firmware policy, history, anomaly and safety behavior.

## P0 — architecture, credentials, transport and OTA

- Added focused `InventoryRepository`, `DeviceProbeService`, `DiscoveryService`, `MonitorService`, `MaintenanceService`, `OperationCoordinator` and serialized/coalescing `PersistenceQueue` modules. `ShellyAdminRuntime` remains the compatibility facade.
- Added named credential profiles and per-device references by stable ID, IP, MAC or hostname. Secret profiles and optional CA data remain in Node-RED credentials; public summaries contain no passwords.
- Added HTTP/HTTPS/auto transport policy, certificate verification by default, optional CA and SHA-256 fingerprint pinning.
- Added per-origin request serialization, digest challenge caching with reusable nonce/cnonce and increasing nonce counters, stale-challenge renewal, and bounded retry/backoff for transient 408/429/5xx responses.
- Added capability discovery through `Shelly.ListMethods`.
- Added post-update `shelly-admin.ota-reconciliation/1` terminal states: `succeeded`, `failed-old-version`, `indeterminate`, and `timed-out`.
- Added JSON Schemas for maintenance input, native backup manifests and configuration snapshots.

## P1 — encrypted native backup and restore preview

- Added guarded `backup` maintenance action with capability/provisioning preflight, dry-run, exact/class/fleet selection, confirmation for real execution and sequential operation.
- Uses `Sys.CreateBackup`, explicit reboot, direct reachability/identity validation, newer-backup status confirmation and complete chunked `Sys.DownloadBackup`.
- Backup archives are atomically written and SHA-256 checked. Generated encryption keys are stored in a separate directory. Directories use mode 0700 and files mode 0600 where the platform supports POSIX permissions.
- Binary archives and encryption keys are never stored in Node-RED Context or emitted in messages.
- Added count/age retention (defaults: 10 per device, 90 days) and backup freshness (default: 30 days) in device/maintenance views.
- Added preview-only `restore-plan` action. It checks method capability, model/application compatibility and key availability and explicitly describes network/authentication, energy-counter, reboot and contact-loss risks. It never uploads or restores an archive; configuration restore is not described as firmware rollback.

## P2 — snapshots, desired state and drift

- Added canonical, secret-redacted Gen2+ configuration snapshots.
- Captures full component configuration plus schedules, webhooks, hashed KVS values and full-script hashes when the device advertises those methods.
- Added bounded snapshot persistence, accepted baselines and class/device/default desired-state templates.
- Added `snapshot`, `drift-check` and dry-run-capable `set-baseline` maintenance actions.
- Added `configuration-drift` Observation Schema 2 lifecycle transitions: `opened`, `present`, `updated` and `cleared`.
- Monitor captures only when a reachable Gen2+ device has no snapshot or reports a changed configuration revision.

## First-time-user and examples

- Reworked both READMEs with a numbered first-install path, troubleshooting entry point, safe backup sequence, mixed-credential examples and the complete 0.6.0 action list.
- Added `examples/00-first-time-user.json`.
- Added `examples/07-safe-change-pipeline.json`; its real backup injector is deliberately shipped with `confirm:false`.
- Expanded English/German example documentation and Message API documentation.

## Compatibility and migration

- Existing Node-RED config nodes and persisted state remain migration-compatible. New configuration/drift state is additive under state schema 2.
- Existing actions and output positions are unchanged.
- Gen1 remains fully supported for discovery, monitoring and existing maintenance. Native firmware-2.2 backup and canonical RPC configuration snapshots are capability-gated Gen2+ features.
- TLS certificate verification defaults to on. Users of self-signed certificates should configure a CA or pin a fingerprint rather than permanently disabling verification.

## Verification

Run before a pilot deployment:

```bash
npm ci
npm run lint
npm test
npm run test:coverage
npm pack --dry-run
```

The automated suite includes regression coverage for earlier releases plus 0.6.0 credential isolation, 429 retry/serialization, persistence ordering, encrypted backup/key separation, restore preview, drift lifecycle and OTA reconciliation. Hardware-in-the-loop testing remains required before 1.0.0, especially across representative Gen1, Gen2, Gen3 and Gen4 devices, firmware 2.2 backup support, HTTPS certificate variants, mixed credentials and interrupted reboot/update/backup scenarios.
