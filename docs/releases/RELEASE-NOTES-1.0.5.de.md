# @impact0815/node-red-contrib-shelly-admin 1.0.5

## Windows-Kompatibilität des Lint-Gates

- Erstellung und Prüfung der Release-ZIPs erfolgen jetzt vollständig in Node.js. Native Builds unter Windows, Linux und macOS benötigen weder `zip`/`unzip` noch WSL, Git Bash, 7-Zip oder einen anderen ZIP-Archiver. Sortierte UTF-8-Pfade mit `/`, feste Zeitstempel und Traversal-Prüfungen erzeugen deterministische, sichere Archive.
- Derselbe ZIP-Reader prüft jedes erzeugte Archiv und übernimmt das abschließende Distributions-Audit. Regressionstests bauen Source- und Release-ZIPs über Projekt-/Ausgabe-/Dist-Pfade mit Leerzeichen, prüfen erwartete Einträge und Bytes einschließlich des installierbaren TGZ, extrahieren sicher, vergleichen deterministische Hashes und blockieren unsichere Root-Pfade.
- `npm run release:build` verwendet für sein echtes `npm pack --pack-destination` jetzt denselben gemeinsamen plattformübergreifenden npm-Resolver wie das Release-Audit. Windows-npm-Skripte nutzen `npm_execpath` über den aktuellen Node-Prozess, direkte Windows-Builds unterstützen `npm.cmd`, Pfade mit Leerzeichen bleiben exakt und Linux/macOS verhalten sich unverändert.
- Build-spezifische Regressionstests prüfen Windows-npm-CLI und `npm.cmd`, exakte Pack-Argumente, vererbte Ausgabe, Projekt-Arbeitsverzeichnis und einen Distributionspfad mit Leerzeichen.
- Native Windows-npm-11-Versionen können das angeforderte Paket erzeugen und für `npm pack --json` trotzdem `[]` zurückgeben. Das Audit prüft deshalb das frische private Pack-Ziel und akzeptiert genau ein dort erzeugtes TGZ als autoritatives Paket; kein oder mehrere nicht eindeutig zuordenbare Tarballs schlagen geschlossen fehl. Der Integrationstest entpackt weiterhin exakt diese Bytes und erkennt den synthetischen Befund `pack:index.js: authorization-secret`.
- Das Audit des exakten npm-Pakets löst npm jetzt plattformübergreifend auf. Innerhalb von npm-Skripten wird die echte JavaScript-CLI aus `npm_execpath` mit dem aktuellen Node-Prozess gestartet; direkte Windows-Aufrufe verwenden `npm.cmd` beziehungsweise einen angegebenen Batch-Shim mit Shell-Behandlung. Damit tritt `spawnSync npm ENOENT` nicht mehr auf, während das zwingende echte `npm pack`-Gate erhalten bleibt.
- Regressionstests prüfen Windows-`npm-cli.js`, `npm.cmd`, erweiterungslose npm-Shims, Pfade mit Leerzeichen und den unveränderten shell-freien POSIX-Aufruf. Zusätzlich ist Windows mit Node.js 24 in der CI-Matrix enthalten.
- Die Shell-Syntaxprüfung übergibt jedes Skript jetzt per Standardeingabe an `bash -n -s`, statt einen absoluten nativen Pfad zu verwenden. Dadurch interpretiert Git Bash unter Windows `C:\Users\...` nicht mehr als `C:Users...` und findet die geprüften Skripte zuverlässig.
- Linux und macOS behalten dieselbe Bash-Syntaxprüfung, Windows bleibt Teil der CI-Matrix und Regressionstests prüfen Windows-Pfade sowie echte Shell-Syntaxfehler.

## Zwingendes Release-Gate und Privacy-Härtung

- `npm run check`, `prepublishOnly`, CI und Publish-Workflow prüfen jetzt Source und den tatsächlichen Inhalt von `npm pack --ignore-scripts`.
- Das Audit blockiert Private Keys (einschließlich verschlüsselter, DSA-, EC-, RSA- und OpenSSH-Formen), Authorization-Secrets, verbreitete Provider-Tokens, JWTs, URL-Zugangsdaten, befüllte Secret-Felder, sensitive Dateinamen, Backup-Artefakte, E-Mail-Adressen, RFC1918-Adressen, private DNS-Kennungen, MAC-Adressen und Shelly-Gerätekennungen.
- Synthetische Fixtures sind nur über `tools/release-audit-allowlist.json` mit Pfad, Regel, Scope und Begründung erlaubt. Umgebungsspezifische Werte gehören in die per Git ignorierte `.release-audit.local.json` oder `SHELLY_RELEASE_AUDIT_FORBIDDEN_VALUES`.
- Release-Artefakte werden neu gebaut, entpackt, geprüft und mit SHA-256-Prüfsummen versehen.

## Transport- und Berechtigungshärtung

- Der automatische Protokollmodus fällt nach TLS-Verifikations-, Zertifikats-, Authentifizierungs-, Abbruch- oder Anwendungsfehlern nicht mehr von HTTPS auf HTTP zurück. Fallback ist auf eindeutige Netzwerk-/Listener-Erreichbarkeitsfehler begrenzt und protokolliert den Grund.
- TLS-Deployments liefern `keyTransport`; ein Private-Key-Bootstrap über HTTP erzeugt eine explizite Sicherheitswarnung. Den ersten Bootstrap nur in einem isolierten vertrauenswürdigen lokalen Netz durchführen.
- Node-RED-Admin-Routen antworten mit HTTP 403, wenn die Permission-Middleware fehlt.
- Der Easy-RSA-Broker unterstützt optional Linux-`SO_PEERCRED`-UIDs sowie DNS-Suffix- und IP-Netz-Allowlisten für SANs.

## Veröffentlichung, Dokumentation und Kompatibilität

- Beide READMEs beginnen jetzt mit einer deutlich erweiterten, Shelly-Nutzer-orientierten Funktionsübersicht. Englisch bleibt Standard, Deutsch die entsprechende zusätzliche Dokumentation; die Sicherheitshinweise stehen weiterhin prominent direkt nach der Übersicht.
- npm wird per Trusted Publishing/OIDC mit Provenance und ohne langlebiges npm-Token veröffentlicht; Workflow-Actions sind auf unveränderliche Commits gepinnt.
- Historische Release Notes liegen jetzt unter `docs/releases/`; die redundante `.npmignore` und die ungenutzte ESLint-Konfiguration wurden entfernt.
- Sicherheitskritische Module und mitgelieferte Function-Nodes dokumentieren Zweck, Ein-/Ausgaben und Sicherheitsannahmen. Die zentralen Dashboard-Beispiele enthalten zweisprachige Hinweise mit Englisch als Standard.
- Bestehende Node-RED-Node-Typen, Config-Node-IDs/-Referenzen, Credentials, Flows und öffentliche Message-Verträge bleiben kompatibel. Node.js 18 bleibt für 1.0.x akzeptiert; wegen End-of-Life wird Node.js 20 oder neuer empfohlen.

## Sicherheit

Dies ist ein inoffizielles Community-Projekt. Administrative Aktionen können Geräte vorübergehend unerreichbar machen oder Konfigurationen verändern. Dry-Run und Capability-Evidenz prüfen, mit einem unkritischen physisch wiederherstellbaren Canary-Gerät beginnen, einen getesteten Recovery-Pfad bereithalten und Zugangsdaten sowie private CA-Schlüssel aus Flows, Logs, Screenshots und Repositories fernhalten. Nutzung auf eigene Gefahr; keine Gewährleistung.
