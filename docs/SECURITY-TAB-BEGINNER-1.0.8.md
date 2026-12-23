# Security tab: step-by-step beginner guide (1.0.8)

**English is the default documentation language.** [Deutsche Schritt-für-Schritt-Anleitung](SECURITY-TAB-BEGINNER-1.0.8.de.md). This guide is for the **Security** tab (sometimes called the **“Secret tab”**) inside the **Shelly Admin Maintenance** node in the Node-RED editor. It changes **local Shelly device authentication**, not Wi-Fi, MQTT, Shelly Cloud, or the Node-RED login. MQTT credential management is not implemented in 1.0.8 or the 1.0.9 documentation patch; see the deferred backlog.

> **IMPORTANT — possible loss of access:** Changing a device password can interrupt automation and lock you out. Work only on devices you own/administer. Start on **one noncritical device you can physically reach and recover**. Back up Node-RED flows/credentials **and the credential encryption key**, record an offline recovery method without putting passwords in logs, and keep access to the device's own UI. Test the exact candidate on your device firmware; Gen1–Gen4 API support varies. Before further rollouts verify your own firmware and restart persistence on a recoverable canary.

## 1. Before opening Security

1. Use Node-RED 3.1+ with Shelly Admin 1.0.8 installed **in a test environment**. Open the Node-RED editor with an account permitted to run Shelly Admin maintenance actions. For **Set Password**, **Set Default Password**, and **Rotate Password**, open the **Node-RED editor itself using HTTPS** with valid access permissions; its one-time password submission is HTTPS-only, even if the target Shelly must use HTTP.
2. Add/configure a Shelly Admin **Config** node and a **Maintenance** node that references it; save and **Deploy** the nodes once. Ensure the Node-RED host can reach your Shelly devices. Run Shelly Admin **Discovery** first, so their stable IDs, IP addresses, and generations appear in inventory. A Security list saying “No devices discovered” is not a password problem.
3. Confirm the Config node has the **current** general or per-device credentials for already protected devices and the correct connection/TLS policy. Use Node-RED's encrypted credentials, not an Inject message, Function, Dashboard, Debug panel, screenshot, or a flow property. Set up a persistent Node-RED Context store through **Node-RED `settings.js` → `contextStorage`** (see [README step 3](../README.md)), and back up the Node-RED credential store/key separately. Context persistence and encrypted credentials are distinct concerns.
4. Identify other Shelly nodes/integrations that connect to the same device and plan to update their passwords immediately after any change. **Shelly Admin cannot update those external nodes for you.** Repeated obsolete logins may contribute to HTTP **429 Too Many Requests**, failed control, or temporary device **unreachability**; this is a risk, not proof of the sole cause of every 429.

## 2. Find the tab and select a device

![Security tab of the maintenance node (1.1.0)](images/maintenance-security-tab-1.1.0.png)

