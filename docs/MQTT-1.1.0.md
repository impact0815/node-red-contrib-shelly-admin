# MQTT administration 1.1.0 – operator guide

This guide describes the MQTT management in the **MQTT Settings** tab of the Shelly Admin configuration node: one fleet-wide MQTT standard, optional per-device overrides, a read-only comparison of actual and desired state, and a guarded, explicitly confirmed write path.

Existing Dashboard, switching, scheduled reboot and device-authentication/password-rotation flows are independent of this feature and remain unchanged.

## 1. Supported devices

| Generation | Interface | Writable fields |
|---|---|---|
| Gen2, Gen3, Gen4 | RPC `MQTT.GetConfig`, `MQTT.SetConfig`, `MQTT.GetStatus`; device name from `Sys.GetConfig` (fallback `Shelly.GetDeviceInfo`) | MQTT enabled, server, client ID, topic prefix, MQTT Control, RPC over MQTT, RPC notifications, status notifications |
| Gen1 (allowlisted model codes only) | Authenticated HTTP `/shelly`, `/settings`, `/status` | MQTT enabled (`mqtt_enable`), server (`mqtt_server`), MQTT ID (`mqtt_id`, also the topic identity under `shellies/`) |
| Gen1 with an unknown model code | read-only | none – shown with a localized "unsupported model" explanation |
| Unknown generation | – | excluded from the MQTT selection |

**Never written:** MQTT username/password, TLS (`ssl_ca`) and client certificates (`use_client_cert`). They are listed as *experimental* in previews, existing values on the device are left untouched by the partial writes, and no secret is shown in previews or logs.

Official API references: <https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/Mqtt/> and <https://shelly-api-docs.shelly.cloud/gen1/>.

## 2. Define the fleet standard

1. Open the Shelly Admin **configuration** node → **MQTT Settings**.
2. **Broker:** either select a `mqtt-broker` configuration that already exists in Node-RED (only *host and port* are copied – never credentials, TLS or certificates) or enter host and port manually.
3. **Profile:** *Standard* (MQTT, MQTT Control, RPC over MQTT and status notifications on; RPC notifications off), *Monitoring only* (no Control/RPC) or *Custom*.
4. **Topic syntax:** `shellies/{deviceName}`, `shellies/{deviceId}`, `shellies/{floor}/{deviceName}`, `{deviceId}` or a custom template with these placeholders. Names are normalized to lower-case ASCII with hyphens (`Küche Licht` → `kueche-licht`); generated duplicates receive a stable device-ID suffix, manual collisions fail closed.
5. **Per-device overrides:** untick **Global / automatic** for a field to set a local value; **Reset to standard** removes the local values in the editor draft. Categories are not part of the MQTT inheritance model.
6. Approve the broker (section 3), then **Update** and **Deploy**.

### Device name and identity rules

- The `{deviceName}` placeholder uses the name **configured on the Shelly** (Gen2+: `Sys.GetConfig.device.name`; Gen1: `/settings.name`), then the persisted inventory name, the local display name and the hostname. A Dashboard display name (for example "XBox") is local Node-RED metadata and is never written to the Shelly – set the intended name on the device itself if the topic should follow it.
- If only the device ID is known, the preview marks a *name fallback* and does not offer a write until the name is resolved or a manual topic override is set.
- An existing equivalent prefix (differing only in case) and the existing client ID are kept unchanged to avoid breaking subscriptions (origin `existing`).
- Changing a topic prefix can require adapting subscriptions in Node-RED and other MQTT consumers.

## 3. Trusted brokers

Directly below host and port is the **Trusted brokers** section.

