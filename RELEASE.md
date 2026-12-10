# Release 1.0.6 operations

This is the concrete GitHub and npm publication runbook for `@impact0815/node-red-contrib-shelly-admin` 1.0.6. Run it from a clean, reviewed checkout. Do not publish the Stromverbrauch flow or the separate light-control flow; neither belongs to this release.

## Release identity

- **Version:** `1.0.6` (targeted hotfix from published `1.0.5`)
- **Commit message:** `release: publish v1.0.6 HTTP client and Dashboard recovery hotfixes`
- **Annotated SemVer tag:** `v1.0.6`
- **Release title:** `v1.0.6 — Node.js 24 HTTP(S) and Dashboard recovery hotfixes`
- **GitHub repository topics:** `node-red`, `shelly`, `iot`, `home-automation`, `device-management`, `firmware`, `monitoring`, `tls`, `https`, `easy-rsa`, `flowfuse-dashboard`
- **npm dist-tag:** `latest`

## Release description

Use `docs/releases/RELEASE-NOTES-1.0.6.md` as the GitHub Release body. The short description is:

> Targeted hotfix based on published 1.0.5. It omits an undefined `checkServerIdentity` option under Node.js 24 while retaining TLS verification, reconciles stale Dashboard availability alerts only after a clean structurally complete monitor snapshot (including valid 0/0 poll work counters), and includes the npm Trusted Publishing/OIDC workflow.

## 1. Validate the working tree

```bash
set -euo pipefail
cd "$HOME/src/node-red-contrib-shelly-admin"
test "$(node -p "require('./package.json').version")" = "1.0.6"
npm ci
npm run lint
npm test
npm run test:coverage
npm pack --dry-run
git diff --check
git status --short
```

Review the Dashboard flow, documentation and package inventory. Confirm that no power-consumption or light-control flow was added.

## 2. Build and verify assets

```bash
set -euo pipefail
npm run release:build
cd dist
sha256sum -c SHA256SUMS-1.0.6.txt
cd ..
node tools/zip-archive.js verify \
  dist/impact0815-node-red-contrib-shelly-admin-1.0.6.zip \
  dist/impact0815-node-red-contrib-shelly-admin-1.0.6-release.zip
cd dist
tar -tzf impact0815-node-red-contrib-shelly-admin-1.0.6.tgz >/dev/null
python3 -m json.tool 08-dashboard-safe-change-tls-1.0.6.json >/dev/null
```

Expected GitHub Release assets:

1. `impact0815-node-red-contrib-shelly-admin-1.0.6.tgz` — installable npm package
2. `impact0815-node-red-contrib-shelly-admin-1.0.6.zip` — complete source snapshot
3. `impact0815-node-red-contrib-shelly-admin-1.0.6-release.zip` — source plus packaged TGZ
4. `08-dashboard-safe-change-tls-1.0.6.json` — directly importable Dashboard flow
5. `RELEASE-NOTES-1.0.6.md` — English release notes
6. `RELEASE-NOTES-1.0.6.de.md` — German release notes
7. `SHA256SUMS-1.0.6.txt` — SHA-256 checksums for assets 1–6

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
git commit -m "release: publish v1.0.6 HTTP client and Dashboard recovery hotfixes"
git push origin main
git tag -a v1.0.6 -m "@impact0815/node-red-contrib-shelly-admin 1.0.6"
git push origin v1.0.6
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
gh release create v1.0.6 \
  dist/impact0815-node-red-contrib-shelly-admin-1.0.6.tgz \
  dist/impact0815-node-red-contrib-shelly-admin-1.0.6.zip \
  dist/impact0815-node-red-contrib-shelly-admin-1.0.6-release.zip \
  dist/08-dashboard-safe-change-tls-1.0.6.json \
  dist/RELEASE-NOTES-1.0.6.md \
  dist/RELEASE-NOTES-1.0.6.de.md \
  dist/SHA256SUMS-1.0.6.txt \
  --repo impact0815/node-red-contrib-shelly-admin \
  --title "v1.0.6 — Node.js 24 HTTP(S) and Dashboard recovery hotfixes" \
  --notes-file docs/releases/RELEASE-NOTES-1.0.6.md \
  --verify-tag
```

Check the rendered notes, all seven assets and the tag/commit relationship before npm publication.

## 7. Publish to npm

Preferred: publish from the supplied GitHub Actions workflow with npm trusted publishing/OIDC and provenance after CI is green.

Deliberate local fallback:

```bash
set -euo pipefail
npm whoami
npm view @impact0815/node-red-contrib-shelly-admin versions --json
npm publish dist/impact0815-node-red-contrib-shelly-admin-1.0.6.tgz \
  --access public --tag latest --provenance=false
```

Use `--provenance=false` only for a deliberate local emergency fallback; the normal release path is the configured GitHub Actions Trusted Publisher with OIDC and provenance. No long-lived `NPM_TOKEN` is required by the workflow.

## 8. Verify the published release

```bash
set -euo pipefail
npm view @impact0815/node-red-contrib-shelly-admin@1.0.6 \
  name version dist-tags.latest dist.integrity dist.tarball
TMP="$(mktemp -d)"
cd "$TMP"
npm pack @impact0815/node-red-contrib-shelly-admin@1.0.6
npm install --ignore-scripts ./impact0815-node-red-contrib-shelly-admin-1.0.6.tgz
node -e "const p=require('./node_modules/@impact0815/node-red-contrib-shelly-admin/package.json'); if(p.version!=='1.0.6') process.exit(1); console.log(p.name,p.version)"
gh release view v1.0.6 --repo impact0815/node-red-contrib-shelly-admin
```

Install in a disposable Node-RED instance, import the 1.0.6 Dashboard flow, run read-only discovery/monitor/TLS checks, and verify authenticated Gen1/Gen2+ reads plus both HTTPS and HTTP link decisions. No real fleet write is required for publication verification.

## 9. User upgrade information

Tell users to:

1. back up Node-RED and export the imported Dashboard;
2. install 1.0.6 and restart Node-RED;
3. retain the existing config node and credentials;
4. replace the already imported Dashboard with `08-dashboard-safe-change-tls-1.0.6.json`;
5. run read-only scan, monitor and TLS checks;
6. verify one Gen1 and one Gen2+ read, then one verified-HTTPS and one HTTP-fallback link; and
7. keep the rollback backup until checks pass.

See `docs/UPGRADING.md` and `docs/UPGRADING.de.md`.