1. Double-click the **Shelly Admin Maintenance** node in the Node-RED editor. Select the **Security** tab (not the Config node's credential fields). Its sections are **Authentication overview**, **Password management**, and **Execution & verification**. The labels follow your editor/browser language.
2. Click **Refresh** if necessary. Under **Device selection**, tick **one** known, recoverable discovered device. The list shows its name, stable ID and IP. Do not select an IP or ID you cannot independently identify.
3. Leave **All discovered devices** unchecked for the first test. This checkbox intentionally selects the entire *discovered inventory*; it does not imply every device in your network is currently discovered or reachable. An empty selection without All is rejected. If nothing appears, check Deployment, Discovery, Config-node reference, network access and editor permissions first.

## 3. Choose the correct action

| Security action | What it does | When to use it |
| --- | --- | --- |
| **Audit Authentication** (`auth-audit`) | Reads whether selected device authentication is enabled/disabled; it does **not** change passwords. | First inventory/check of protection state. |
| **Set Password** (`auth-set`) | Sets the new candidate only for selected **currently unprotected** devices. Protected devices are skipped. | Protecting one unprotected device. |
| **Set Default Password** (`auth-set-default`) | Intentionally applies **one shared candidate** to selected **currently unprotected** devices. Already protected devices are skipped. | Carefully onboarding multiple unprotected devices to the same password; understand shared-secret risk. |
| **Rotate Password** (`auth-rotate`) | Changes an **already protected** device from a verified working old password to a new candidate; unprotected devices are skipped. | Replacing an existing device password. |
| **Remove Authentication** (`auth-remove`) | Disables protection on selected protected devices; extra destructive confirmation is required. | Only when you deliberately accept the security downgrade. |
| **Verify Authentication** (`auth-verify`) | Read-only follow-up checks of device state and authenticated/anonymous access enforcement. | Confirming real protection after any change or restart. |

Audit and Verify are read-only even when Dry run is unchecked. An unknown state, unsupported firmware, failed identity check, or missing working credential must not be treated as a successful write. The UI's action description explains the selected mode; review it before Execute.

## 4. Enter and check a password (Set, Set Default, Rotate only)

1. Enter a **new, unique** password in **New password**, then enter **exactly the same** value in **Confirm password**. Both fields are required and masked. A typo, empty confirmation, or incompatible input blocks the operation **including Dry run**.
2. The current Shelly Admin **compatibility policy** accepts **8–128 printable ASCII characters**. Those are **application-side limits, not verified universal Shelly firmware limits**. Weak/common patterns, control characters and non-ASCII are rejected. Prefer a password manager-generated unique passphrase of 16+ characters; quality advice does not guarantee a particular device supports every character. Read the [password compatibility and quality policy](DEVICE-AUTH-PASSWORD-POLICY-1.0.8.md).
3. Do **not** Save/Deploy the password before pressing **Execute** in the Security tab. This UI submits a **one-time candidate** using a permission-protected HTTPS editor endpoint; it is not put into Node-RED flow JSON or messages. The two input fields are cleared after a live attempt or when the node editor closes. **This is different from the message API**, whose actions use a separately configured, saved/deployed encrypted Maintenance credential and **must not contain inline secrets**.
4. If a rotation candidate matches the **verified current device password**, expect `skipped-unchanged`: no write. Matching the **general Config password** alone may show `AUTH_PASSWORD_CONFIG_MATCH`, a **warning**, not an automatic block when a different per-device password is in effect. If the old password cannot be verified, expect `ERR_AUTH_CURRENT_CREDENTIAL` / `AUTH_CURRENT_PASSWORD_UNKNOWN` and correct the saved credential securely before retrying.

## 5. First test: one device, safely

1. Choose a **noncritical, physically recoverable** Shelly and make sure no essential automation depends on it during the test. Check which other integrations use it; back up the Node-RED credential store, encryption key and device configuration. Arrange a maintenance window if necessary.
2. In the Security tab, select **only that device**, choose **Audit Authentication**, leave **Dry run** checked, and click **Execute**. Read the `enabled`/`disabled` result. If the device is unprotected, plan **Set Password**; if protected and current credentials work, plan **Rotate Password**. If the result is unknown/error, **stop** and fix access before making changes.
3. Keep both **HTTP options off** unless the device needs a conscious exception described below. Choose the appropriate Set or Rotate action, enter and confirm the new password, **leave Dry run on**, and click **Execute**. The output should show `planned` or `skipped-*`, with **Updated: 0**. Dry run can still make read-only authentication probes; it does not write credentials.
4. Check **device ID, IP, action, protection state, transport, planned/skipped/failed counts and error codes**. If any target or transport looks wrong, stop. Disable **Dry run** only when the plan is correct, recheck the one-device selection, and click **Execute** again. Approve the explicit live-change confirmation. For **Remove Authentication**, an additional warning must be confirmed; all-device removal requires an exact extra phrase and must not be part of this first test.
5. Wait for the operation and its **post-write checks**; don't assume a request sent means success. Look for a verified update and a saved credential. On rotation the old credential should be rejected; after setting protection anonymous access should be rejected. Treat `verified-credential-save-failed`, `error`, `failed`, or `completed-with-issues` as **not fully successful**, even if the device itself changed.
6. Select **Verify Authentication** for the same device and **Execute**. Independently test its local web UI and control/monitoring with the new credentials. **Immediately update passwords in all other independent Shelly nodes/integrations**, or pause them safely until updated. Then restart the **Node-RED process** (not merely Deploy), repeat Verify and a normal control/monitor test, and confirm the encrypted credentials still work. No password should appear in Debug, status, copied output or logs.

## 6. HTTPS and two separate HTTP exceptions

For device authentication changes, prefer **certificate-verified HTTPS** to the Shelly. TLS certificate failures, wrong device identity or authentication errors **must not** trigger an automatic downgrade.

- **Allow HTTP on an isolated trusted LAN** (`allowHttp`) is for a device **deliberately configured to use HTTP**. Explicit opt-in is required. The device password can be intercepted on that LAN.
- **If HTTPS unavailable, fall back to HTTP** (`fallbackToHttp`) is a **separate**, default-off setting for auto/HTTPS connection profiles without a usable HTTPS endpoint. Shelly Admin tries verified HTTPS first and falls back only for specified **HTTPS connection/reachability failures**; it does **not** fall back on TLS/certificate, 401/403, identity, API or HTTP status errors. The selected transport stays fixed for the entire operation and verification. `allowHttp` is not an additional prerequisite for this particular fallback.

> **DANGER:** HTTP carries device credentials without encryption. Use either exception **only on an isolated, trusted management LAN after explicit acceptance of the risk**. The Node-RED *editor* must still be HTTPS for entering a one-time password. Observe `transport` and `httpFallback` in the redacted result. Never use HTTP as a workaround for a bad certificate or incorrect password.

## 7. Rotate all: optional general Config password update

After a successful single-device canary, **Rotate Password + All discovered devices** shows **Also save new password in config** (default **off**). Selecting it requests a general Config-credential update **only after every selected device was genuinely rotated, verified, its former password rejected, and its per-device credential securely stored**. A Dry run never changes it. If even one device **fails or is skipped** (including `skipped-unchanged`), the general Config password stays **unchanged**, while already successfully rotated devices retain their new device-level credentials. Check `configPasswordSync` for `updated`, `withheld`, `dry-run`, or `failed`; don't assume an overall run updated the general Config password. All discovered means only current inventory devices; undiscovered devices and **other Shelly integrations** are not automatically updated. Keep a per-device recovery plan for partial results.

## 8. What “HTTP 401 credential fallback” means — and does not mean

In **normal** Discovery, Monitor, Maintenance or Request/control traffic, a genuine **HTTP 401 Unauthorized** using a differing stored device/profile credential can trigger **exactly one** retry with the *general Config* credential on the **same URL, method, port, HTTP/HTTPS protocol and TLS policy**. If it works, Shelly Admin securely saves a correction **for that device only**; shared profiles/other devices are not silently changed. A second 401 fails. **No retry** for 403, TLS problems, timeouts or other errors; no automatic HTTP transport downgrade. **Audit, rotation and authentication verification disable this credential retry**, so failures there require you to check the real saved credentials. `credentialSource: general-config-fallback` and `credentialSync: saved` are redacted evidence of a normal-operation recovery, not permission to ignore stale external integrations.

## 9. Read progress, troubleshoot and recover without exposing secrets

**Execute** clears the prior output and shows the attempt start time. The status area refreshes while running (and can be copied with **Copy status**). Read `processed/total`, `Updated`, `Verified`, `Planned`, `Skipped`, `Failed`, each device's `before → after`, transport, notices and error **codes**. `completed-with-issues` means review every row. A `planned` Dry run is **not** a successful change; `skipped-unchanged` is **not** a rotation; `verified-credential-save-failed` means the device may have changed but persistent credentials were not saved.

| Symptom | Safe next action |
| --- | --- |
| No devices / Security status unavailable | Deploy Config + Maintenance, confirm their reference, run Discovery, refresh; check network and Node-RED editor rights. |
| Password confirmation / policy error | Re-enter both masked fields identically, satisfy 8–128 printable-ASCII compatibility and avoid weak patterns. Never paste a password into logs to diagnose. |
| `ERR_AUTH_TRANSPORT` / HTTP consent warning | Check supported HTTPS, verified certificate and configured protocol. For truly HTTP-only devices, opt into one of the appropriate trusted-LAN exceptions rather than disabling TLS verification. |
| HTTP 401 / `ERR_AUTH_CURRENT_CREDENTIAL` | Confirm the currently stored **device** credential and target identity via a secure channel. A general Config password is not always the device password. Do not repeatedly retry incorrect passwords. |
| HTTP 429 / unreachable | Stop repeated polling and authentication attempts, check **other Shelly nodes** still using the old password, update them, and allow the device to recover. A 429 is not proof of wrong credentials. |
| Partial success / `verified-credential-save-failed` | **Do not rotate the whole fleet again.** Identify which devices changed, recover access with their **new** credential via the secure device UI, fix Node-RED encrypted credential storage, then individually Verify and repair. |
| Still fails after restart | Verify the effective Node-RED Context-store configuration, encrypted credential store **and its encryption key**, deployed Config reference and device access. Restore from your secured backups only after checking which device password is current; restoring old credentials alone cannot undo a device password change. |

For unresolved access, use your documented physical/vendor-supported recovery method on **one device**, then re-onboard it; do not guess repeated old passwords or expose secrets. Share only redacted timestamps, stable device IDs where appropriate, action/outcome/error codes and transport for diagnosis. Read the existing [device-auth safety/limitations](DEVICE-AUTH-1.0.8.md), [message API](DEVICE-AUTH-MESSAGE-API-1.0.8.md), [Security policy](../SECURITY.md), and [Safety and disclaimer](../README.md#safety-and-disclaimer). **The feature is available since 1.0.8; validate new firmware and optional paths before deployment.**