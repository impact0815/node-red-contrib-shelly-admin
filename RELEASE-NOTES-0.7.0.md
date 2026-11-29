# @impact0815/node-red-contrib-shelly-admin 0.7.0

## Summary

0.7.0 adds opt-in Easy-RSA HTTPS certificate automation for supported Gen2+ Shelly devices while preserving all existing node types, config-node IDs, `admin` references and three-output wiring.

## Easy-RSA / HTTPS automation

- Added `tls-plan`, `tls-deploy` and `tls-renew` Maintenance actions.
- Capability detection relies on `Shelly.ListMethods` and requires `Shelly.PutHTTPServerCert` plus `Shelly.PutHTTPServerKey`; model or generation alone is never treated as proof.
- Node-RED connects to an allow-listed host broker over a Unix socket. The CA private key and full Easy-RSA PKI are never mounted into the container.
- Certificate profile: ECDSA P-256, server EKU, DNS SAN, optional stable IP SAN, 365-day default and 30-day renewal window.
- Deployment is sequential and confirmation-gated: identity preflight, fresh encrypted native backup, certificate issuance, chunked certificate/key upload, controlled reboot, CA/hostname/SAN/fingerprint verification and HTTPS device-identity verification.
- Enhanced Security and mTLS remain out of scope so HTTP stays available as the pilot recovery path.
- Added Raspberry Pi host installer, systemd unit, broker, independent canary helper and Docker Compose override.
- Added bilingual inline configuration help and a dedicated German operations/acceptance guide.

## Correctness and dashboard fixes

- `config.sys.cfg_rev` remains captured as a revision trigger but is excluded from semantic configuration drift. Drift results now expose revision evidence separately.
- Negative backup capability results return a complete non-mutating plan instead of an opaque `ERR_BACKUP_UNSUPPORTED` dry-run failure.
- The dashboard maps capability reason codes to understandable German/English explanations.
- Command and terminal-result toasts always contain a non-empty success, warning or error message. Terminal maintenance outcomes replace the earlier “command sent” notification.
- The safe-change dashboard now includes TLS planning/deployment state and CA, hostname/SAN, fingerprint and device-identity verification results.

## Compatibility

- Existing Discovery, Monitor, Maintenance and shared Config nodes remain the same node types.
- Existing Config node IDs and references are retained; the new TLS fields migrate with safe defaults and remain disabled until explicitly enabled.
- Existing working flows require no rewiring.

## Verification

Run:

```bash
npm ci
npm run check
npm run test:coverage
python3 -m py_compile tools/easyrsa/shelly-pki-broker.py
bash -n tools/easyrsa/install-host-service.sh tools/easyrsa/shelly-tls-deploy.sh
```

A real device acceptance run must still start with one uncritical, physically recoverable canary and the TLS plan action.
