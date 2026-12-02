# Build and verification information

Build date: 2026-12-01
Version: 1.0.4
Source baseline: corrected 1.0.3 source archive `impact0815-node-red-contrib-shelly-admin-1.0.3.zip` plus the validated `08-dashboard-safe-change-tls-1.0.3-https-links.json` Dashboard update, retaining the 1.0.3 Basic/Digest authentication, HTTP-401-before-JSON, privacy, disclaimer, test and release-hygiene changes
Node.js used for local verification: v24.22.1
npm used for local verification: 11.21.2
State schema: 2 with additive configuration state; inventory schema 3
History schema: 2
Observation schema: `shelly-admin.observation/2`
Run lifecycle schema: `shelly-admin.lifecycle/1`
Device-settings schema: `shelly-admin.device-settings/1`
Native-backup manifest schema: `shelly-admin.backup-manifest/1`
Configuration-snapshot schema: `shelly-admin.configuration-snapshot/1`
OTA reconciliation schema: `shelly-admin.ota-reconciliation/1`

Completed automated checks:

- dependency-free source/JSON lint;
- complete Node.js regression suite, including earlier discovery, history, anomaly, lifecycle, editor, maintenance, scheduled reboot and migration coverage;
- 0.6.x credential isolation and per-device profile resolution;
- 0.6.1 editor migration regression for existing 0.5.x config IDs/references and localized inline-help coverage;
- 0.7.0 TLS planner/deployment contract, Unix-socket PKI client, private-key output exclusion and dashboard command/result handling;
- 0.7.1 editor save/serialize/export/reload regression for all Easy-RSA fields, including `tlsAutomationEnabled: true` and `pkiDnsSuffix: home.arpa`;
- 0.7.2 Inventory-/Gerätenamens-DNS-SAN-Ableitung, sichere Unicode/ASCII-Normalisierung, stabile Device-ID-Fallbacks und Kollisionserkennung;
- fail-closed DNS-Auflösungs-Gate mit Match gegen die aktuelle Inventory-IP, erneut unmittelbar vor der Zertifikatsausstellung;
- exakte Canary-Erwartung `DNS:shelly-canary.home.arpa` plus `IP:192.0.2.26`, technische Device-ID-Identitätsprüfung und Dashboard-Anzeige des DNS-Gates;
- 0.7.3 JSON-POST-Upload für `Shelly.PutHTTPServerCert`/`Shelly.PutHTTPServerKey`, replace/append-Reihenfolge und exakte kumulative Chunk-Rekonstruktion;
- einmalige Ausstellung je laufendem Geräte-Deployment, kryptografische Paar-/CA-/Fingerprint-/SAN-Prüfung und kanonische PEM-Weitergabe;
- Reboot-Gate nach vollständiger Paarannahme und Post-Reboot-Prüfung von CA, DNS-SAN, IP-SAN, Fingerprint und Geräteidentität;
- 0.8.0 `missing-only`- und `force`-Flottenmodi mit explizitem `allowAll:true`/`confirm:true`, strikt sequenzieller Verarbeitung und sicherem Überspringen bereits verifizierter Geräte;
- zusätzlicher lesender TLS-Recheck nach jedem erfolgreichen Deployment sowie sichere Wartungshistorie für Status, CA, SANs, Fingerprint, Ablaufdatum und Geräteidentität;
- Dashboard-Flotten-Recheck, beide Rollout-Aktionen, TLS-Zähler, geräteweise TLS-Evidenz und Anzeige in der normalen Gerätedetail- sowie Maintenance-Editor-UI;
- 0.8.1 Fortsetzung nach `ERR_TLS_VERIFY_TIMEOUT` bei `failFast:false`, Message-Override der Node-Einstellung sowie vollständige Summary-/Completion-/Lifecycle-Bilanz;
- explizite Outcomes für already-secure, unsupported, DNS-Gate, Deployment-/Verifikationsfehler und not-processed bei weiterhin strikt sequenzieller Verarbeitung;
- fail-closed TLS-Capability für Gen1, Firmware <2.0.0 und fehlende `Shelly.PutHTTPServerCert`/`Shelly.PutHTTPServerKey`-RPCs;
- Dashboard-/Editor-Anzeige von Generation, Firmware, Capability-Grund, fehlenden RPCs, Fehler und nächster Aktion samt Zählern und Legende;
- 1.0.0-HTTPS-Status direkt in jeder Gerätekachel mit den fünf zweisprachigen Zuständen verified, unverified, unsupported, error und unchecked;
- HTTPS-Aggregate für verified, unsupported, attention und unchecked in der Übersichtskachel;
- anfängergerechte englische/deutsche READMEs und Beispielanleitungen sowie getrennte, ausdrücklich optionale Custom-CA-Anleitungen;
- portable PKI broker HTTP-contract tests on every platform plus a separate real Unix-domain-socket integration test that is skipped only on native Windows;
- GitHub Actions coverage for Node.js 18/20/22 on Linux and Node.js 22 on native Windows/macOS;
- 1.0.2 separation of certificate preparation from automatic device deployment, including safe `prepared-manual-upload` results for non-upload-capable Gen2+ devices;
- confirmed `tls-prepare` fleet issuance without upload, reboot or device mutation, while retaining identity, broker, CA and DNS gates;
- automatic `missing-only`/`force` fallback from unavailable upload RPCs to host-side preparation, with Gen1 and DNS failures still blocked before issuance;
- private-key exclusion from public results, Dashboard state, Debug paths and maintenance history plus a deliberate root-only PKI-host export helper;
- clickable Fleet/TLS diagnostic category filters and complete per-device evidence for identity, generation, firmware, inventory IP, generated DNS name, resolved addresses, exact reason code, bilingual explanation and next action;
- explicit DNS-IP versus inventory-IP mismatch rendering and diagnostics for DNS, capability, backup-gate, preparation, deployment and verification failures;
- retained 1.0.3 authenticated Dashboard requests for Gen1 status/settings/relay and Gen2+ status/config/switch RPCs through the shared configuration-node credential resolver;
- case-insensitive Basic/Digest challenge dispatch, including the real Shelly `Basic realm="Shelly"` response, multiple/mixed challenges, malformed and unsupported schemes, and secret-free error reporting;
- HTTP error classification before JSON decoding, including non-JSON 401 responses, plus successful Dashboard channel-error clearing;
- 1.0.4 Dashboard web-link selection using HTTPS only for a current verified TLS result and a certificate-SAN-matching DNS name or IP, with wildcard-DNS, IP-SAN, stale-success override and HTTP-fallback regression coverage;
- 1.0.1 replacement of disclosed environment-specific names, DNS suffixes, device identifiers and private-network examples with synthetic identifiers, `home.arpa` and RFC 5737 addresses;
- source-wide regression protection against the known disclosed values and repeated secret/privacy inspection of source, npm package and nested release archives;
- aligned English/German safety disclaimers for configuration, firmware, backup/restore planning, reboot, TLS and fleet operations, including Canary, dry-run, backup, recovery, credential and private-CA guidance;
- `config.sys.cfg_rev` semantic-drift exclusion with retained revision-trigger evidence;
- negative backup-capability dry-run plans and bilingual dashboard explanation paths;
- transient HTTP 429 retry and per-device serialization;
- persistence queue ordering/coalescing;
- encrypted native backup, checksum, archive/key separation, retention/freshness and restore preview;
- canonical secret redaction, desired-state diff and configuration-drift open/present/clear lifecycle;
- OTA reconnect terminal reconciliation;
- English/German documentation and importable JSON examples;
- `npm pack --dry-run` package-content inspection.

