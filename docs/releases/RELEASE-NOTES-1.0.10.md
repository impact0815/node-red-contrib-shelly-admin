# @impact0815/node-red-contrib-shelly-admin 1.0.10 – MQTT configuration management

New Gen2+ MQTT fleet standardization: global broker host/port (optional copy from visible Node-RED broker), stable device client identity, automatic unique topic prefixes, per-device field overrides, origins and actual-vs-desired read-only preview. Writing requires separate confirmation, fresh per-device validation, differential RPC SetConfig, optional separately confirmed reboot and post-change MQTT connection verification. Device-auth/password rotation, dashboard and switching remain unchanged. Categories are not used by the new MQTT inheritance model. Gen1 is read-only/unsupported for this feature.

**PREVIEW · UNTESTED:** MQTT username/password, TLS and client certificates are documented but excluded from write operations. No real-device verification or publication is claimed. See [operator guide](../MQTT-1.0.10.md) for safety and release-acceptance gates.

### 1.0.10 correction build (2026-12-13)

- Moved message-API HTTP authorization/fallback controls from Maintenance Settings back into Security, preserving the saved setting IDs and the password-rotation controls.
- Added missing Maintenance detail/status locale entries and localized all MQTT config editor options, labels, notices, preview results and confirmations through Node-RED `en-US` and `de` translations.
- Separated live read-only MQTT actual-state inspection from incomplete/invalid desired-state validation; no read-only result can authorize a write. Selected broker host/port remains a draft until saved/deployed.
- Expanded the MQTT preview status panel with current time, last query, selection, read/write eligibility, expiry, redacted actual values, desired comparison and per-device state/errors. Added corresponding regression gates.
- Publication was not performed for this correction build. Manual bilingual Node-RED editor verification and real-device MQTT acceptance remain outstanding.

### Further editor and read-path corrections (2026-12-13)

- Moved the **Message API saved password** from general Maintenance settings into the Security tab, without changing its Node-RED encrypted credential name or the 1.0.8 one-time password rotation workflow.
- MQTT actual read now distinguishes invalid desired server settings from genuine RPC failures. Partial MQTT.GetStatus failures retain the successfully read GetConfig while denying write authorization. Unrelated invalid device overrides do not prevent selected-device inspection; stable fleet-wide topic uniqueness remains preferred.
- Added floor/room metadata to MQTT selection, combinable bilingual filters (including unassigned), selection persistence and counts. New race/locale/security/read-only regression gates; live hardware and Node-RED editor acceptance still outstanding.

### Final editor placement, effective MQTT fields and refreshed status (development candidate, 2026-12-13)

- Maintenance **Settings** now contains only normal maintenance controls. Stored allow-all, dry-run and fail-fast safeguards, Message API credential, password and transport controls are grouped under **Security**. Legacy persisted `auth-*` default actions remain compatible with message-triggered execution; the general action selector no longer offers security actions. Duplicate HTTP controls are removed.
- Config **Security** groups credentials, TLS transport/trust and PKI certificate automation apart from general and MQTT settings. Existing encrypted credentials, IDs, runtime password rotation and Dashboard functionality remain unchanged.
- MQTT overrides show effective Yes/No, host:port, expanded per-device topic prefix, source and last readback. After every apply response the editor reads actual MQTT config and broker status again, showing verification, restart status, timestamp and device result. If readback fails, the original write result remains visible.
- Regression tests and bilingual guides updated. No registry publication, real-device validation or final release approval.

### Visible MQTT query status (1.0.10 development candidate, 2026-12-13)

- **Read actual state / preview** immediately displays a spinner and “Reading MQTT configuration …” under the controls, then a prominent green, amber, or red outcome card with query timestamp and selected device names. Any preceding result is marked outdated while the new request runs.
- Results display real, non-secret `MQTT.GetConfig` values, the `MQTT.GetStatus` broker connection (connected, disconnected, or unknown), desired/actual differences when a valid desired profile exists, and per-device success/error counts. Per-device failures have plain-language messages with expandable error codes; transport errors also show their HTTP status.
- Mixed results, unknown connection state, invalid desired profiles, unsupported devices and request failures never masquerade as a successful verified read. **Read** makes no `SetConfig` call; apply remains subject to its existing safeguards. Automated UI/locale/read-only regressions are included. Manual browser/device acceptance remains pending.

### MQTT generation and persistence follow-up

The MQTT tab is localized as MQTT Settings / MQTT-Einstellungen. Actual read is independent and never grants a write authorization. The separately confirmed, deployed-target write preview preserves the original file names. Gen2–4 use MQTT RPC, while confirmed and allowlisted Gen1 model codes use authenticated /shelly, /settings, /status with a restricted nonsecret MQTT field mapping and identity revalidation; unknown or unsupported generation/model cannot authorize changes. All runtime/device modifications remain disabled until explicit operator confirmation. Manual hardware acceptance and publication are still outstanding.

#### Device Name MQTT resolution correction (13 December 2026)
- Read the Shelly-configured device name from live Gen2+ Sys.GetConfig (fallback: Shelly.GetDeviceInfo) and Gen1 /settings before inventory, display or short name, with visible stable-ID fallback warnings and deterministic collision handling.
- Preserve matching already-configured topic prefixes (including case) and client IDs instead of proposing disruptive automatic renaming; align editor draft with runtime preview and retain explicit overrides.
- Distinguish potential broker hostname/IP aliases without claiming DNS equality; require operator validation before broker changes. Gen1 MQTT ID/topic semantics and safe differential writes remain unchanged. Synthetic regression and release checks; hardware/editor acceptance required.
