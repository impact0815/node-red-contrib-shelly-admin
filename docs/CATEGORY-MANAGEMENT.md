# Category management (1.0.7)

Shelly Admin 1.0.7 replaces the four hard-coded device-class choices with centrally managed categories in the existing `shelly-admin-config` node. The runtime still uses the compatible `deviceClass` field and the original four stable IDs, so existing flows and assignments continue to work.

## Upgrade behavior

On the first deployment after an upgrade, the existing categories are materialized in this order:

1. `standard` — **Standard**
2. `critical` — **Critical**
3. `test` — **Test device**
4. `poor-connection` — **Poor connection**

The IDs above do not change when a category is renamed or reordered. Existing config-node IDs, `admin` references, device assignments, per-device overrides, inventory, history, findings, and runtime state are not rewritten. The migration does not contact or modify a Shelly device.

## Managing categories

Open the shared Shelly Admin config node and select **Categories & Devices → Category configuration**.

- Rename the selected category by editing its name. A category has one stored name; the name is not localized per UI language.
- Add a category by entering a name and selecting the source for its initial settings.
- Move the selected category up or down to change the displayed order.
- Delete an empty category directly.
- Before deleting an occupied category, select another category as the reassignment target. Shelly Admin moves every assigned device to that target while preserving each device ID and all per-device overrides.
- At least one category must remain. The maximum is 10 categories.

Changes are stored only after **Update/Deploy** in Node-RED.

## What is copied when a category is created

**General defaults** creates a category with no category-specific overrides. The normal general settings therefore remain inherited.

Selecting an existing category copies only that category's policy settings, including its built-in preset where applicable and its explicit category overrides. The operation does **not** copy:

- device assignments;
- the source category ID;
- the source category name;
- per-device overrides;
- inventory or device records;
- history, findings, maintenance records, or runtime status.

The new category receives a new stable opaque ID. Renaming or reordering it does not change that ID.

## Configuration data

Category definitions are stored in the config node's `deviceCategories` property using schema `shelly-admin.device-categories/1`. Category policy overrides remain in `deviceClassSettings`; device assignments and per-device overrides remain in `deviceSettings`. This separation is intentional: display metadata can change without destabilizing policy keys or device references.

Example (abbreviated):

```json
{
  "deviceCategories": "{\"schema\":\"shelly-admin.device-categories/1\",\"categories\":[{\"id\":\"standard\",\"name\":\"Everyday devices\",\"order\":0},{\"id\":\"category-a1b2c3\",\"name\":\"Outdoor devices\",\"order\":1}]}",
  "deviceClassSettings": "{\"category-a1b2c3\":{\"pollIntervalSeconds\":300}}",
  "deviceSettings": "{\"synthetic-device\":{\"deviceClass\":\"category-a1b2c3\",\"overrides\":{}}}"
}
```

Do not hand-edit IDs in exported flows. Use the editor to create, move, rename, reassign, or delete categories.

## Local display names and rooms

The same **Categories & Devices** tab also stores optional per-device presentation metadata:

- **Local display name** (`displayName`): the human-readable name used by Shelly Admin and the supplied Dashboards.
- **Room** (`room`): a free-text room assignment; existing room values are offered as suggestions.

Both values are normalized to one line and limited to 80 characters. They are stored under the stable device ID in `deviceSettings`, survive temporary inventory removal and rediscovery, and are never sent to the device. The original Shelly-reported `name` remains available separately. Clear a field and deploy to restore the normal name fallback or remove the room assignment.


## Optional floors and the updated Dashboard (introduced in 1.0.7)

The **Categories & Devices** editor now stores `floor` in the existing per-device `deviceSettings` map, alongside `displayName` and `room`. All three values are presentation-only and keyed by the unchanged Shelly ID; none is pushed to the Shelly device. Floor is optional, max. 80 characters. The input is an editable datalist with initial suggestions `KG`, `EG`, `OG`, `DG`, `Sonstige` and all previously used custom floors. No floor taxonomy or building administrator is required. A room name can occur on more than one floor. An empty floor means *Not assigned*. Legacy 1.0.6/earlier or 1.0.7 configs without a `floor` load with an empty floor, keeping original room, category, name, IP, credentials and device ID. Clearing a floor removes the floor assignment on the next inventory refresh, not the room or name.

The complete importable FlowFuse Dashboard 2 example, `examples/08-dashboard-safe-change-tls.json`, consumes `displayName`, `room`, `floor`, `categoryName` and unchanged `name`. It retains the previous TLS, safe-change, firmware, backup/restore planning, power, health and Findings components and guards. You can search the local name, original name, floor, room, model, category or IP; use independent floor/room/category/status filters; sort by name, floor, room, device category, status or numeric IP; and group cards by floor or by floor-qualified room (two bathrooms on separate floors remain distinct). The existing hardware-type, generation, firmware, power and other controls remain. Unassigned floors/rooms are shown as such and are filterable. The Node-RED Config, Monitor and Maintenance selectors show `Floor: ...`/`Etage: ...` only when set, followed by the room, while selection remains based on the stable ID.

For an existing Dashboard, **export and disable** the old tab before importing the replacement; avoid parallel copies. On the imported `Shelly HTTP (authenticated)` request node, choose your existing Shelly Admin configuration; credentials are not embedded in the example. Deploy then run a read-only inventory refresh and check that the assigned floor and room are visible. Node-RED and FlowFuse Dashboard must already be installed; `@flowfuse/node-red-dashboard` is declared in the flow's `global-config`. The full release set includes a ready-to-install npm TGZ and source/release ZIPs; earlier versions were published. For future releases run `npm run release:build` including release-status and secret/privacy audits.

## Critical safeguard in the Dashboard

In **Categories & Devices → Category configuration**, select a category in **Select category** and set **Mark as critical**. This option controls the Crit/shield indicator and the second confirmation on switch controls; the backend command gate uses the same boolean. It is **not** determined from the category name. Old setups with no flag keep the original `critical` ID protected even after rename. New categories default to unprotected, or copy the flag from an existing source category when creating from it. This does not change hardware settings or alerts.

## Category editor layout

The highlighted **Select category** selector is the single source of UI selection: changing it updates the name, Critical checkbox and **Category policies: [category]** policy section together. **Add, reorder or delete categories** is a separate section for creation with name and source settings, ordering and deletion. A newly created category becomes selected automatically. The transfer target appears only when an occupied category is being deleted. Short contextual help keeps the editor compact. No additional persisted UI fields or schema are introduced.

## Layout of Categories & Devices

1. **Category configuration:** select a category; edit its name and **Mark as critical** flag. The selection drives **Category policies: [name]** (checkbox **Use general settings** for each property) and **Assigned devices & maintenance**.
2. **Add, reorder or delete categories:** add with initial general/category values; move or delete the currently selected category (occupied categories require explicit transfer and confirmation).
3. **Device configuration:** **Select device** → **Device identity & location** → **Category assignment** → **Device-specific policies** (checkbox **Use category settings**) → **Device status & maintenance**.

This is a label and layout revision only; no stored field or safety behavior changes.

Note: **Use general settings** removes an explicit category override. For the four legacy category IDs, existing built-in presets still take precedence over general settings when a preset exists; these are preserved for upgrade compatibility.

### Per-category and per-device timeouts

`timeoutMs` and `firmwareCheckTimeoutMs` inherit General → Category → Device (500–30,000 ms). **Poor connection** defaults to 5,000 ms; other categories to 2,500 ms. Offline thresholds are independent. Firmware checks use the effective per-device timeout.
