# Release 1.0.7 operations

This is the concrete GitHub and npm publication runbook for `@impact0815/node-red-contrib-shelly-admin` 1.0.7. Run it from a clean, reviewed checkout. Do not publish unrelated private flows or local configuration exports.

## Release identity

- **Version:** `1.0.7` (category-management feature release based on published `1.0.6`)
- **Commit message:** `release: publish v1.0.7 category management`
- **Annotated SemVer tag:** `v1.0.7`
- **Release title:** `v1.0.7 — Central category management`
- **GitHub repository topics:** `node-red`, `shelly`, `iot`, `home-automation`, `device-management`, `firmware`, `monitoring`, `tls`, `https`, `easy-rsa`, `flowfuse-dashboard`
- **npm dist-tag:** `latest`

## Release description

Use `docs/releases/RELEASE-NOTES-1.0.7.md` as the GitHub Release body. The short description is:

> Feature release based on published 1.0.6. It retains four stable category IDs, adds central rename/create/order/delete management for up to ten categories, copies settings only, requires reassignment before deleting an occupied category, and preserves existing config-node IDs, device assignments, history, and runtime state through automatic migration.

## 1. Validate the working tree

```bash
set -euo pipefail
cd "$HOME/src/node-red-contrib-shelly-admin"
test "$(node -p "require('./package.json').version")" = "1.0.7"
npm ci
npm run lint
npm test
npm run test:coverage
npm pack --dry-run
git diff --check
git status --short
```

Review category migration, the commented example, bilingual documentation, Dashboard flow, and package inventory. Confirm that no local/private flow export or credential data was added.

## 2. Build and verify assets

```bash
set -euo pipefail
npm run release:build
cd dist
sha256sum -c SHA256SUMS-1.0.7.txt
cd ..
node tools/zip-archive.js verify \
  dist/impact0815-node-red-contrib-shelly-admin-1.0.7.zip \
  dist/impact0815-node-red-contrib-shelly-admin-1.0.7-release.zip
cd dist
tar -tzf impact0815-node-red-contrib-shelly-admin-1.0.7.tgz >/dev/null
python3 -m json.tool 08-dashboard-safe-change-tls-1.0.7.json >/dev/null
python3 -m json.tool 09-category-management-1.0.7.json >/dev/null
```

Expected GitHub Release assets:

1. `impact0815-node-red-contrib-shelly-admin-1.0.7.tgz` — installable npm package
2. `impact0815-node-red-contrib-shelly-admin-1.0.7.zip` — complete source snapshot
3. `impact0815-node-red-contrib-shelly-admin-1.0.7-release.zip` — source plus packaged TGZ
4. `08-dashboard-safe-change-tls-1.0.7.json` — directly importable Dashboard flow
5. `09-category-management-1.0.7.json` — commented read-only category example
6. `RELEASE-NOTES-1.0.7.md` — English release notes
7. `RELEASE-NOTES-1.0.7.de.md` — German release notes
8. `SHA256SUMS-1.0.7.txt` — SHA-256 checksums for assets 1–7

## 3. Final secret/privacy audit

Run the included tests and inspect all built artifacts, not just source. At minimum reject:

- private keys, bearer tokens, API keys, Authorization values or non-placeholder passwords;
- production hostnames, personal names, email addresses, device IDs/MACs and private-network addresses that are not explicit examples/test fixtures;
- Node-RED credential exports or backup material;
- unapproved Stromverbrauch or light-control flow files.

The release may contain clearly synthetic IDs, RFC 5737 documentation addresses, test credentials such as `secret`, and code that implements credential handling. These are not production secrets, but each match must be reviewed.

## 4. Commit and annotated tag

```bash
set -euo pipefail
git switch main
git pull --ff-only origin main
npm ci && npm run check && npm run test:coverage
git diff --check
git add --all
git commit -m "release: publish v1.0.7 category management"
git push origin main
git tag -a v1.0.7 -m "@impact0815/node-red-contrib-shelly-admin 1.0.7"
git push origin v1.0.7
```

