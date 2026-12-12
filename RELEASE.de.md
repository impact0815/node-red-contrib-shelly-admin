# Veröffentlichungsanleitung für 1.0.8 — derzeit UNVERÖFFENTLICHT

**Repository:** `impact0815/node-red-contrib-shelly-admin` · **npm:** `@impact0815/node-red-contrib-shelly-admin` · **Tag:** `v1.0.8`

## Voraussetzung

Du hast die Rotation aller Geräte praktisch erfolgreich durchgeführt. Das bestätigt den damals getesteten Ablauf, aber noch **nicht** alle späteren Korrekturen der einmaligen Passwortübermittlung im Security-Tab, die optionale Übernahme in die Config oder die Persistenz nach einem Node-RED-Neustart. Vor dem endgültigen Release noch mit dem exakten Paket die betroffenen Gen1–Gen4-/Firmwarevarianten und HTTPS bzw. den explizit freigeschalteten HTTP-Fallback (nur im isolierten vertrauenswürdigen LAN) prüfen. Ein Testgerät und Rückfallplan sind Pflicht. MQTT-Verwaltung ist 1.0.9 vorbehalten.

## Schritt 1 — Quellen lokal übernehmen

Lade die **Source-ZIP** aus diesem Bundle herunter und entpacke sie. Übernimm deren `node-red-contrib-shelly-admin/`-Inhalt in deinen lokalen Git-Klon, **niemals** die `.git`-Historie ersetzen. Vorher den Klon sichern; `git status`, `git diff` und Konflikte mit `origin/main` kontrollieren. Keine privaten Node-RED-Flows, Zugangsdaten, Backups, Netzwerkadressen oder `dist/` einchecken.

```powershell
cd C:\Users\sas\OneDrive\Projects\Git\node-red-contrib-shelly-admin
git switch main
git fetch origin
git status --short
git pull --ff-only origin main
# Jetzt die entpackten 1.0.8-Quell-Dateien übernehmen und Änderungen prüfen.
git diff --check
git status --short
npm ci
npm run lint
npm test
npm run test:coverage
npm run release:build
npm publish --dry-run --access public --registry=https://registry.npmjs.org
```

Alle Befehle müssen erfolgreich sein. `npm publish --dry-run` veröffentlicht **nichts**; die Anmeldung/OIDC ist damit noch nicht bestätigt. `dist/` wird bei `release:build` neu erzeugt. Die Quelle enthält die bewährte `.github/workflows/publish.yml` und deren Tests.

## Schritt 2 — Release-Artefakte prüfen

Im Ordner `dist/` müssen **zehn** Dateien vorliegen: TGZ, Quell-ZIP, Release-ZIP mit TGZ, `08-dashboard-safe-change-tls-1.0.8.json`, `09-category-management-1.0.8.json`, `10-device-auth-audit-1.0.8.json`, `11-security-message-api-1.0.8.json`, englische und deutsche Release Notes sowie `SHA256SUMS-1.0.8.txt`.

```powershell
node tools/zip-archive.js verify dist/impact0815-node-red-contrib-shelly-admin-1.0.8.zip dist/impact0815-node-red-contrib-shelly-admin-1.0.8-release.zip
node tools/release-audit.js --all
Get-Content dist/SHA256SUMS-1.0.8.txt | ForEach-Object {
  $parts = $_ -split '  ', 2
  $hash = (Get-FileHash (Join-Path dist $parts[1]) -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($hash -ne $parts[0]) { throw "SHA256 stimmt nicht: $($parts[1])" }
}
```

## Schritt 3 — Commit und GitHub CI

Erst wenn die letzte Version lokal und an Testgeräten akzeptiert ist, mit `git diff --cached` die tatsächlich einzureichenden Dateien prüfen.

```powershell
git add -A
git diff --cached --check
git diff --cached --stat
git commit -m "release: prepare v1.0.8 device authentication"
git push origin main
```

Auf GitHub unter **Actions → CI** die gesamte Matrix abwarten, besonders Windows Node 22/24. Bei Fehler **nicht** taggen.

## Schritt 4 — Tag und GitHub Release als Entwurf

```powershell
git tag -a v1.0.8 -m "@impact0815/node-red-contrib-shelly-admin v1.0.8"
git push origin v1.0.8
```

Auf GitHub → **Releases → Draft a new release** den vorhandenen Tag `v1.0.8` auswählen, als Titel `v1.0.8 — Shelly device authentication and password rotation` setzen. Inhalt von `docs/releases/RELEASE-NOTES-1.0.8.md` als Beschreibung einfügen. **Alle zehn Dateien** aus `dist/` hinzufügen. Release **nur als Draft speichern**. Die Veröffentlichung des Releases löst später automatisch die npm-Publikation aus.

## Schritt 5 — npm Trusted Publishing einrichten

Bei npmjs.com in den Paket-Einstellungen einen **GitHub Actions Trusted Publisher** anlegen oder prüfen: GitHub-Besitzer `impact0815`, Repo `node-red-contrib-shelly-admin`, Workflowdatei `publish.yml`, GitHub Environment `npm` (genau wie im Workflow). In den GitHub Repository Settings → Environments das Environment `npm` prüfen; eventuelle erforderliche Reviewer und Deployment-Regeln müssen die Freigabe zulassen. GitHub Actions benötigt `id-token: write` und das Paket muss dem npm-Konto gehören. Keine npm-Tokens erzeugen/hinterlegen. Prüfen, ob Version `1.0.8` noch frei ist.

Optional unter **Actions → Prepare or publish npm package → Run workflow** mit `publish=false` ein reines Prüf- und Dry-Run-Job starten. **Nicht** `publish=true` wählen, wenn das GitHub Release gleich veröffentlicht wird.

## Schritt 6 — Veröffentlichen

Erst nach grüner CI, erfolgreicher Hardwarefreigabe und geprüfter Trusted-Publisher-Konfiguration den GitHub-Release-Entwurf **Publish release**. Dies startet automatisch `publish.yml` (Event `release: published`), führt Checks und `npm publish --access public --provenance` aus. Job abwarten; bei Fehlern Logs ansehen und **nicht** parallel lokal `npm publish` ausführen.

## Schritt 7 — Nachkontrolle

```powershell
npm view @impact0815/node-red-contrib-shelly-admin@1.0.8 name version dist.tarball dist.integrity
npm view @impact0815/node-red-contrib-shelly-admin dist-tags --json
npm pack @impact0815/node-red-contrib-shelly-admin@1.0.8
```

GitHub Release, alle Anhänge, SHA256SUMS, npm-Version und Provenance kontrollieren. Installation in einer separaten Node-RED-Umgebung sowie Upgrade von 1.0.7 mit erhaltenen Nodes/IDs, Kategorien und Credentials testen. **Nicht** nachträglich dieselbe npm-Version überschreiben; ein Fehler erfordert eine neue Versionsnummer. Ausführlichere technische Schritte stehen in `RELEASE.md`.
