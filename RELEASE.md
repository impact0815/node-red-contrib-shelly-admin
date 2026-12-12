# 1.0.8 release guide — unpublished until the operator approves

Package: `@impact0815/node-red-contrib-shelly-admin`, version `1.0.8`.
For the operator's initial one-device acceptance test, follow the [English Security tab beginner guide](docs/SECURITY-TAB-BEGINNER-1.0.8.md) or [German guide](docs/SECURITY-TAB-BEGINNER-1.0.8.de.md) and preserve all safety gates below.
Repository: `impact0815/node-red-contrib-shelly-admin`.
Tag: `v1.0.8`; title: `v1.0.8 — Shelly device authentication and password rotation`.
The release adds local device authentication auditing/rotation, one-time HTTPS editor credentials, opt-in HTTP on isolated trusted networks, default-off automatic fallback and optional config password synchronization after complete success. MQTT credential administration is explicitly deferred to 1.0.9. This release leaves the 1.0.7 node IDs, flow APIs, credentials, categories and device metadata intact. Read the English/German notes under `docs/releases/` and security instructions under `docs/DEVICE-AUTH-1.0.8*.md`.

## Before pushing or publishing

The user reported that **Rotate all devices** worked in the field. That does **not** separately validate the newer one-time Security-editor credential path, the optional config-password-sync persistence, or all supported firmware/generations after a restart. Check all applicable Gen1–Gen4 firmware targets with a noncritical canary, HTTPS and explicitly allowed isolated-LAN HTTP, dry run first, post-write readback, restart retention, partial-failure/rollback procedure, and that no credential is leaked. Test the current exact build, not an earlier ZIP. Keep safe Node-RED and Shelly configuration backups. On anything unresolved, stop before the tag/release publication.

Verify that the repository checkout actually matches the supplied source ZIP: review the entire diff against `origin/main` (especially the existing `.github/workflows/publish.yml`), and do not overwrite unrelated recent upstream changes. No remote operations have been performed by preparing this bundle.

## 1 — Apply and validate the source in your local clone (PowerShell)

The **source** ZIP, `impact0815-node-red-contrib-shelly-admin-1.0.8.zip`, contains a `node-red-contrib-shelly-admin/` directory. Back up the local repo first, extract that directory, then copy its contents **over** your clone while preserving `.git/`, any personal or environment-specific files and untracked changes. Do not copy a `dist/` from an earlier build. Examine differences before staging.

```powershell
cd C:\Users\sas\OneDrive\Projects\Git\node-red-contrib-shelly-admin
git switch main
git fetch origin
git status --short
git diff --check
git diff --stat
# Only if your local tree is clean and you want the current origin baseline:
git pull --ff-only origin main
# Now overlay the extracted source files (including the .github folder), NOT .git.
# Review `git status --short` and `git diff` carefully.
node --version
npm --version
npm ci
npm run lint
npm test
npm run test:coverage
npm run release:build
npm publish --dry-run --access public --registry=https://registry.npmjs.org
```

Do not proceed if an incoming source file would undo newer remote commits, or if any tests fail. If using PowerShell, run the ZIP/tar checks and manifest verification with the cross-platform commands below (no `sha256sum` command required). CI independently tests Windows Node 22/24 and other platforms; tests performed in Linux do not substitute for native Windows CI.

## 2 — Verify all generated assets

`npm run release:build` clears/recreates `dist/`, runs lint, all tests, the exact npm-pack/source checks and ZIP distribution audit, then creates a fresh npm `.tgz`, complete source ZIP, release ZIP, 4 example JSON files, bilingual notes and SHA-256 manifest. It scans every example and verifies SHA-256 hashes in the distribution gate.

```powershell
node tools/zip-archive.js verify dist/impact0815-node-red-contrib-shelly-admin-1.0.8.zip dist/impact0815-node-red-contrib-shelly-admin-1.0.8-release.zip
node tools/release-audit.js --all
Get-Content dist/SHA256SUMS-1.0.8.txt | ForEach-Object {
  $parts = $_ -split '  ', 2
  $hash = (Get-FileHash (Join-Path dist $parts[1]) -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($hash -ne $parts[0]) { throw "Checksum mismatch: $($parts[1])" }
}
# Inspect the artifact inventory, including 10-* and 11-* examples:
Get-ChildItem dist | Select-Object Name,Length
```

Release assets (upload all **ten**):

