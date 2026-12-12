# Veröffentlichungsanleitung 1.0.9 — Dokumentations-/Release-Gate-Patch

**Paket:** `@impact0815/node-red-contrib-shelly-admin@1.0.9` · **Repository:** `impact0815/node-red-contrib-shelly-admin` · **NEUER Tag:** `v1.0.9`. Version 1.0.8 ist laut Betreiber bereits auf npm veröffentlicht; npm 1.0.8 und Tag `v1.0.8` **niemals überschreiben**. In 1.0.9 werden ausschließlich Dokumentation und automatisierte Release-Konsistenzprüfung korrigiert. MQTT-Funktionen bleiben ausständig und müssen für ein späteres Feature-Release eingeplant werden.

## Schritt 1 — Quellen sicher übernehmen

Lokalen Git-Klon sichern, `git switch main`, `git fetch origin`, `git status --short`, dann `git pull --ff-only origin main`. **Nur** nach sorgfältigem Vergleich den Inhalt der entpackten 1.0.9-Quell-ZIP über die passenden Dateien kopieren. `.git/`, private Daten, neue Remote-Änderungen und alte `dist/`-Artefakte dürfen nicht überschrieben werden. Mit `git diff --stat`, `git diff --check` und `node -p "require('./package.json').version"` prüfen (erwartet: `1.0.9`). Bestehenden Trusted-Publishing-Workflow und andere Upstream-Änderungen erhalten.

## Schritt 2 — Verbindliche Prüfungen (PowerShell 7)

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
  if ((Get-FileHash (Join-Path dist $parts[1]) -Algorithm SHA256).Hash.ToLowerInvariant() -ne $parts[0]) { throw "SHA256-Abweichung: $($parts[1])" }
}
```

Der neue Statuscheck kontrolliert Paket-/Lockfileversion, Dokumentation, npm-Paket, ZIPs und Manifest; das bestehende Secret-/Privacy-Gate bleibt Pflicht. Nach dem Push die vollständige GitHub-CI-Matrix einschließlich Windows abwarten. Ein realer Praxistest bestätigte Flottenrotation und Persistenz nach Node-RED-Neustarts. Das ist **keine** Freigabe aller Gen1–Gen4-Firmwarestände oder optionaler neuer Wege; für weitere Geräte ein unkritisches Testgerät, Dry Run, Backup und Wiederherstellungsplan verwenden. `npm publish --dry-run` veröffentlicht nichts.

## Schritt 3 — Zehn Artefakte überprüfen

In `dist/`: `impact0815-node-red-contrib-shelly-admin-1.0.9.tgz` (installierbar), `impact0815-node-red-contrib-shelly-admin-1.0.9.zip` (Quellen), `impact0815-node-red-contrib-shelly-admin-1.0.9-release.zip` (Quellen inkl. TGZ), vier 1.0.9-Beispiele (`08-`, `09-`, `10-`, `11-`), die beiden `RELEASE-NOTES-1.0.9*.md` und `SHA256SUMS-1.0.9.txt`. `dist/` nicht einchecken; die Dateien separat an den GitHub-Release-Entwurf anhängen.

## Schritt 4 — Commit, Tag und GitHub-Release-Entwurf

```powershell
git status --short
git add -A
git diff --cached --check
git diff --cached --stat
git diff --cached --name-only | Select-String '^dist/'  # keine Treffer
git commit -m "release: v1.0.9 docs and release consistency gate"
git push origin main
# Auf GitHub grünes CI-Ergebnis abwarten.
git ls-remote origin "refs/tags/v1.0.9" # muss leer sein
git tag -a v1.0.9 -m "Release v1.0.9"
git push origin v1.0.9
```

**Vorher** im echten npm-Registry prüfen, ob 1.0.9 noch frei ist (`npm view @impact0815/node-red-contrib-shelly-admin@1.0.9 version --registry=https://registry.npmjs.org`). Existiert ein Tag oder die Version schon, keine erzwungene Aktualisierung; stattdessen neue Version vorbereiten. Auf GitHub → Releases → **Draft a new release**, Tag `v1.0.9` auswählen, Titel `v1.0.9 — Documentation and release consistency gate`, Text aus `docs/releases/RELEASE-NOTES-1.0.9.md` und alle zehn `dist/`-Assets hochladen; als **Latest**, als stabile Veröffentlichung markieren. Zunächst nur **Save draft**.

## Schritt 5 — npm Trusted Publishing und kontrollierte Freigabe

Auf npmjs.com Trusted Publisher für `@impact0815/node-red-contrib-shelly-admin` kontrollieren: Owner `impact0815`, Repository `node-red-contrib-shelly-admin`, Workflowdatei `publish.yml`, GitHub-Environment `npm`. Bestehendes `.github/workflows/publish.yml` nutzt Node 24, `id-token: write`, `npm ci`, Pflichtprüfungen, npm-Dry-Run und `npm publish --access public --provenance` ohne langlebiges `NPM_TOKEN`. GitHub Environment/Reviewer prüfen. Ein optionaler Actions-Test mit `workflow_dispatch` und `publish=false` veröffentlicht nichts. `publish=true` nicht parallel zu einem Release verwenden.

Nach grüner CI und Prüfung des Entwurfs genau einmal **Publish release** klicken. Dadurch wird npm 1.0.9 über OIDC automatisch veröffentlicht; **kein** zusätzliches lokales `npm publish`. Workflow-Log und Provenance prüfen. Abschließend:

```powershell
npm view @impact0815/node-red-contrib-shelly-admin@1.0.9 name version dist.tarball dist.integrity
npm view @impact0815/node-red-contrib-shelly-admin dist-tags --json
```

Release-Assets gegen `SHA256SUMS` vergleichen, Testinstallation durchführen und alte Nodes/IDs, Flows, Gerätekonfigurationen und verschlüsselte Credentials auf Kompatibilität prüfen. Bei Veröffentlichungskonflikten niemals eine vorhandene npm-Version überschreiben. Die ausführliche englische Anleitung steht in `RELEASE.md`.
