# Release guide — 1.0.9 documentation/release-gate patch

Package: `@impact0815/node-red-contrib-shelly-admin@1.0.9` · repository: `impact0815/node-red-contrib-shelly-admin` · **new tag:** `v1.0.9`. The operator confirmed 1.0.8 has already been published to npm; **never reuse, delete, retarget or overwrite `v1.0.8` or npm 1.0.8.** The new patch contains documentation and mandatory release-consistency gate changes only; the existing runtime and MQTT scope are unchanged. MQTT features originally planned for 1.0.9 have NOT been implemented and must be rescheduled.

## 1 — Safely merge the supplied source into an up-to-date local clone

Back up and inspect your existing clone before applying the source ZIP. The ZIP is a patch preparation snapshot, not a Git branch; never overwrite `.git` or unrelated upstream changes. In PowerShell 7:

```powershell
cd C:\Users\sas\OneDrive\Projects\Git\node-red-contrib-shelly-admin
git switch main
git fetch origin
git status --short
git pull --ff-only origin main
# After inspecting differences, overlay only intended 1.0.9 source files from the extracted ZIP.
# Do not import an old dist/ or replace .git, private data, or newer remote changes.
git diff --check
git diff --stat
node -p "require('./package.json').version"  # must be 1.0.9
```

Do not stage or commit until you have inspected the complete diff, especially `.github/workflows/publish.yml`, any newer upstream files and custom environment configuration. The 1.0.8 source package is the initial input for this patch; it is **not** proof that the remote branch has not advanced.

## 2 — Mandatory release validation

```powershell
npm ci
npm run check
npm run test:coverage
npm run release:build
npm publish --dry-run --access public --registry=https://registry.npmjs.org
node tools/zip-archive.js verify dist/impact0815-node-red-contrib-shelly-admin-1.0.9.zip dist/impact0815-node-red-contrib-shelly-admin-1.0.9-release.zip
node tools/release-status-gate.js --all
node tools/release-audit.js --all
Get-Content dist/SHA256SUMS-1.0.9.txt | ForEach-Object {
  $parts = $_ -split '  ', 2
  if ((Get-FileHash (Join-Path dist $parts[1]) -Algorithm SHA256).Hash.ToLowerInvariant() -ne $parts[0]) { throw "Checksum mismatch: $($parts[1])" }
}
```

These gates check docs, versions, npm pack and distributed artifacts, as well as existing secret/privacy rules and JSON safety. Run the complete GitHub CI matrix after push, particularly native Windows Node 22/24. No broad hardware acceptance is asserted; the operator confirmed prior fleet rotation and restart persistence. Follow [device-auth safety documentation](docs/DEVICE-AUTH-1.0.8.md) for new firmware, one-device dry runs, credential backup and recovery. **Dry run is not a publication.**

## 3 — Validate the ten assets

`dist/` contains: `impact0815-node-red-contrib-shelly-admin-1.0.9.tgz` (installable npm artifact), `impact0815-node-red-contrib-shelly-admin-1.0.9.zip` (source), `impact0815-node-red-contrib-shelly-admin-1.0.9-release.zip` (source with embedded installable TGZ), four `08-`/`09-`/`10-`/`11-` example JSONs labeled 1.0.9, bilingual `RELEASE-NOTES-1.0.9*.md`, and `SHA256SUMS-1.0.9.txt`. Never commit `dist/`; it is ignored. Check installed package metadata with `npm install --prefix <temporary-directory> ./dist/impact0815-node-red-contrib-shelly-admin-1.0.9.tgz --ignore-scripts --no-audit --no-fund` in a disposable directory.

## 4 — Commit, CI and NEW tag

```powershell
git status --short
git add -A
git diff --cached --check
git diff --cached --stat
git diff --cached --name-only | Select-String '^dist/' # must be empty
git commit -m "release: v1.0.9 docs and release consistency gate"
git push origin main
# Wait until GitHub Actions CI is green.
git ls-remote origin "refs/tags/v1.0.9" # must be empty; never force an existing tag
git tag -a v1.0.9 -m "Release v1.0.9"
git push origin v1.0.9
```

Stop if `v1.0.9` already exists or the registry contains 1.0.9. If an upstream tag is occupied, prepare a new version and rebuild everything, do not force-push. Check `npm view @impact0815/node-red-contrib-shelly-admin@1.0.9 version --registry=https://registry.npmjs.org` and confirm it reports missing before release.

## 5 — GitHub Release, Trusted Publishing and npm

In GitHub → **Releases → Draft a new release**, select **existing** `v1.0.9`, title `v1.0.9 — Documentation and release consistency gate`, paste `docs/releases/RELEASE-NOTES-1.0.9.md`, attach all ten dist assets, mark **latest** and **as a stable release**, and save as draft to review. Do not edit the 1.0.8 release/tag.

Confirm the npm package `@impact0815/node-red-contrib-shelly-admin` has Trusted Publisher configured for GitHub owner `impact0815`, repo `node-red-contrib-shelly-admin`, workflow filename `publish.yml`, GitHub Environment `npm`. The existing `.github/workflows/publish.yml` uses Node 24, `id-token: write`, no `NPM_TOKEN`, `npm ci`, mandatory `npm run check`, `npm publish --dry-run` and then `npm publish --access public --provenance` on the GitHub `release: published` event. Confirm workflow/environment approvals. Manual `workflow_dispatch` with `publish=false` is a dry-run check; do not use `publish=true` if you intend to publish the GitHub Release.

When reviewed and CI is green, **Publish release** exactly once. Watch the `Prepare or publish npm package` action: it should publish npm 1.0.9 via OIDC. Do not also run local `npm publish` or a second publish workflow. Verify `npm view @impact0815/node-red-contrib-shelly-admin@1.0.9 name version dist.tarball dist.integrity`, `npm view @impact0815/node-red-contrib-shelly-admin dist-tags --json`, GitHub asset checksums and npm provenance. Upgrade a backed-up test Node-RED instance and verify existing nodes/flows/credentials. If a publication fails, do not overwrite any already-published npm version.
