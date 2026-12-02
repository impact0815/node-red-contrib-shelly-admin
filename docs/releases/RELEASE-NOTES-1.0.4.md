# @impact0815/node-red-contrib-shelly-admin 1.0.4

## Summary

Version 1.0.4 is a patch release built on the corrected 1.0.3 codebase. It keeps the Basic/Digest authentication and HTTP/JSON error-handling fixes and updates the supplied FlowFuse Dashboard so a device web link uses HTTPS only when TLS is currently verified and the chosen host matches the certificate SAN.

## Included fixes

- Password-protected Gen1 and Gen2+ Dashboard requests use `shelly-admin-request` and the selected `shelly-admin-config` credentials, per-device profiles, protocol/TLS policy, timeout policy and request serialization.
- `WWW-Authenticate` is handled case-insensitively. Valid Digest is preferred, Basic is supported, quoted challenge parameters are preserved, malformed Digest cannot hide a usable Basic challenge, and unsupported/malformed challenges return explicit non-secret errors.
- HTTP 401 and every other non-success status are classified before JSON decoding. A plain-text or HTML authentication response remains an authentication error rather than becoming a secondary JSON parse error.
- Gen1 `/status`, `/settings` and `/relay/{id}` plus Gen2+ `Shelly.GetStatus`, `Shelly.GetConfig` and `Switch.Set` use the authenticated shared transport.
- The Dashboard device link chooses HTTPS only when the current TLS evidence is verified and a DNS name or IP is covered by the certificate DNS/IP SAN. Wildcard DNS SANs are supported with a single-label match.
- A current failed or unverified TLS result overrides an older successful result. If no certificate-valid host can be selected, the link falls back to `http://<inventory-ip>`.
- Documentation, examples, package metadata and release procedures are updated in English and German. A new secret/privacy audit covers source, npm package, Dashboard flow, examples, documentation and release ZIP.

## Upgrade

1. Back up the Node-RED user directory or Docker `/data` volume and export the imported Dashboard flow.
2. Install `@impact0815/node-red-contrib-shelly-admin@1.0.4` or the supplied TGZ, then restart Node-RED.
3. Keep the existing `shelly-admin-config` node and its stored credentials.
4. If you use the Dashboard, replace the old imported Dashboard tab with `08-dashboard-safe-change-tls-1.0.4.json`; npm cannot update a flow that was already imported.
5. If more than one Shelly Admin configuration is deployed, select the intended one in **Shelly HTTP (authenticated)**.
6. Run a read-only scan/monitor cycle and a TLS fleet check. Test one Gen1 and one Gen2+ channel read before a switch command.
7. Open one verified-HTTPS device and one HTTP-only/unverified device from the Dashboard and confirm the expected URL scheme and host.

Detailed procedures: [Upgrading](docs/UPGRADING.md), [Beginner guide](docs/BEGINNER-GUIDE.md), [Release/publishing](RELEASE.md), [Disclaimer](docs/DISCLAIMER.md).

## Compatibility

- Node.js 18 or later
- Node-RED 3.1 or later
- FlowFuse Dashboard 2.x only for the optional Dashboard example
- Shelly Gen1–Gen4 through local Gen1 and Gen2+ HTTP APIs

No Stromverbrauch (power-consumption) flow and no separate light-control flow is included in or changed by this release.

## Verification boundary

Automated tests cover authenticated Gen1/Gen2+ requests, Basic and Digest challenges, mixed/malformed challenges, non-JSON 401 handling, Dashboard wiring and the HTTPS/HTTP SAN decision. JSON, package and archive structure plus privacy/secret patterns are also checked. No hardware-in-the-loop Shelly test was available in the build container. Test a non-critical, physically recoverable device before broad use.

## Disclaimer

This software can perform administrative operations on real devices. Even with dry-run, confirmation, capability, DNS, backup and verification safeguards, operations may cause unavailability, configuration changes, failed updates or loss of connectivity. Keep current backups and a tested recovery path. Protect device credentials and private CA keys. This software is provided without warranty and is used at your own risk. It is an unofficial community project and is not affiliated with or supported by Shelly/Allterco. See the complete [English disclaimer](docs/DISCLAIMER.md) and [German disclaimer](docs/DISCLAIMER.de.md).
