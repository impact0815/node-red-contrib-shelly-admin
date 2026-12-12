# Device authentication — 1.0.8

**New to the Maintenance → Security (“Secret”) tab?** Start with the [English step-by-step beginner guide](SECURITY-TAB-BEGINNER-1.0.8.md) or [German edition](SECURITY-TAB-BEGINNER-1.0.8.de.md). The safety and API reference below remains authoritative for advanced use.

This feature manages **local Shelly device authentication**, not Wi-Fi, cloud or MQTT authentication. Supported targets are previously discovered Gen1/Gen2/Gen3/Gen4 devices whose firmware implements the relevant local API. Gen1 uses `/settings/login`, Gen2+ uses `Shelly.SetAuth`. The feature is available in the existing Maintenance node; no node IDs or existing config-node references change.

## Safety rules

1. Back up Node-RED's `flows_cred.json` (or the configured credential store) and the encryption key; keep a tested recovery path and physical access to the device. Password changes can break integrations outside Shelly Admin.
2. Use a single canary device first. Prefer explicitly configured, **certificate-verified HTTPS**. For devices with HTTP only, use an isolated trusted management LAN and explicitly opt into `allowHttp` for intentionally configured HTTP. A separate **If HTTPS unavailable, fall back to HTTP** (`fallbackToHttp:true`) switch enables a verified-HTTPS-first attempt for auto/HTTPS profiles without a previously verified HTTPS endpoint. Only HTTPS connection failures allow the fallback; certificate, identity, authentication, API and HTTP status errors never trigger it. The chosen HTTPS or HTTP endpoint is pinned for the entire operation, including dry-run and post-write verification. HTTP exposes credentials to the LAN. Both switches default to off; there is no automatic downgrade without the fallback switch.
3. Enter the new password twice in the deployed Maintenance node’s **Security** tab. **Do not save or deploy a new password.** It is not transported through a Node-RED input message or Dashboard. Do not copy real passwords into flows, Inject nodes, debug, chat or screenshots. For shared default-password mode, use a strong password and understand that a common password amplifies compromise impact.
4. Select exact device IDs/IPs. The editor's Selectors field accepts comma- or newline-separated values. An empty selection is rejected unless `allowAll` is explicitly set. Dry-run is the default; a live action requires `confirm: true`. Removal additionally requires `confirmRemove: true`; all-device removal requires `confirmAllRemove: "REMOVE AUTHENTICATION FROM ALL DEVICES"`.
5. One device is processed at a time. Unprotected devices are skipped by rotation, protected devices by set/default; unknown states, unsupported generations, failed access and unclear identity are rejected. A write must be followed by a fresh state check, an authenticated access check, proof that anonymous access is rejected (or restored for removal), and rejection of the former password on rotation; only then are the new credentials committed to Node-RED's credential store. One device's error does not mask the remaining device results.
6. Output messages contain only public device identity, outcome codes and counts. No passwords, HA1 hashes, challenge headers, requests or raw device replies are copied to Debug or Dashboard. **Do not expose the Maintenance node credential field to Dashboard inputs.**
7. Monitor and discovery reuse per-device credential overrides stored by stable ID in the original config-node's encrypted Node-RED credential field `deviceAuthOverrides`. If secure credential persistence fails after device mutation, the result is `verified-credential-save-failed`, not success. Recover access manually with the new password before retrying.

## Actions

Optional **Also save new password in config** is offered only for **Rotate password** with **All discovered devices**. It is disabled by default; `updateConfigPassword:true` in the message API requests it. All selected devices must be successfully rotated, new authentication verified, previous credentials rejected and per-device overrides securely saved before the general config-node password is written. A partial run or skipped/unprotected device leaves the previous general password intact. Device profiles and stable IDs are never rewritten. The verified rotation path was reported successful in a real user fleet test; hardware acceptance of the additional config synchronization and persistence after restart remains outstanding. See [message API](DEVICE-AUTH-MESSAGE-API-1.0.8.md).

`auth-audit`: read protected/unprotected state (may require authentication access); `auth-set`: set a password only on unprotected devices; `auth-set-default`: deliberately apply the same candidate password to selected unprotected devices; `auth-rotate`: rotate passwords only on protected devices; `auth-remove`: remove authentication only from protected devices. Dry-run describes planned mutations; it never sends writes. `auth-remove` uses extra confirmation, especially for all devices.

**Warning for setting, assigning a default or rotating device passwords:** Update saved credentials promptly in any other Shelly nodes or integrations accessing these devices independently of Shelly Admin. Shelly Admin does **not** update those integrations automatically. Repeated login attempts using an old password may lead to unexpected behavior, **HTTP 429 (too many requests)** and temporary unreachability; this is a possible explanation, not a confirmed sole cause. The warning is shown in the Security tab and in the live-change confirmation. Message API callers (`msg.action`) must also coordinate credentials in other integrations; they do not get a browser prompt.

## Input example (safe — no secrets)

```json
{
  "action": "auth-audit",
  "devices": ["shelly-test-01"],
  "dryRun": true
}
```

For a single canary test in the **Security editor**, no password deploy is needed. For the **message API** examples below, configure the Maintenance credential and deploy first:

