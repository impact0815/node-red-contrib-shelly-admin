# Release-Anleitung — 1.1.0

Paket: `@impact0815/node-red-contrib-shelly-admin@1.1.0`, Git-Tag `v1.1.0`. Eine bestehende npm-Version oder ein bestehender Git-Tag wird nie überschrieben. Vor dem Übernehmen eines Builds ins Repository mit dem aktuellen Upstream-Stand vergleichen; `.git`, lokale Konfiguration und fremde Commits erhalten.

## Versionierung

- `package.json`, `package-lock.json`, Release Notes, Beispiel-Exporte und das npm-TGZ tragen immer die **geplante Releaseversion** (z. B. `1.1.0`). Keine Zusätze wie `-rc` oder `-beta`; das Release-Gate lehnt sie ab.
- Testbuilds vor der Veröffentlichung werden ausschließlich über den Dateinamen des vollständigen Download-ZIPs gekennzeichnet: `impact0815-node-red-contrib-shelly-admin-<Version>-<jjjjmmtt>-<nn>.zip` (Builddatum, laufende Nummer pro Tag). Erzeugen mit `npm run release:download` nach `npm run release:build`; die Datei landet in `downloads/` (von Git ignoriert), nicht in `dist/`.

## Automatische Prüfungen

```sh
npm ci
npm run check
npm run test:coverage
npm run release:build
npm run release:download   # optional: datierter Testbuild-Download
```

`npm run release:build` führt Lint, alle Tests, das Release-Status-Gate (Versionen, Statusformulierungen der Dokumentation, relative Markdown-Links, Dateinamen) sowie die Secret- und Datenschutzprüfung von Quellen, npm-Paket und Archiven aus und erzeugt 11 versionierte Dateien in `dist/`: installierbares `.tgz`, Quell-`.zip`, vollständiges Release-`.zip` mit eingebettetem `.tgz`, fünf Beispiel-Exporte (`08`–`12`), englische und deutsche Release Notes sowie `SHA256SUMS-<Version>.txt`. `dist/` und `downloads/` werden nicht eingecheckt.

## Manuelle Prüfung vor der Veröffentlichung

1. TGZ in ein Test-Node-RED (Docker oder lokal) installieren, **Node-RED neu starten**, Version mit `npm ls @impact0815/node-red-contrib-shelly-admin` prüfen.
2. Editor auf Deutsch und Englisch: MQTT-Einstellungen (freigegebene Broker, Filter, Lesen, Vorbereiten, Gründe für deaktiviertes Schreiben), Wartung → Sicherheit, Sicherheits-Tab der Konfiguration.
3. MQTT mit je einem Gerät pro genutzter Generation: Lesen, Vorbereiten, Schreiben, gesonderte Bestätigung von Brokerwechsel und Neustart, Verifikation, Brokerverbindung, Abonnements.
4. Monitoring: periodische Läufe ohne `ERR_BUSY`, Warnungen bleiben über Leerläufe erhalten, wirksames Intervall.
5. Dashboard-Beispiel 08 per Import → **Ersetzen** aktualisiert: Laufanzeigen übersetzt.
6. Dashboard-Schalten und Passwortrotation unverändert.

Siehe [MQTT-Anleitung](docs/MQTT-1.1.0.de.md) und [Release Notes 1.1.0](docs/releases/RELEASE-NOTES-1.1.0.de.md).

## Veröffentlichen

1. Quellen committen (ohne `dist/` und `downloads/`), pushen, CI abwarten.
2. Tag `v1.1.0` und GitHub-Release anlegen; Dateien aus `dist/` anhängen und gegen `SHA256SUMS-1.1.0.txt` prüfen.
3. `npm publish` aus den geprüften Quellen (`prepublishOnly` führt `npm run check` aus).
4. npm-Seite prüfen und die veröffentlichte Version einmal in einer sauberen Umgebung installieren.
