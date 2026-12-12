# @impact0815/node-red-contrib-shelly-admin 1.0.7

## Managed categories, local display names, and rooms

Version 1.0.7 is based on the published 1.0.6 release. It adds central category management plus local, human-readable device identities and room assignments in the existing Shelly Admin configuration node.

### Highlights

- Keeps the four existing categories and their stable IDs during automatic migration.
- Supports up to 10 categories in total.
- Renames and reorders categories without changing IDs or device assignments.
- Creates categories from general defaults or from the policy settings of an existing category.
- Copies settings only—never assignments, IDs, names, per-device overrides, inventory, history, findings, maintenance records, or runtime status.
- Deletes empty categories and offers explicit device reassignment before an occupied category can be deleted.
- Keeps the `Select category` category selector synchronized immediately after add, rename, move, and delete operations; the reassignment target is a separate labelled control.
- Stores one user-defined name per category; category names are not language-specific.
- Adds an optional local display name and room to every inventoried device.
- Stores local names and rooms only in Node-RED. The Shelly-reported device name is retained and no device configuration is changed.
- Exposes `displayName`, `room`, `categoryName`, and the unchanged raw `name` to inventory, monitoring, maintenance, finding, and Dashboard consumers.
- Shows the assigned room immediately after the display name in the Config, Monitor and Maintenance device dropdowns (e.g. `Lamp · Room: Kitchen · Type · IP`); devices without a room retain the previous layout, sort behavior and device IDs.
- Updates both supplied Dashboard flows to prefer local display names, search rooms and category names, show room assignments, and group device cards by room.
- Keeps all management in the shared `shelly-admin-config` node.

### Compatibility and migration

The original IDs `standard`, `critical`, `test`, and `poor-connection` remain unchanged. Existing config-node IDs, `admin` references, `deviceClass` values, `deviceClassSettings`, `deviceSettings`, credentials, inventory, history, and state schema 2 data remain compatible. Migration is automatic and does not contact or modify devices.

Existing `deviceSettings` entries are extended additively with optional `displayName` and `room` strings. Empty fields preserve the previous Shelly-name/hostname/ID fallback. Local metadata remains attached to the stable device ID even when a device is temporarily absent from inventory and later rediscovered.

The editor snapshot advances additively to `shelly-admin.device-settings/3`. Runtime and message contracts continue to use `deviceClass` for compatibility, and the original device `name` remains available beside the local `displayName`.

### Documentation and examples

- Added English and German category, local-name, room, and upgrade guidance.
- Added a fully commented, importable category-management example with synthetic data and no credentials.
- Updated both READMEs, upgrade guides, example guides, changelog, build information, release runbook, and Dashboard examples.

### Verification and privacy

The release adds regression coverage for migration, stable IDs, ordering and naming, immediate `Select category` synchronization for the rename-then-add fifth-category workflow, default/source setting copies, the 10-category limit, occupied-category reassignment, per-device override preservation, local metadata normalization and clearing, raw-name preservation, room propagation, Dashboard use, snapshot metadata, and editor controls. The mandatory release gate scans source, exact npm-pack contents, and all distribution archives for secrets and privacy-sensitive data.

Category management, display names, and rooms perform no Shelly hardware writes. Back up Node-RED before upgrading, keep the existing configuration node rather than recreating it, and import the updated Dashboard example if an existing Dashboard should use the new fields.


## Optional floors and the updated Dashboard (historical 1.0.7)

The **Categories & Devices** editor now stores `floor` in the existing per-device `deviceSettings` map, alongside `displayName` and `room`. All three values are presentation-only and keyed by the unchanged Shelly ID; none is pushed to the Shelly device. Floor is optional, max. 80 characters. The input is an editable datalist with initial suggestions `KG`, `EG`, `OG`, `DG`, `Sonstige` and all previously used custom floors. No floor taxonomy or building administrator is required. A room name can occur on more than one floor. An empty floor means *Not assigned*. Legacy 1.0.6/earlier or 1.0.7 configs without a `floor` load with an empty floor, keeping original room, category, name, IP, credentials and device ID. Clearing a floor removes the floor assignment on the next inventory refresh, not the room or name.

The complete importable FlowFuse Dashboard 2 example, `08-dashboard-safe-change-tls-1.0.7.json`, consumes `displayName`, `room`, `floor`, `categoryName` and unchanged `name`. It retains the previous TLS, safe-change, firmware, backup/restore planning, power, health and Findings components and guards. You can search the local name, original name, floor, room, model, category or IP; use independent floor/room/category/status filters; sort by name, floor, room, device category, status or numeric IP; and group cards by floor or by floor-qualified room (two bathrooms on separate floors remain distinct). The existing hardware-type, generation, firmware, power and other controls remain. Unassigned floors/rooms are shown as such and are filterable. The Node-RED Config, Monitor and Maintenance selectors show `Floor: ...`/`Etage: ...` only when set, followed by the room, while selection remains based on the stable ID.

