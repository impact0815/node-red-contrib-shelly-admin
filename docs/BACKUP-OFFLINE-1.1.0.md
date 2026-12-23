# Keep backups off-site and restore them (1.1.0)

**English** · [Deutsch](BACKUP-OFFLINE-1.1.0.de.md)

Shelly Admin creates encrypted native device backups and stores them in the Node-RED user directory (default: `shelly-admin/backups`). If that machine is lost, the backups are lost too. From 1.1.0 you can therefore keep backups **off-site** and bring them back into Node-RED later.

> **Important:** everything on this page concerns the backup store in Node-RED only. **No Shelly device is changed.** Restoring onto a device is still not implemented; the restore function remains a preview.

## Where do I do this?

![Backups tab in the Shelly Admin configuration node](images/config-backups-tab-1.1.0.png)

| Task | Where | Protection |
|---|---|---|
| Create a backup | Maintenance node (`msg.action = "backup"`) or dashboard example 08 → *Backup & configuration center* | dry run, unlock, confirmation |
| Overview: which devices have a current backup? | Dashboard example 08 → **Stored backups** card or `msg.action = "backup-list"` | read-only |
| Download a backup file, export the key, import a file | Node-RED editor → Shelly Admin configuration → **Backups** tab | Node-RED login and permissions |

Download, key export and import are intentionally available **only in the Node-RED editor**. The dashboard is often reachable on the home network without login, whereas the editor is protected by the Node-RED login (`adminAuth`). Without `adminAuth` the editor is unprotected as well – then the security of the Node-RED machine itself applies.

## Step by step: store a backup off-site

1. Deploy the configuration and create at least one backup.
2. In the editor open the **Shelly Admin configuration** (for example from a Discovery node → pencil icon next to the configuration) and choose the **Backups** tab.
3. Under **1 Choose a stored backup**, select a backup. Device, model, firmware, date, size, encryption and origin are shown.
4. Under **2 Store off-site**, click **Download backup file**. You receive `DeviceName_YYYYMMDD-HHMM.shellybackup`. It contains the backup and a checksum, **but never the key**.
5. If the backup is encrypted (default), also export the **recovery key**:
   - enter a passphrase of **at least 16 characters** twice – a randomly generated, much longer passphrase from a password manager is recommended;
   - confirm that you stored the passphrase safely;
   - click **Download key file**. The fields are cleared automatically afterwards.
6. Keep the backup file, the key file and the passphrase **separately**, e.g. files on a NAS or USB drive and the passphrase in a password manager.

Without the key file **and** the passphrase, an encrypted backup cannot be used after Node-RED is lost. The passphrase is not stored anywhere and cannot be recovered.

## Step by step: bring a backup back (e.g. after reinstalling)

1. Install Shelly Admin, set up the configuration and **deploy** it.
2. **Backups** tab → **3 Bring a backup file into Node-RED** → choose the `.shellybackup` file.
3. The file is **only checked** first (format, size, checksum). Device, model, firmware and date are shown. If the same backup already exists, you get a notice.
4. For encrypted backups, choose the matching **key file** and enter the **passphrase**.
5. Confirm that you checked device, model and date, then click **Import into Node-RED**. A confirmation prompt follows.
6. The backup then appears in the list and in the dashboard, marked *imported*.

An import always creates a **new entry**; existing backups are never overwritten. The same backup of the same device is not imported twice.

## Common messages

| Message | Meaning / remedy |
|---|---|
| *This configuration has not been deployed yet* | Deploy first, then open the tab again. |
| *Permission denied* | Download, key export and import need write permission (`shelly-admin.write` or `*`) in Node-RED. Listing and checking need read permission. |
| *Wrong passphrase, or the key file does not belong to this backup* | Each key file only works for exactly one backup (device ID and checksum). Use the matching pair. |
| *The file is damaged or was modified* | Checksum mismatch. Use another copy. |
| *No key is available for this backup* | The local key is missing (e.g. key directory deleted). Export is no longer possible. |

## Technical details

- **File format** `shelly-admin.offline-backup/1`: JSON with metadata (device ID, name, model, app, firmware, timestamps, encrypted flag), size, SHA-256 and the archive as Base64. Maximum archive size 16 MiB.
- **Key file** `shelly-admin.recovery-key/1`: the local key encrypted with `scrypt` (N=32768, r=8, p=1) and AES-256-GCM with random salt and nonce; bound to the device ID and SHA-256 of the backup.
- **Admin endpoints** (editor only, never via `httpNode`): `POST /shelly-admin/config/:id/backup/{list|inspect}` with `shelly-admin.read`, `POST …/backup/{download|recovery|import}` with `shelly-admin.write`. Also required: `X-Requested-With: XMLHttpRequest`, same origin (`Origin`/`Referer`, `Sec-Fetch-Site`); responses carry `Cache-Control: no-store`. Errors are reported as codes (`ERR_…`) only.
- **Message API** `backup-list` (Maintenance node, read-only): see [Message API](MESSAGE-API.md). Returns metadata only – no archive content, keys, file names or paths.
- The editor keeps a chosen backup file only in browser memory until it is imported or the dialog closes. Passphrases are neither stored nor logged.

## Test coverage

Automated (synthetic data): export, key export, check, confirmed import, wrong passphrase, missing key, duplicate, permission separation, origin check, reinstallation (repository deleted and recreated), dashboard overview. **Not** automated: operation in a real browser and a real Node-RED installation, and restoring onto a device (not implemented).

## Deleting backups

In the editor **Backups** tab, delete one or all local backups after confirmation. At least one backup per device is protected by default. To delete all, disable protection and type `DELETE ALL`. Local archives and keys are removed; exported files remain untouched.
