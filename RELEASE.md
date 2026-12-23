# Release guide — 1.1.0

Package: `@impact0815/node-red-contrib-shelly-admin@1.1.0`, Git tag `v1.1.0`. Never overwrite an existing npm version or Git tag. Before copying a build into the repository, compare it with the current upstream state; keep `.git`, local configuration and unrelated commits.

## Versioning

- `package.json`, `package-lock.json`, release notes, example exports and the npm TGZ always carry the **planned release version** (for example `1.1.0`). No `-rc`, `-beta` or similar suffixes; the release gate rejects them.
- Test builds handed out before publication are identified only by the file name of the complete download ZIP: `impact0815-node-red-contrib-shelly-admin-<version>-<yyyymmdd>-<nn>.zip` (date of the build, running number per day). Create it with `npm run release:download` after `npm run release:build`; it is written to `downloads/` (git-ignored), not to `dist/`.

## Automated checks

```sh
npm ci
npm run check
npm run test:coverage
npm run release:build
npm run release:download   # optional: dated test-build download
```

`npm run release:build` runs lint, all tests, the release status gate (versions, documentation status wording, relative Markdown links, file names), the source/npm-pack/distribution secret and privacy audit, and creates 11 versioned files in `dist/`: installable `.tgz`, source `.zip`, complete release `.zip` with embedded `.tgz`, five example exports (`08`–`12`), English and German release notes and `SHA256SUMS-<version>.txt`. `dist/` and `downloads/` are not committed.

## Manual validation before publishing

1. Install the TGZ into a test Node-RED (Docker or local), **restart Node-RED**, confirm the version with `npm ls @impact0815/node-red-contrib-shelly-admin`.
2. Editor in English and German: MQTT Settings (trusted brokers, filters, read, prepare, disabled-write reasons), Maintenance → Security, configuration Security tab.
3. MQTT on one device per generation in use: read, prepare, write, separate broker-change and reboot confirmations, verification, broker connection, subscriptions.
4. Monitoring: periodic runs without `ERR_BUSY`, warnings kept across idle runs, effective interval.
5. Dashboard example 08 replaced via import → **Replace**: run labels translated.
6. Dashboard switching and password rotation unchanged.

See the [MQTT operator guide](docs/MQTT-1.1.0.md) and the [1.1.0 release notes](docs/releases/RELEASE-NOTES-1.1.0.md).

## Publish

1. Commit the source (without `dist/` and `downloads/`), push, wait for CI.
2. Create tag `v1.1.0` and a GitHub release; attach the files from `dist/` and verify them against `SHA256SUMS-1.1.0.txt`.
3. `npm publish` from the verified source (`prepublishOnly` runs `npm run check`).
4. Check the npm page and install the published version once in a clean environment.