For an existing Dashboard, **export and disable** the old tab before importing the replacement; avoid parallel copies. On the imported `Shelly HTTP (authenticated)` request node, choose your existing Shelly Admin configuration; credentials are not embedded in the example. Deploy then run a read-only inventory refresh and check that the assigned floor and room are visible. Node-RED and FlowFuse Dashboard must already be installed; `@flowfuse/node-red-dashboard` is declared in the flow's `global-config`. The full release set includes a ready-to-install npm TGZ and source/release ZIPs; it is deliberately **not published** to npm or GitHub. Before publication, run `npm run release:build` (including the mandatory source, npm-pack and distribution secret/privacy audit).

## Dashboard critical flag per category (original development)

The **Mark as critical** checkbox in **Shelly Admin Config → Categories & Devices → Category configuration** is independent of the category's display name. It marks devices in that category with the **Crit/shield** icon and requires an extra confirmation before relay/plug switching. The server-side command gate enforces the same flag; no label or client-provided confirmation can bypass it. This is a switching safeguard, not temperature severity or notification priority.

The flag is persisted in `deviceCategories.categories[].dashboardCritical` using the existing category schema. Missing flags on older configurations default to `true` for the original stable ID `critical`, and `false` for all other IDs, regardless of names. Thus renaming original `critical` to `Gen1` retains protection; creating a new category *named* `Critical` does not enable protection unless checked or copied from a protected category. Explicit `false` is respected, even for the original `critical` ID. Copying category settings also copies this flag; renaming, reordering, device reassignment and migrations preserve other settings, local names, rooms, floors and existing IDs. Both Dashboard flows now carry `dashboardCritical` from inventory to their model and switching UI and enforce it at the switch-command gate. Reimport/replace the existing Dashboard tab safely to use the updated example; do not deploy duplicate active dashboards. The package remains **original development**.

## Intuitive category editor

The Categories & Devices tab now opens category editing with a clearly highlighted **Select category** selector. Immediately below are the **category name** and independent **Mark as critical** checkbox; the policy section explicitly says **Category policies: [selected category]**. The separate **Add, reorder or delete categories** section provides new-category name, initial settings inherited from General defaults or copied from a selected category, Add, Move up/down and Delete. New categories become selected immediately. Device reassignment appears only after Delete is chosen for an occupied category, followed by explicit transfer-and-delete confirmation. Short contextual hints replace the previous long yellow help. All selectors, policies, name and count summaries update immediately on change; stable IDs and the existing schema are unchanged.

## Category and device configuration UI (final historical 1.0.7 revision)

The **Categories & Devices** tab first presents **Category configuration**, with a single prominent **Select category** control followed by **Category name** and **Mark as critical**. The selected category controls **Category policies: [name]** and **Assigned devices & maintenance**. The separate **Add, reorder or delete categories** section provides creation, movement, and guarded deletion; the redundant **Order / delete** heading has been removed.

Below, **Device configuration** is divided into **Select device**, **Device identity & location** (local display name, room, floor, original Shelly name), **Category assignment**, **Device-specific policies** (including effective values and origin), and **Device status & maintenance** (uptime, reboots and inventory). Policy inheritance is now labelled **Use general settings** for categories and **Use category settings** for devices. These are display labels only: a checked box still means no explicit override. The previous precedence of device → category → general remains unchanged. English and German editor locales and help, the category example and the safe-change/TLS Dashboard import guide were updated.

No stored category, device, policy, metadata or schema fields change in this revision. The existing `dashboardCritical` switching guard, migration, display names, rooms, floors, dashboard search/grouping, TLS and maintenance behavior are retained. New regression tests cover the bilingual labels, section order, inheritance UI wiring, migration and guard exposure. The package remains **original development** pending an on-system Node-RED UI/flow acceptance check.

## Categories & Devices help and location sorting (1.0.7 correction)

The introductory help now correctly directs users to select a category **below** the message (also corrected in German). The previously empty yellow strip beneath the device picker was an always-rendered `form-tips` status container after an inventory request succeeded. It now disappears when empty, while loading and failed-inventory messages remain visible.

The **Sort by** menu in the configuration editor now offers **Room** and **Floor/Level** in addition to Type, Name and IP (German: **Raum**, **Etage/Ebene**). Sorting uses the locally configured room/floor text, compares naturally and case-insensitively, places unassigned locations last, and uses device name and IP for stable tie-breaking. The active location field leads the device dropdown and appears bold, including an explicit *Not assigned* label where necessary. Choices persist in the existing per-view local-storage key. No persisted settings schema, IDs, category assignments, hardware state, device policy or Dashboard behavior changes; the correction remains original development pending Node-RED UI verification.
