# Upgrading to 1.0.7

## Before the upgrade

1. Export the current Node-RED flows, especially the existing `shelly-admin-config` node and any imported Shelly Dashboard tab.
2. Stop write operations and wait for active maintenance to finish.
3. Back up the Node-RED user directory or Docker `/data` volume.
4. Record the current package version and confirm that a rollback copy is usable.

## Install

Published package (only after a later release; NOT available yet):

```bash
cd ~/.node-red
npm install --omit=dev --no-audit --no-fund @impact0815/node-red-contrib-shelly-admin@1.0.7
```

Supplied TGZ:

```bash
cd ~/.node-red
npm install --omit=dev --no-audit --no-fund /path/to/impact0815-node-red-contrib-shelly-admin-1.0.7.tgz
```

Restart Node-RED. Keep the existing `shelly-admin-config` node and stored credentials; do not recreate node IDs or links.

## Automatic category migration

The first deployment materializes the previous hard-coded categories as centrally managed definitions with the same IDs: `standard`, `critical`, `test`, and `poor-connection`. Existing `deviceClassSettings`, `deviceSettings`, device assignments, per-device overrides, config-node IDs, `admin` references, inventory, history, findings, and runtime state remain intact.

Open **Categories & Devices → Category configuration** and verify the names, order, and member lists. Saving the node writes schema `shelly-admin.device-categories/1`. The migration does not contact or modify a Shelly device.

Read [Category management](CATEGORY-MANAGEMENT.md) before deleting or reassigning categories.

## Local display names and rooms

In **Categories & Devices**, select a device and optionally enter a **Local display name** and **Room**. Both values are stored under the stable device ID in `deviceSettings`; the name reported by the Shelly remains unchanged. Clearing the local name restores the previous Shelly-name/hostname/ID fallback, and clearing the room removes the assignment. Deploy the config node to persist the values.

## Dashboard

Category management alone does not require replacing an already imported 1.0.6 Dashboard. To display, search, or group by the new local names and rooms, back up and disable the previous Dashboard tab, then import `08-dashboard-safe-change-tls-1.0.7.json`. Avoid running old and new Dashboard copies in parallel. If several Shelly Admin configurations are deployed, open **Shelly HTTP (authenticated)** and select the correct configuration.

## Verify

1. Confirm that Node-RED starts without module or credential errors.
2. Open the existing config node and confirm the same four category IDs and all expected device assignments.
3. Rename and reorder a category, deploy, reopen the editor, and confirm the ID and assignments did not change.
4. In a non-production test, create a category from general defaults and another from an existing category; confirm no devices are automatically assigned.
5. Give one test device a local display name and room, deploy, reopen the editor, and confirm the Shelly-reported name is still present separately.
6. Run a read-only full/incremental scan and one complete monitor cycle; verify `displayName` and `room` in the output and updated Dashboard.
7. Test authenticated status/config reads on one Gen1 and one Gen2+ device.
8. Run a read-only TLS fleet check if TLS automation is used.
9. Test a non-critical switch only after the read-only checks pass.

## Rollback

Stop Node-RED, restore the saved user directory or `/data` volume, reinstall the previous package if needed, and restore the previous flow export. Do not hand-edit category IDs during rollback.


## Optional floors and the updated Dashboard (unpublished 1.0.7)

The **Categories & Devices** editor now stores `floor` in the existing per-device `deviceSettings` map, alongside `displayName` and `room`. All three values are presentation-only and keyed by the unchanged Shelly ID; none is pushed to the Shelly device. Floor is optional, max. 80 characters. The input is an editable datalist with initial suggestions `KG`, `EG`, `OG`, `DG`, `Sonstige` and all previously used custom floors. No floor taxonomy or building administrator is required. A room name can occur on more than one floor. An empty floor means *Not assigned*. Legacy 1.0.6/earlier or 1.0.7 configs without a `floor` load with an empty floor, keeping original room, category, name, IP, credentials and device ID. Clearing a floor removes the floor assignment on the next inventory refresh, not the room or name.

The complete importable FlowFuse Dashboard 2 example, `08-dashboard-safe-change-tls-1.0.7.json`, consumes `displayName`, `room`, `floor`, `categoryName` and unchanged `name`. It retains the previous TLS, safe-change, firmware, backup/restore planning, power, health and Findings components and guards. You can search the local name, original name, floor, room, model, category or IP; use independent floor/room/category/status filters; sort by name, floor, room, device category, status or numeric IP; and group cards by floor or by floor-qualified room (two bathrooms on separate floors remain distinct). The existing hardware-type, generation, firmware, power and other controls remain. Unassigned floors/rooms are shown as such and are filterable. The Node-RED Config, Monitor and Maintenance selectors show `Floor: ...`/`Etage: ...` only when set, followed by the room, while selection remains based on the stable ID.

For an existing Dashboard, **export and disable** the old tab before importing the replacement; avoid parallel copies. On the imported `Shelly HTTP (authenticated)` request node, choose your existing Shelly Admin configuration; credentials are not embedded in the example. Deploy then run a read-only inventory refresh and check that the assigned floor and room are visible. Node-RED and FlowFuse Dashboard must already be installed; `@flowfuse/node-red-dashboard` is declared in the flow's `global-config`. The full release set includes a ready-to-install npm TGZ and source/release ZIPs; it is deliberately **not published** to npm or GitHub. Before publication, run `npm run release:build` (including the mandatory source, npm-pack and distribution secret/privacy audit).

## 1.0.7 category dashboard flag / Kritisches Dashboard-Flag

Existing configurations with no `dashboardCritical` value automatically keep the original stable `critical` category ID protected; all other category IDs default to false. Explicit boolean values take precedence over names. The migration does not change IDs, device assignments, local display names, rooms, floors, or policies. Import the updated Dashboard example separately to use the flag in the UI and switching command validation.

The 1.0.7 category editor now has a single prominent selector, contextual policy heading, separate management actions and conditional device transfer. All persisted category fields keep their existing format; dashboard Critical is a per-category boolean.
