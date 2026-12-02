# @impact0815/node-red-contrib-shelly-admin 1.0.2

## Purpose

1.0.2 is a focused patch on top of the finalized, sanitized 1.0.1 release. It keeps every 1.0.1 privacy, disclaimer, safety, Dashboard, test, and release-hygiene change and adds certificate preparation for Gen2+ devices that cannot use the automatic Shelly certificate-upload RPCs.

## Certificate preparation and manual upload

- The fleet action **All without verified HTTPS** now separates certificate issuance from device deployment.
- Devices advertising `Shelly.PutHTTPServerCert` and `Shelly.PutHTTPServerKey` continue through automatic issuance, upload, reboot, and HTTPS verification.
- Gen2+ devices without those upload RPCs can receive a validated certificate/key pair on the PKI host. Their result is `prepared-manual-upload`; no upload, reboot, or device setting change occurs.
- Gen1 remains unsupported and is skipped without certificate issuance.
- A new **Prepare certificates for eligible devices** action issues certificates without uploading, rebooting, or changing any device, including devices that support automatic upload.
- Certificate preparation remains fail-closed on automation state, reachability, device identity, broker/CA availability, and the DNS-to-inventory-IP gate. DNS failures issue no certificate.
- The private key never appears in Dashboard, Debug, maintenance-history, or public result messages.

The host installer now installs `shelly-pki-export-manual`. An administrator must deliberately run the displayed root-only export command on the PKI host. The helper verifies the certificate/key pair and CA, refuses overwrite, creates a mode-0700 directory, writes the key with mode 0600, and includes checksums and handling instructions.

## Detailed diagnostics

The normal device details and Fleet/TLS view now show, for every TLS blocker or failure:

- inventory/device name and technical device ID;
- generation and firmware;
- current inventory IP;
- generated certificate DNS name;
- resolved DNS address or addresses;
- exact status/reason code;
- bilingual explanation; and
- concrete next action.

Aggregate counters are clickable filters. Selecting **DNS gate**, **unsupported**, **failed**, **prepared**, **not processed**, or another category immediately lists the affected devices. A DNS mismatch explicitly renders `DNS IP … ≠ inventory IP …`. Diagnostics cover unresolved DNS, DNS mismatch, Gen1, missing upload RPCs, firmware below 2.0.0, backup-gate blocks, preparation/deployment failures, and HTTPS verification timeouts.

## Compatibility and safety

- Existing node types, config-node IDs/references, three-output contracts, inventory/history schemas, and imported 1.0.1 flows remain compatible.
- Existing imported Dashboard flows are not modified by npm; import the supplied 1.0.2 Dashboard flow to receive the new action and diagnostics.
- Automatic upload remains strictly evidence-based and sequential.
- Manual preparation is certificate issuance and therefore still requires maintenance unlock, `allowAll:true`, and explicit confirmation in the supplied Dashboard.
- Privacy examples remain synthetic (`home.arpa`, RFC 5737 addresses, synthetic device IDs). The 1.0.1 privacy regression and safety disclaimers remain active.

## Upgrade

1. Back up the Node-RED user directory or Docker `/data` volume.
2. Install `@impact0815/node-red-contrib-shelly-admin@1.0.2` and restart Node-RED.
3. Keep the existing `shelly-admin-config` node and all references.
4. Re-run `tools/easyrsa/install-host-service.sh` on the PKI host to install the manual export helper.
5. If using the Dashboard, replace the old imported Dashboard tab with `08-dashboard-safe-change-tls-1.0.2.json` after backing up the flow.
6. Run the read-only TLS fleet check, inspect the clickable diagnostics, then test one non-critical, physically recoverable device.

## Verification boundary

Automated tests cover preparation/deployment selection, DNS blocking before issuance, secret exclusion, no-upload/no-reboot behavior, host-export safeguards, UI commands, filters, and detailed diagnostics. No hardware-in-the-loop Shelly or real manual-upload test was performed in the build container. Complete the documented Canary-first acceptance process before broad use.