Final Linux results: 244 tests passed, 0 failed, 0 skipped/cancelled. Experimental coverage: 88.15% lines, 70.00% branches and 85.63% functions. Dry-run package inventory: 130 files. The automated source audit passed across 185 text files and all importable example JSON files; the post-build audit additionally scans the npm TGZ and both ZIP archives. Final release bytes are covered by `SHA256SUMS-1.0.4.txt`.

Environment limitations:

- No hardware-in-the-loop Shelly test was run from this container.
- Native backup/restore behavior must be piloted on devices that actually advertise the firmware 2.2 backup RPC methods.
- No hardware-in-the-loop Easy-RSA issuance/upload/reboot/HTTPS validation was run from this container; the supplied acceptance test must be completed first on one uncritical, physically recoverable canary.
- No real fleet-wide certificate rollout was run from this container. Start with the read-only fleet recheck, then use `missing-only` under supervision before considering `force`.
- Native Windows and macOS runners were not available in this container; the release CI matrix enforces both platforms. The real Unix-domain-socket integration test remains skipped only on native Windows.
- Version 0.6.1 deliberately provides restore **preview**, not automatic restore execution.

Operational recommendation: use Stable-only, dry-run, exact pilot selection, encrypted backups, stable power/network, authorized scan ranges and supervised rollout. Complete representative Gen1/Gen2/Gen3/Gen4 hardware testing before broad production or fleet-wide deployment.
