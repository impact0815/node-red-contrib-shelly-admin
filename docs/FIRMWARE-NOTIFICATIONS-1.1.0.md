# Firmware updates and the firmware summary (1.1.0)

English (default) · [Deutsch](FIRMWARE-NOTIFICATIONS-1.1.0.de.md)

When Shelly publishes new firmware, many devices report an update at the same time. Up to 1.0.x every device produced its own warning, so a single firmware release could fill the alert list with ten or more nearly identical entries. From 1.1.0 these offers are combined into **one firmware summary**, and you choose how often it is flagged for notification.

Screenshots come from a real installation; device names and IP addresses were replaced by placeholders (`192.0.2.x` is a documentation-only address range).

## What changed

![Before 1.1.0: one alert per device for the same firmware release](images/firmware-alerts-overview-1.1.0-before.png)

*Before 1.1.0: every device with a stable update had its own entry in **Active alerts**, and its device card turned orange.*

From 1.1.0:

- **One summary** in *Active alerts*, for example: *Stable firmware updates are available for 10 device(s) (version 2.2.2). 10 device(s) additionally offer a beta (not installed automatically).* The summary shows the number of devices, the target versions and the selected notification frequency. Tapping it opens the **Firmware** view.
- **Device cards** no longer turn orange only because a stable update is available. The blue update badge (for example `2.2.0 → 2.2.2`) stays visible on the card and in the table.
- **Device details** still list the firmware note of that device under *Notes (information only)*.
- **Beta offers** are counted in the summary text but are never treated as a stable update. Opt-in beta-only notices (configuration node → *Show beta firmware notices*) keep their own once-per-beta-version behaviour.
- Devices whose firmware notifications are switched off in their category or device settings are not part of the summary.
- Firmware checks, the Firmware view, update eligibility and the maintenance node are **unchanged**. Nothing is ever updated automatically.

![Before 1.1.0: device card in warning state because of a firmware update](images/firmware-device-tile-1.1.0-before.png)

*Before 1.1.0: the firmware offer alone put the card into the warning state ("1 warning"). From 1.1.0 the card keeps the update badge but no longer counts the offer as a warning.*

## How often am I notified?

Configuration node → tab **General settings** → section **Discovery and firmware** → **Firmware notifications**:

| Setting | Behaviour |
|---|---|
| **Every time** | Every monitor run that still finds offers flags the summary for notification. |
| **Once a day** (default, recommended) | A newly offered firmware is flagged immediately; otherwise at most once every 24 hours while updates remain. |
| **Once per new firmware** | Only a firmware that was not offered before (device + stable version) is flagged. |

The setting controls the `notify` flag of the summary, which notification flows such as `05-notify-routing.json` use. The summary itself stays visible in the dashboard as long as updates are available (unless you acknowledge it, see below). The state (which offers were already notified, when the last notification happened) is stored with the other Shelly Admin state and survives Node-RED restarts.

Devices that finish updating never re-open the summary. A device that is briefly unreachable keeps its last known offer, so it does not trigger a new notification when it comes back.

## Seen and Accept

The summary has the usual buttons:

- **Seen** – no longer counted as a warning; the summary moves to *Seen alerts*.
- **Accept** – removes the current summary from all active views.

Both apply to the **current firmware episode**. As soon as a firmware is offered that was not offered before, a new episode starts and the summary is shown again. When all devices are up to date the summary disappears and its acknowledgement is removed.

## Firmware view

![Firmware view with ten selected updates, stable target and beta offer](images/firmware-updates-1.1.0.png)

The Firmware view lists every device with an update, the current and target version and, separately, a beta offer. Select devices, run a **Dry run**, then **Run updates** while maintenance is unlocked. The stable policy of the maintenance node applies.

## For flow builders

The monitor alerts output now contains one additional observation:

```json
{
  "id": "fleet:firmware-summary",
  "kind": "firmware-summary",
  "fleet": true,
  "deviceId": "global",
  "severity": "warning",
  "lifecycle": "present",
  "notify": true,
  "notificationFrequency": "daily",
  "nextNotificationAt": "2026-12-23T08:00:00.000Z",
  "title": "Firmware updates",
  "titleDe": "Firmware-Updates",
  "summaryText": "Stable firmware updates are available for 10 device(s) (version 2.2.2).",
  "summaryTextDe": "Für 10 Gerät(e) sind Stable-Firmwareupdates verfügbar (Version 2.2.2).",
  "firmwareSummary": { "devices": 10, "versions": ["2.2.2"], "latestStable": "2.2.2", "betaOffers": 10, "offers": [{ "deviceId": "…", "name": "…", "current": "2.2.0", "stable": "2.2.2", "beta": "2.3.0-beta1" }] }
}
```

Per-device `firmware-update` observations are still emitted (health output, editor findings, device details) but carry `"notify": false` and `"aggregatedInto": "fleet:firmware-summary"`. When the last update is installed, the summary is sent once with `"lifecycle": "cleared"`. Flows that only forward `notify === true` therefore receive one message per notification instead of one per device. See also the [Message API](MESSAGE-API.md#firmware-summary-110).