If signed tags are required and a signing key is configured, use `git tag -s` instead of `git tag -a`.

## 5. Set GitHub topics

```bash
gh repo edit impact0815/node-red-contrib-shelly-admin \
  --add-topic node-red,shelly,iot,home-automation,device-management,firmware,monitoring,tls,https,easy-rsa,flowfuse-dashboard
```

## 6. Create the GitHub Release

```bash
set -euo pipefail
cd "$HOME/src/node-red-contrib-shelly-admin"
gh release create v1.0.7 \
  dist/impact0815-node-red-contrib-shelly-admin-1.0.7.tgz \
  dist/impact0815-node-red-contrib-shelly-admin-1.0.7.zip \
  dist/impact0815-node-red-contrib-shelly-admin-1.0.7-release.zip \
  dist/08-dashboard-safe-change-tls-1.0.7.json \
  dist/09-category-management-1.0.7.json \
  dist/RELEASE-NOTES-1.0.7.md \
  dist/RELEASE-NOTES-1.0.7.de.md \
  dist/SHA256SUMS-1.0.7.txt \
  --repo impact0815/node-red-contrib-shelly-admin \
  --title "v1.0.7 — Categories, local display names and rooms" \
  --notes-file docs/releases/RELEASE-NOTES-1.0.7.md \
  --verify-tag
```

Check the rendered notes, all eight assets and the tag/commit relationship before npm publication.

## 7. Publish to npm

Preferred: publish from the supplied GitHub Actions workflow with npm trusted publishing/OIDC and provenance after CI is green.

Deliberate local fallback:

```bash
set -euo pipefail
npm whoami
npm view @impact0815/node-red-contrib-shelly-admin versions --json
npm publish dist/impact0815-node-red-contrib-shelly-admin-1.0.7.tgz \
  --access public --tag latest --provenance=false
```

Use `--provenance=false` only for a deliberate local emergency fallback; the normal release path is the configured GitHub Actions Trusted Publisher with OIDC and provenance. No long-lived `NPM_TOKEN` is required by the workflow.

## 8. Verify the published release

```bash
set -euo pipefail
npm view @impact0815/node-red-contrib-shelly-admin@1.0.7 \
  name version dist-tags.latest dist.integrity dist.tarball
TMP="$(mktemp -d)"
cd "$TMP"
npm pack @impact0815/node-red-contrib-shelly-admin@1.0.7
npm install --ignore-scripts ./impact0815-node-red-contrib-shelly-admin-1.0.7.tgz
node -e "const p=require('./node_modules/@impact0815/node-red-contrib-shelly-admin/package.json'); if(p.version!=='1.0.7') process.exit(1); console.log(p.name,p.version)"
gh release view v1.0.7 --repo impact0815/node-red-contrib-shelly-admin
```

Install in a disposable Node-RED instance, open the category editor, verify the automatic four-category migration, create/copy/reorder/delete a synthetic category, and confirm occupied-category reassignment. Then run read-only discovery/monitor/TLS checks. No real fleet write is required for publication verification.

## 9. User upgrade information

Tell users to:

1. back up Node-RED and export the imported Dashboard;
2. install 1.0.7 and restart Node-RED;
3. retain the existing config node and credentials;
4. verify the four migrated category IDs and existing device assignments before changing names/order;
5. replace an older imported Dashboard with `08-dashboard-safe-change-tls-1.0.7.json` only when needed;
6. run read-only scan, monitor and TLS checks;
7. verify one Gen1 and one Gen2+ read, then one verified-HTTPS and one HTTP-fallback link; and
8. keep the rollback backup until checks pass.

See `docs/UPGRADING.md` and `docs/UPGRADING.de.md`.

### Unpublished 1.0.7 floor metadata and Dashboard update
Local optional floor is stored alongside existing display name and room under the stable ID, without changing Shelly names or categories. The full FlowFuse example gains floor/room/category/status filters, sorting and grouping while retaining TLS, backups, maintenance, power and Findings. Verify regression tests, install from TGZ and run the mandatory release privacy audit before any publication. No publication has been performed.
