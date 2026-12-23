# Dashboard example 08 – guided tour (1.1.0)

English (default) · [Deutsch](DASHBOARD-1.1.0.de.md)

Screenshots come from a real installation; device names, IP addresses, IDs, host names and checksums are blurred. Every view follows the **DE / EN** switch at the top right – the choice applies to all cards at once and is remembered in the browser. Without a stored choice the browser language is used.

Import [`examples/08-dashboard-safe-change-tls.json`](../examples/08-dashboard-safe-change-tls.json) and connect the named Link nodes as described in the [examples guide](../examples/README.md). When updating an existing dashboard, import with **Replace** so node IDs and Link connections stay intact.

## 1. Fleet overview

![Fleet overview with device cards grouped by device type](images/fleet-overview-1.1.0.png)

- **Header:** online/offline count, switched-on outputs, alerts, available updates, total power and the hottest device.
- **Buttons:** *Poll now*, *Check inventory*, *Full scan*, *Check firmware* (read-only) and *Maintenance locked/unlocked*. Real updates, reboots, backups and certificate deployments only work while maintenance is unlocked (10 minutes).
- **Status bars** on the right show the last Discovery, Monitor and Maintenance run.
- **Filters and grouping:** search by name, IP, model or ID; filter by status, floor, room, generation and class; switch between cards, table, alerts and energy view.
- **Each card** shows IP, generation, floor/room, HTTPS state, power, output buttons and firmware. Devices marked as *Critical* need a second confirmation before switching.

## 2. Stored backups

![Stored backups with current, outdated and missing backups per device](images/stored-backups-1.1.0.png)

Read-only overview of all backups stored in Node-RED, including imported ones. A backup older than 30 days counts as outdated. Selecting a device lists its backups and offers them for the restore preview. Downloading, key export and import are intentionally only available in the Node-RED editor – see [Off-site backups](BACKUP-OFFLINE-1.1.0.md).

## 3. Create backups for all devices

![Dry run for all devices with per-device result](images/fleet-backup-plan-1.1.0.png)

1. Choose the scope: only devices **without or with an outdated backup**, or **all Gen2+ devices**.
2. Optionally include devices marked as critical (extra confirmation) and clean up afterwards (keep only the newest N backups per device; imported backups are always kept).
3. Run **Dry run for all**. Every device shows what will happen: *will be backed up (reboot)*, *Gen1 (no backup possible)*, *backup requires firmware 2.x*, *backup current*, *offline* or *critical – skipped*.
4. Unlock maintenance, confirm that the listed devices reboot one after another and click **Create backups** twice.

Native backups need Gen2+ devices with **firmware 2.x or newer**; devices on firmware 1.x must be updated first. If nothing needs to be backed up, the start button stays disabled and the card explains why.

### Progress

![Running fleet backup with progress bar, current device and device list](images/fleet-backup-progress-1.1.0.png)

During the run the card shows a progress bar (*n of m devices done*), the current device and step, counters for successful, failed and skipped devices, a rough remaining time and the state of every device. **Cancel** finishes the current device and then stops – no further device reboots.

## 4. TLS fleet status

![TLS fleet rollout with last check and clickable counters](images/tls-fleet-status-1.1.0.png)

- **Recheck TLS state for every device** is read-only and needs no unlock. In example 08 it also runs automatically 2 minutes after start and daily at 03:30. The status line shows when the last check ran.
- Counters are clickable filters: verified, already secure, prepared, without HTTPS, unsupported, failed, not processed, DNS gate, not verifiable and no result. Gen1 devices are shown as unsupported right away.
- Without a configured CA the check only distinguishes *without HTTPS* from *HTTPS not verifiable*; certificates are never trusted without a CA.
- Preparing or deploying certificates requires the maintenance unlock. Details: [Optional custom CA](OPTIONAL-CUSTOM-CA.md).

## 5. Firmware updates

![Firmware view with selected updates, stable target and beta offer](images/firmware-updates-1.1.0.png)

- New firmware for many devices appears as **one firmware summary** in *Active alerts* instead of one alert per device. Tapping it opens this Firmware view; device cards keep the blue update badge but no longer turn orange only because of a stable update. The device details list the note under *Notes (information only)*.
- How often the summary is flagged for notification (*every time*, *once a day*, *once per new firmware*) is set in the configuration node. **Seen** and **Accept** apply until a firmware is offered that was not offered before.
- Select devices, run a **Dry run**, then **Run updates** while maintenance is unlocked. Beta versions are shown separately and are never installed under the stable policy.
- **Progress while it runs:** directly below the action bar a progress card shows the running action (firmware update, reboot or firmware check – also when it was started elsewhere, e.g. a scheduled reboot), the current step (*checking*, *installing update*, *waiting for device* …), *n of m devices*, the device currently in progress and the counters *Checked*, *Updated*/*Rebooted*, *Failed* and *Skipped*. The bar uses only the counters reported by the maintenance node – no estimated percentage or remaining time. **Cancel** stops the run after the device currently in progress.
- While a run is active, selection, **Dry run** and **Run updates** are disabled; the button names the running action (*Reboot running …*) and its tooltip explains why. After completion the card stays visible for 15 minutes with the result; failed devices show their reason in the list.

Details and before/after screenshots: [Firmware notifications](FIRMWARE-NOTIFICATIONS-1.1.0.md).

## 6. When an action is blocked

Only one maintenance action runs at a time. While a backup, TLS check, firmware check or update is running, the other maintenance buttons in the backup and configuration center are disabled and a banner names the running action and its progress. If a request is still refused (for example because another flow started an action at the same moment), the card shows the reason for 5 minutes – for example *Backup not started: TLS check is already running since 15:37 (0/27)* – and the alert view lists it under *Technical errors*. Reading views, filters and navigation stay available.

In the Firmware view the same refusal is shown above the progress card until the running action finishes; the card then shows the running action and its progress instead.

## Editor views

### Configuration node – Backups tab

![Backups tab in the Shelly Admin configuration node](images/config-backups-tab-1.1.0.png)

Choose a stored backup, download it as `.shellybackup`, export its key protected by a passphrase, or bring a backup file back. This page never writes to a Shelly device. Step by step: [Off-site backups](BACKUP-OFFLINE-1.1.0.md).

### Maintenance node – Security tab

![Security tab of the maintenance node with device selection and password management](images/maintenance-security-tab-1.1.0.png)

Audit device protection, set or rotate device passwords and remove protection – always with a dry run first. Step by step: [Security tab for beginners](SECURITY-TAB-BEGINNER-1.0.8.md).