```json
{
  "action": "auth-set",
  "devices": ["shelly-test-01"],
  "dryRun": false,
  "confirm": true,
  "allowHttp": false,
  "fallbackToHttp": false
}
```

Use the editor's separate Allow local HTTP checkbox only if the device does not support TLS and the trusted-LAN exception is consciously accepted. The device selection and confirmation must be explicit for every live change.

For devices without a usable HTTPS listener and with auto/HTTPS configured, enable the separate **If HTTPS unavailable, fall back to HTTP** checkbox or send `fallbackToHttp:true`. Unlike `allowHttp`, this first attempts HTTPS and permits HTTP only after a connection-level failure. The per-device result exposes `transport:"http"` and `httpFallback:true` when fallback is used, without logging credentials. Keep the switch off on untrusted networks. The exact set of affected firmware versions remains subject to hardware validation.

### Limitations and acceptance gate

An operator confirmed successful real-fleet password rotation and credential persistence across Node-RED restarts, but this does not cover every Gen1–Gen4 firmware or newer optional paths. API behavior varies by device firmware, notably Gen1 form POST handling, `Shelly.SetAuth` support, removal semantics and authentication propagation delay; failures are fail-closed and must be checked on a canary. Before a new device-family rollout, validate the intended firmware, interruption recovery, Node-RED credential persistence after restart and TLS/HTTP policy on a recoverable canary. `npm run release:build` is the mandatory source/npm-pack/distribution secret and privacy gate, with full regression tests. The device-authentication feature was published in 1.0.8; this document is also shipped with the 1.0.9 maintenance patch. The Gen1/Gen2/Gen4 HTTPS dry-run/live tests use synthetic devices and a local TLS canary, not real hardware.

Official API references:
- https://shelly-api-docs.shelly.cloud/gen1/
- https://shelly-api-docs.shelly.cloud/gen2/General/Authentication/
- https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/Shelly/

## Security tab / message API

The dedicated Security tab provides Authentication overview, Password management and Execution & verification. [Exact safe message contract](DEVICE-AUTH-MESSAGE-API-1.0.8.md) includes the read-only `auth-verify` action and all three output ports.

### Security editor: password confirmation and safe targeting

The Maintenance **Security** tab uses Node-RED/editor language (English or German) throughout its headings, actions, descriptions and errors. **Set password** applies the configured new password only to specifically selected *unprotected* devices; **Set default password** deliberately applies one shared password to selected *unprotected* devices (including explicit all-device selection); **Rotate password** changes only already *protected* devices with valid existing credentials. Mixed selections are checked per device: inapplicable targets are skipped, unknown states fail closed and no silent conversion of unprotected devices into rotation targets occurs. Removing authentication has an additional confirmation. Audit and Verify are read-only.

For Set, Set Default and Rotate, enter **New password** and **Confirm password** in the deployed Maintenance node's **Security** tab. Select a single device, keep **Dry run** checked and click **Execute**: no editor save/deploy is needed. Review planned/skipped/failed results, then uncheck Dry run and execute again with explicit confirmation. The one-time password is sent **only** over the permission-protected Node-RED admin API; it is never put in flow JSON, persistent editor state, Node-RED messages or debug outputs. The two masked fields are cleared after a live request or when closing the editor. Existing message-triggered operations still use the separately deployed encrypted Maintenance credential (which must be configured beforehand); they never accept inline message passwords. Audit, Verify and Remove require no new password. Use HTTPS for the Node-RED editor so the one-time admin request is encrypted in transit.

The Security tab arranges controls in width-constrained responsive rows; long labels/hints wrap and dropdowns no longer overlap adjacent help text.

Password length, character/encoding compatibility and quality recommendations are documented in [Password policy (EN)](DEVICE-AUTH-PASSWORD-POLICY-1.0.8.md). Official API references do not establish universal Gen1/Gen2+/model/firmware password limits; the 8–128 printable-ASCII guard is an **operator compatibility policy**, not a claimed vendor limit.

## Runtime credentials and guarded HTTP 401 recovery

Discovery, monitoring, maintenance, and request/control nodes share the same runtime resolver. Discovery IPs are linked to verified inventory device IDs so `deviceAuthOverrides` continue to take precedence over named profiles and the general config. Named profiles that omit a password inherit subsequent securely saved changes to the general config password; explicit profile secrets remain unchanged.

Only an actual **HTTP 401** from a request using a *different* device/profile password triggers exactly **one** retry with the general config username/password on the **same URL, method, port, transport and TLS settings**. A second 401 fails. 403, timeouts, TLS/certificate errors and other failures never trigger this credential retry; there is no added HTTPS-to-HTTP downgrade. Device-auth audits, rotations and verification probes explicitly disable fallback; explicit verification credentials (`authOverride`) bypass fallback as well. On successful authenticated retry, a device-ID-scoped encrypted credential override is saved before reporting success. The named profile and all other devices remain intact. A storage failure does not change runtime credentials and is reported with a redacted error; no speculative successful credential sync is claimed. The connection metadata provides `credentialSource: general-config-fallback` and `credentialSync: saved` without profile names, secrets or hashes.

The automated restart fixture reconstructs the resolver from the recorded Node-RED credentials. An operator confirmed password persistence across Node-RED restarts in their environment; the new HTTP-401 fallback and optional config-sync paths still require separate on-device verification before additional deployments.