- The list is **empty by default**, for new and upgraded installations. No broker address is shipped with the package.
- Brokers found in Node-RED are only suggestions; they are **never trusted automatically**.
- To approve: check host and port, tick *I trust this broker (host and port)*, click **Approve current host:port**, then **Update** and **Deploy**.
- An approval applies to exactly this `host:port`. Different spellings of the same broker (hostname versus IP, DNS aliases) are **not** treated as equivalent – approve each target you actually use.
- Trust is required whenever a write would **switch MQTT on** or **change the server**. The backend checks it when the write preview is prepared and again immediately before each device is written. Removing an approval (and deploying) blocks subsequent writes towards that target.
- Read-only actual-state queries never require trust.

## 4. Read, prepare, write

| Step | Button | Effect |
|---|---|---|
| 1 | **Read actual state / preview** | Read-only. Shows actual MQTT values, broker connection, desired values and differences per device. Never enables writing. |
| 2 | **Prepare write preview (deployed settings)** | Uses only the *deployed* settings. Returns a single-use authorization valid for 5 minutes if every selected device is readable, supported and permitted. |
| 3 | **Confirm write / verify** | Asks for confirmation, separately for a broker change and for a required reboot, then writes only the differing fields and reads the device again. |

When **Confirm write / verify** is disabled, the reason is shown directly below the buttons and as a tooltip, for example:

| Reason | What to do |
|---|---|
| Write not prepared | Run *Prepare write preview* for the selected devices. |
| Read-only query | The last action was a read; prepare a write preview. |
| Unsaved editor changes | **Update** and **Deploy** first. |
| Broker not approved | Approve the target under *Trusted brokers*, Update, Deploy. |
| Device not completely readable | Configuration or broker status could not be read; check reachability and authentication. |
| Unsupported model/generation | Deselect the device. |
| Device name fallback | Set a device name on the Shelly or a manual topic override. |
| Invalid deployed target | Correct host, port, prefix or override, Update, Deploy. |

The same codes are returned by the server as `blockedReasons` in the preview response.

### Broker changes

If the preview contains a server change (for example `192.0.2.11:1883` → `broker.example:1883`), the preview shows a *possible alias* note, and writing requires an **additional confirmation** listing every affected device with old and new target. The application cannot prove that two addresses reach the same broker; check DNS/network yourself before confirming.

### During and after the write

- Each device is read again immediately before writing. If its configuration, name, IP or identity changed since the preview, the device is skipped (`ERR_MQTT_STALE`, `ERR_MQTT_TARGET_CHANGED`).
- Gen1 identity is re-checked through `/shelly` right before the `/settings` request.
- If the device reports that a restart is required, the restart runs only with the separate reboot confirmation; otherwise the result is `restart-required`.
- Results per device: `verified`, `broker-disconnected`, `drift`, `verification-pending`, `restart-required` or `error` with a code. A successful write does not prove a broker connection – this is checked separately via the status read.
- After every write response the editor reads the devices again and shows the refreshed values. A new write always needs a new preview.
- Partial failures affect only the respective devices. There is no automatic rollback; the result contains the previous non-secret values for manual recovery.

## 5. Recommended validation on your installation

Automated tests do not replace a check on real devices and brokers:

1. Hardware check with a single device per generation in use (Gen1 and Gen2+): read, prepare, write, verify, broker connection and topic subscriptions.
2. Include one restart-required change and one temporarily unreachable device.
3. Check the editor in English and German (browser/Node-RED language).
4. Only then roll out to further devices in small groups.

## 6. Troubleshooting

- **Behaviour did not change after installing a new package version:** Node-RED keeps the previously loaded module in memory. Restart Node-RED (for Docker: `docker restart <container>`), then reload the editor.
- **`ERR_MQTT_SERVER`:** the *desired* broker target is invalid or missing; actual-state reads still work.
- **Configuration read, status unavailable:** `MQTT.GetConfig` succeeded but `MQTT.GetStatus` did not; no write is offered for this partial result.
- **`ERR_MQTT_BROKER_CHANGE_CONFIRM`:** the broker-change confirmation was not given.
- **`ERR_MQTT_BROKER_NOT_TRUSTED`:** the trust approval was removed after the preview, or the deployed list does not contain the exact target.