1. `impact0815-node-red-contrib-shelly-admin-1.0.8.tgz` — installable npm pack
2. `impact0815-node-red-contrib-shelly-admin-1.0.8.zip` — source
3. `impact0815-node-red-contrib-shelly-admin-1.0.8-release.zip` — source and TGZ
4. `08-dashboard-safe-change-tls-1.0.8.json` — Dashboard
5. `09-category-management-1.0.8.json` — categories
6. `10-device-auth-audit-1.0.8.json` — authentication audit
7. `11-security-message-api-1.0.8.json` — dry-run message API
8. `RELEASE-NOTES-1.0.8.md` — English notes
9. `RELEASE-NOTES-1.0.8.de.md` — German notes
10. `SHA256SUMS-1.0.8.txt` — nine hashes

Ensure the npm archive itself has no embedded `dist/` or developer secrets. Do an isolated installation of the `.tgz` before publishing. The `dist/` directory is normally excluded from Git; upload the files manually to GitHub Releases.

## 3 — Commit and push only after approval and a green CI strategy

```powershell
git status --short
git diff --check
git add -A
git diff --cached --stat
git diff --cached --check
# Inspect staged diff and reject personal files, credentials and generated dist/.
git commit -m "release: prepare v1.0.8 device authentication"
git push origin main
```

Wait for GitHub Actions **CI** to pass, especially both Windows runners. Confirm this commit is on `main` and is the intended release source.

## 4 — Create the annotated tag and a *draft* GitHub Release

```powershell
git tag -a v1.0.8 -m "@impact0815/node-red-contrib-shelly-admin v1.0.8"
git push origin v1.0.8
```

At GitHub → repository → **Releases → Draft a new release**, select existing tag `v1.0.8`, title `v1.0.8 — Shelly device authentication and password rotation`, paste the contents of `docs/releases/RELEASE-NOTES-1.0.8.md`, and upload the ten files in `dist/`. **Save draft, do not publish yet**. Check notes, assets, tag and checksum file. Publishing the GitHub Release later automatically triggers `publish.yml` and thus a live npm publish; a draft does not.

## 5 — Configure npm Trusted Publisher (before publishing the GitHub Release)

Sign in to npmjs.com as the maintainer with rights to `@impact0815/node-red-contrib-shelly-admin`. Under the package settings, add/check a **GitHub Actions Trusted Publisher** with owner `impact0815`, repository `node-red-contrib-shelly-admin`, workflow filename **`publish.yml`** (filename only), and environment **`npm`** if the npm form asks for it. Ensure the GitHub environment `npm` exists and permits the release/tag workflow to run (including any required reviewers). The workflow requires `id-token: write`, Node 24, `npm ci`, source/package validations, dry-run, and `npm publish --access public --provenance`; it uses OIDC, not `NPM_TOKEN`. Do not add an npm token. Verify package ownership/2FA and the absence of an existing published `1.0.8` version.

In GitHub → Actions → **Prepare or publish npm package** (`publish.yml`), the manual **Run workflow** button has `publish=false` by default; that mode performs verification and dry-run only. It is optional as an additional trust-path smoke test. **Do not select `publish=true`** as well as publishing the Release: either can publish the same version and the second attempt will fail.

## 6 — Publish GitHub Release and allow GitHub Actions to publish npm

Only after CI, on-device acceptance and npm Trusted Publisher settings pass: open the draft Release and click **Publish release**. This triggers the `release: published` event and the `npm` job, which will independently run its release gates and then publish with provenance. Watch the workflow logs until it succeeds. Do not run `npm publish` locally, do not expose a long-lived npm token and do not run the workflow a second time with `publish=true`.

## 7 — Post-publication verification

```powershell
npm view @impact0815/node-red-contrib-shelly-admin@1.0.8 name version dist.tarball dist.integrity
npm view @impact0815/node-red-contrib-shelly-admin dist-tags --json
npm pack @impact0815/node-red-contrib-shelly-admin@1.0.8
# Then check GitHub Release assets, SHA256SUMS, and the npm provenance attestation.
```

Install the registry package in a disposable Node-RED instance, verify backward compatibility with a backed-up 1.0.7 flow/config, dry-run device audit and rotate, HTTPS/HTTP gate defaults, UI+message API, and credential persistence through restart. Keep a recovery plan: npm versions cannot be overwritten, so a future fix requires a new version; do not rely on replacing 1.0.8.
