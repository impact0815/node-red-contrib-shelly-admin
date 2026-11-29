# @impact0815/node-red-contrib-shelly-admin 0.7.3

## Purpose

0.7.3 is a patch-only release based on the complete 0.7.2 source. It corrects the automated Shelly HTTPS server certificate/key upload transaction after the same Easy-RSA ECDSA P-256 pair was proven to work through the Shelly Web UI.

The Canary evidence retained by this fix is:

- device: `Shelly-1OG-Flur`;
- technical device ID: `shelly1pmminig3-34b7dac7defc`;
- DNS SAN: `shelly-1og-flur.schulte.local`;
- IP SAN: `192.168.4.26`;
- issuing CA: `SchultesHomeCA`;
- certificate/key public-key SHA-256: `29362c4a9dd3ac9e3bcae2c1c4aff1c6bec8fdd26eeacd1527b1a6ad284f7cf8`;
- private-key format: unencrypted PKCS#8;
- local chain validation: successful.

## Corrected upload transaction

- Certificate and key chunks are now sent as JSON `POST` request bodies to `Shelly.PutHTTPServerCert` and `Shelly.PutHTTPServerKey`, matching the Web UI transport instead of putting PEM bytes in a URL query string.
- The certificate is uploaded completely before the private key starts. The first chunk replaces the target file (`append:false`); every later chunk appends (`append:true`).
- Every RPC response `len` must exactly equal the cumulative number of ASCII PEM bytes sent. A missing, truncated, duplicated or out-of-order chunk fails with `ERR_TLS_UPLOAD_LENGTH` before the next artifact or reboot.
- A false `restart_required` while only the certificate or an intermediate chunk is present is treated as expected. Pair acceptance is evaluated only after the complete final private-key chunk.
- A reboot is permitted only after both complete uploads and a final `restart_required:true` response from the key upload.

## Issuance and pair safety

- A deployment validates the broker response before mutating the device: PEM extraction, certificate/private-key public-key equality, broker fingerprint equality, broker-CA/configured-CA equality, CA signature verification, DNS SAN and IP SAN.
- Only canonical PEM blocks are propagated to the Shelly. Easy-RSA human-readable text surrounding a certificate is not uploaded.
- Concurrent duplicate deployment calls for the same device share one in-flight operation, so the broker is called once and only one certificate is issued for that attempt.
- Private key and certificate PEM values are still erased from the retained broker result in the deployment cleanup path and never appear in public Node-RED output.

## Post-reboot validation

A deployment succeeds only when the rebooted device passes all of these checks:

1. the TLS chain is trusted by the configured public CA;
2. the DNS SAN matches the planned inventory-derived hostname;
3. every requested IP SAN, including `192.168.4.26` for the Canary, is present;
4. the served SHA-256 fingerprint matches the issued certificate; and
5. `Shelly.GetDeviceInfo` over verified HTTPS returns the expected technical device ID.

A failure in any check keeps the deployment failed and exposes a specific `ERR_TLS_*` code.

## Compatibility and preserved assets

- Patch version only: `0.7.2` → `0.7.3`.
- Config-node type `shelly-admin-config`, existing config-node ID `fdf7289dd829149e` and all `admin` references remain unchanged.
- Existing Broker socket and public-CA integration remain unchanged.
- Dashboard node IDs, flow wiring, Discovery, Monitor, Maintenance, backup, configuration-drift, firmware and existing working features remain intact.
- This patch does not add the deferred fleet-wide certificate rollout mechanic.

## Regression coverage

The complete suite includes focused regressions for:

1. JSON POST upload transport;
2. certificate-before-key ordering;
3. exact multi-chunk reconstruction and cumulative `len` validation;
4. tolerance of incomplete intermediate pair state;
5. one broker issuance for concurrent duplicate deployment calls;
6. exact matching-pair propagation and canonical PEM extraction;
7. reboot gating on complete uploads and final pair acceptance; and
8. post-reboot CA, DNS SAN, IP SAN, fingerprint and device-identity validation.

The release build runs dependency-free lint, the complete Node.js regression suite, experimental coverage, shell/Python syntax checks and `npm pack --dry-run`. No hardware-in-the-loop deployment was run from the build container; install 0.7.3 and repeat the exact Canary deployment before any wider rollout.
