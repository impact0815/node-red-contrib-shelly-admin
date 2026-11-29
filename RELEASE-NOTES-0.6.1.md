# @impact0815/node-red-contrib-shelly-admin 0.6.1

## Summary

0.6.1 is a compatibility and editor-usability patch for 0.6.0. It does not rename node types, change output wiring, replace config nodes, or change persisted config-node IDs.

## Fixed: 0.5.x config-reference upgrade

- Existing 0.5.x `shelly-admin-config` nodes no longer become editor-invalid merely because their persisted flow does not contain numeric fields introduced in 0.6.0.
- The discovery node therefore keeps accepting its existing `admin` reference instead of showing `Invalid properties: admin` after the package upgrade or explicit re-selection.
- Missing/empty legacy numeric values are accepted only for migration and receive the existing documented runtime/editor defaults. Non-empty malformed values remain invalid.
- Opening and saving the existing config node writes concrete 0.6.x defaults into the same node. No replacement config node and no flow rewiring are required.

## Config-editor guidance

- Added localized English/German inline help for every 0.6.x transport, TLS, mixed-credential, backup, snapshot and desired-state field.
- Each explanation states purpose, default, unit where applicable, and operational effect.
- Added the previously declared trusted-CA credential field to the editor.
- Exposed the existing backup chunk-size and post-reboot timeout settings with their runtime ranges and defaults.
- Clarified that changing the backup directory does not move files, retention deletes archives and separate keys, freshness is status-only, desired state never applies settings, and disabling automatic snapshots does not remove existing snapshots or the manual action.
- Updated both READMEs and both Message API documents to match the editor text.

## Compatibility

- Version change: `0.6.0` → `0.6.1` only.
- Existing config-node IDs, operational node IDs, `admin` references, node type names, three-output wiring, message contracts and persisted state remain unchanged.
- The 0.6.0 P0/P1/P2 runtime behavior is otherwise unchanged.

## Regression coverage

The 0.6.1 test suite evaluates the real editor registrations with a strict numeric validator and imports representative persisted 0.5.x config/discovery objects. It verifies that:

1. the legacy config node is valid before being opened or saved;
2. the discovery node retains the exact existing config-node ID;
3. explicitly re-selecting the same config node leaves the reference and validity unchanged; and
4. every new 0.6.x editor field has localized inline help, including defaults and units for numeric settings.

Run before installation:

```bash
npm ci
npm run check
npm run test:coverage
npm run release:build
```
