# @impact0815/node-red-contrib-shelly-admin

[English (Standard)](README.md) · **Deutsch**

Sicherheitsorientierte, lokale Shelly-Flottenverwaltung für Node-RED: Discovery, Inventar, Monitoring, abgesicherte Firmwarewartung, verschlüsselte native Backups, Konfigurationsdrift, geplante Neustarts und optionale HTTPS-Zertifikatsautomation. Das Paket unterstützt Shelly Gen1–Gen4 über die lokalen Gen1- und Gen2+-HTTP-APIs; Shelly Cloud und MQTT sind nicht erforderlich.
## Sicherheit und Haftungshinweis

Dieses Projekt führt administrative Vorgänge auf realen Shelly-Geräten aus.
Dazu gehören unter anderem Konfigurationsänderungen, Firmware-Wartung,
Backups, Neustarts und optional das Deployment von TLS-Zertifikaten.

Obwohl das Projekt Schutzmechanismen wie Dry-Run, Capability-Prüfungen,
Backup-Gates, DNS-Prüfung, sequenzielle Rollouts und Validierungen nach
einem Vorgang enthält, können administrative Aktionen dennoch zu einer
vorübergehenden Nichterreichbarkeit, Konfigurationsänderungen,
Verbindungsverlusten oder anderen unerwarteten Auswirkungen führen.

Vor schreibenden oder flottenweiten Aktionen:

- Änderungen zuerst an einem unkritischen Gerät testen;
- einen funktionierenden Recovery-Zugriff beibehalten;
- Backups prüfen, bevor man sich darauf verlässt;
- Dry-Run- und Capability-Ergebnisse kontrollieren;
- bei kritischen Umgebungen Canary- und sequenzielle Rollouts verwenden;
- private CA-Schlüssel und Geräte-Zugangsdaten niemals in Node-RED-Flows,
  Logs, Dashboards oder öffentliche Repositories übernehmen.

Die optionale Easy-RSA-/Private-CA-Integration sollte nur verwendet werden,
wenn das lokale PKI- und Vertrauensmodell verstanden wird.

Die Software wird ohne Gewährleistung bereitgestellt. Der Anwender ist dafür
verantwortlich zu prüfen, ob eine administrative Aktion für die jeweiligen
Geräte und die eigene Umgebung geeignet ist.

Die Nutzung der Software und insbesondere ihrer administrativen Funktionen
erfolgt auf eigene Gefahr.

## Neu in 1.0.1

- In 1.0.0 unbeabsichtigt enthaltene umgebungsspezifische Beispiel- und Testkennungen wurden entfernt.
- Die Werte wurden durch synthetische Namen, Geräte-IDs, `home.arpa`-Hostnamen und RFC-5737-Dokumentationsadressen ersetzt.
- Ein Regressionstest verhindert, dass die bekannten offengelegten Werte erneut in Quellen oder Release-Artefakte gelangen.
- Laufzeitverhalten, Node-Verträge, Dashboard-HTTPS-Zustände, Sicherheitsschranken und die optionale Private-CA-Integration bleiben gegenüber 1.0.0 unverändert.

## Schnellstart für Erstanwender

### 1. Voraussetzungen prüfen

Erforderlich sind:

- Node.js 18 oder neuer;
- Node-RED 3.1 oder neuer;
- Netzwerkzugriff von Node-RED auf die Shelly-Geräte;
- Gerätezugangsdaten, sofern Authentifizierung aktiv ist; und
- eine Berechtigung zum Scannen des Zielnetzes.

FlowFuse Dashboard ist nur für das optionale Dashboard-Beispiel nötig:

```bash
cd ~/.node-red
npm install @flowfuse/node-red-dashboard
```

### 2. Paket installieren

Veröffentlichtes Paket:

```bash
cd ~/.node-red
npm install @impact0815/node-red-contrib-shelly-admin@1.0.1
```

Mitgeliefertes Release-Archiv:

```bash
cd ~/.node-red
npm install /pfad/zu/impact0815-node-red-contrib-shelly-admin-1.0.1.tgz
```

Danach Node-RED neu starten.

### 3. Zustand dauerhaft speichern

In `settings.js` einen dateibasierten Context-Store konfigurieren, damit Inventar, Historie, Wartungsergebnisse und Drift-Zustand einen Neustart überleben:

```js
contextStorage: {
  default: "memoryOnly",
  memoryOnly: { module: "memory" },
  file: { module: "localfilesystem", config: { flushInterval: 30 } }
}
```

Node-RED erneut starten und anschließend in der Shelly-Admin-Config-Node `file` auswählen.

### 4. Anfänger-Flow importieren

1. In Node-RED **Menü → Importieren** öffnen.
2. [`examples/00-first-time-user.json`](examples/00-first-time-user.json) importieren.
3. Die `shelly-admin-config`-Node **vor dem Deploy** öffnen.
4. Das Beispielziel `192.168.1.0/24` durch ein autorisiertes Netz ersetzen.
5. Zugangsdaten nur in der Config-Node eingeben. Passwörter gehören niemals in Function-/Inject-Nodes oder `msg`-Objekte.
6. Den dateibasierten Context-Store auswählen.
7. Deployen.

### 5. Sichere, nur lesende Prüfungen ausführen

Die nummerierten Inject-Nodes der Reihe nach ausführen:

1. **Vollscan** — findet Geräte und baut das Inventar auf.
2. **Einmal überwachen** — liest Zustand und Messwerte.
3. **Firmware prüfen** — prüft die Verfügbarkeit, installiert aber nichts.

Gerätenamen, Modelle, IP-Adressen, Generation, Firmware und Erreichbarkeit prüfen, bevor Zeitpläne aktiviert oder Wartungsbeispiele importiert werden.

### 6. Vor Änderungen sichern

[`examples/07-safe-change-pipeline.json`](examples/07-safe-change-pipeline.json) verwenden. Mit dem Backup-Plan und `dryRun:true` beginnen. Ein echtes Backup kann das Gerät neu starten und verlangt `confirm:true`. Native Backups sind nur verfügbar, wenn das Gerät die erforderlichen Firmware-2.2-Backupmethoden meldet.

## Dashboard und HTTPS-Status

Nach Installation von FlowFuse Dashboard 2.0 [`examples/08-dashboard-safe-change-tls.json`](examples/08-dashboard-safe-change-tls.json) importieren. Der Flow erwartet Discovery-, Monitor- und Maintenance-Ausgaben über die benannten Link-Nodes; die Verkabelung beschreibt die [Beispielanleitung](examples/README.de.md).

Jede Gerätekachel zeigt einen dieser HTTPS-Zustände:

| Kachelstatus | Bedeutung | Empfohlene Aktion |
|---|---|---|
| **HTTPS verifiziert** | CA, Hostname/SAN, Fingerprint und Geräteidentität haben die letzte gespeicherte Prüfung bestanden | Ablaufdatum überwachen |
| **HTTPS nicht verifiziert** | Das Gerät ist fähig oder wurde geprüft, aber ein vollständig verifiziertes HTTPS-Ergebnis fehlt | Lesenden TLS-Check ausführen |
| **HTTPS nicht unterstützt** | Capability-Nachweise zeigen, dass das Gerät derzeit kein Serverzertifikat annehmen kann | HTTP behalten, unterstützte Firmware aktualisieren oder Gerät ersetzen |
| **HTTPS Fehler** | DNS-Gate, Deployment oder Prüfung nach dem Deployment ist fehlgeschlagen | Gerätedetails öffnen und gespeicherten Fehler beheben |
| **HTTPS ungeprüft** | Es liegt noch kein TLS-Capability-/Status-Ergebnis vor | Lesenden Flotten-Recheck ausführen |

Die Detailansicht enthält Ablaufdatum, CA-Vertrauen, SANs, Fingerprint, Geräteidentität, Capability-Grund, fehlende RPC-Methoden und nächste Aktion. Nach erfolgreichem Deployment läuft ein neuer lesender Check, bevor das Dashboard aktualisiert wird.

> **Wichtig:** „Nicht unterstützt“ wird nachgewiesen und nicht aus „Gen2+“ abgeleitet. Gen1 ist nicht unterstützt. Gen2+ gilt nur dann als unterstützt, wenn `Shelly.PutHTTPServerCert` und `Shelly.PutHTTPServerKey` tatsächlich angeboten werden und eine bekannte Firmware nicht unter 2.0.0 liegt.

## Regeln für sicheren Betrieb

- `dryRun:true` verwenden, bis Auswahl und Plan stimmen.
- Echte Updates, Neustarts, Backups und Zertifikatsoperationen benötigen eine ausdrückliche Bestätigung.
- Zertifikatsänderungen für die Flotte verlangen zusätzlich `allowAll:true` und laufen immer sequenziell (`maxSimultaneouslyUnavailable:1`).
- `missing-only` ändert nur geeignete Geräte ohne verifiziertes HTTPS.
- `force` stellt für jedes geeignete ausgewählte Gerät ein neues Zertifikat aus und deployt es erneut.
- Mit `failFast:false` wird ein Gerätefehler gespeichert und das nächste Gerät verarbeitet. Mit `failFast:true` werden nicht gestartete Geräte ausdrücklich als `not-processed` markiert.
- Vor einer Flottenoperation immer ein unkritisches, physisch erreichbares Gerät testen.

## Optional: eigene CA verwenden

Das Paket funktioniert über normales HTTP ohne private CA. Die HTTPS-Zertifikatsautomation ist optional und standardmäßig deaktiviert.

Für Zertifikate aus einer eigenen Easy-RSA-CA:

- [Optional custom-CA guide — English](docs/OPTIONAL-CUSTOM-CA.md)
- [Optionale Anleitung für eine eigene CA — Deutsch](docs/OPTIONAL-CUSTOM-CA.de.md)
- [TLS-Abnahmetests](docs/TLS-ABNAHMETESTS.de.md)

Der private CA-Schlüssel bleibt auf dem Host. PKI, Docker-Socket und CA-Key dürfen nicht in Node-RED eingebunden werden. Node-RED spricht über einen Unix-Socket mit dem mitgelieferten allow-list-basierten Broker und erhält nur das kurzzeitig benötigte Zertifikatsmaterial für eine bestätigte Operation.

## Upgrade von 0.8.x oder 1.0.0

1. Node-RED-Benutzerverzeichnis oder Docker-`/data` sichern.
2. `1.0.1` installieren und Node-RED neu starten.
3. Die vorhandene `shelly-admin-config`-Node und ihre Referenzen behalten; nicht neu anlegen oder verdrahten.
4. Bei Dashboard-Nutzung die neue `examples/08-dashboard-safe-change-tls.json` importieren. Ein npm-Update kann einen bereits importierten Flow nicht verändern.
5. Vollscan, einmaliges Monitoring, lesende Firmwareprüfung und lesenden TLS-Flottencheck ausführen.
6. Persistenz und neue HTTPS-Kachellabels prüfen, bevor eine echte Wartungsaktion gestartet wird.

## Nodes

| Node | Aufgabe | Ausgänge |
|---|---|---|
| `shelly-admin-config` | Zugangsdaten, Transport, Discovery, Persistenz, Backups, Sollzustand, Historie, TLS und Sicherheit | Konfigurationsnode |
| `shelly-admin-discovery` | Vollständige/inkrementelle Erkennung und Inventarvalidierung | Inventar · Ereignisse · Fehler |
| `shelly-admin-monitor` | Abfrage, Historie, Observations und Temperatursicherheit | Gesundheit · Hinweise · Fehler |
| `shelly-admin-maintenance` | Firmware, Backup-/Restore-Planung, Snapshots/Drift, Neustarts und optionale Zertifikate | Ergebnis · Fortschritt · Fehler |

## Nachrichtenbeispiele

Nur lesender Vollscan:

```json
{"action":"scan","mode":"full","targets":"192.168.10.0/24"}
```

Nur lesender TLS-Flottencheck:

```json
{"action":"tls-plan","allowAll":true,"dryRun":true,"failFast":false}
```

Nur bei fehlendem verifiziertem HTTPS deployen:

```json
{"action":"tls-deploy","allowAll":true,"deploymentMode":"missing-only","dryRun":false,"confirm":true,"failFast":false}
```

Für jedes geeignete Gerät neu ausstellen:

```json
{"action":"tls-deploy","allowAll":true,"deploymentMode":"force","dryRun":false,"confirm":true,"failFast":false}
```

Der vollständige Vertrag steht in [Message API – Deutsch](docs/MESSAGE-API.de.md) ([English](docs/MESSAGE-API.md)).

## Beispiele

Zuerst nur einen Flow importieren, nicht alle gleichzeitig:

- [`00-first-time-user.json`](examples/00-first-time-user.json) — Discovery, Monitor und lesende Firmwareprüfung;
- [`01-discovery-monitor.json`](examples/01-discovery-monitor.json) — kompakter lesender Einstieg;
- [`02-safe-maintenance.json`](examples/02-safe-maintenance.json) — abgesicherte Wartung;
- [`03-complete-operations-en.json`](examples/03-complete-operations-en.json) — vollständiger englischer Betriebsflow;
- [`04-kompletter-betrieb-de.json`](examples/04-kompletter-betrieb-de.json) — gleichwertiger deutscher Flow;
- [`07-safe-change-pipeline.json`](examples/07-safe-change-pipeline.json) — Backup, Restore-Vorschau, Snapshot und Drift;
- [`08-dashboard-safe-change-tls.json`](examples/08-dashboard-safe-change-tls.json) — FlowFuse Dashboard, Safe Change und optionale TLS-Flottenoperationen.

Voraussetzungen, Verkabelung, sichere Erstläufe und erwartete Ausgaben stehen in [examples/README.de.md](examples/README.de.md).

## Sicherheit und Haftungshinweis

Dieses Projekt führt administrative Vorgänge auf realen Shelly-Geräten aus. Dazu gehören Konfigurationsänderungen, Firmware-Wartung, das Erstellen von Backups und die Restore-Planung, Neustarts, das optionale Deployment von TLS-Zertifikaten sowie geräteübergreifende Flottenoperationen. Eine Restore-Ausführung ist nicht implementiert; die aktuelle Restore-Funktion ist ausschließlich eine Vorschau.

Obwohl das Projekt Schutzmechanismen wie Dry-Run, Capability-Prüfungen, Bestätigungs- und Backup-Gates, DNS-Prüfung, sequenzielle Rollouts und Validierungen nach einem Vorgang enthält, können administrative Aktionen dennoch zu vorübergehender Nichterreichbarkeit, Konfigurationsänderungen, fehlgeschlagenen Updates, Verbindungsverlusten, unvollständiger Wiederherstellung oder anderen unerwarteten Auswirkungen führen.

Vor schreibenden oder flottenweiten Aktionen:

- Dry-Run-, Capability-, DNS- und Zielauswahl-Ergebnisse prüfen;
- Änderungen zuerst an genau einem unkritischen, physisch erreichbaren Canary-Gerät testen;
- ein aktuelles Backup erstellen und dessen Verwendbarkeit prüfen;
- einen getesteten Recovery-Pfad und lokalen Zugriff bereithalten;
- sequenziell ausrollen und bei unvollständigem Prüfnachweis stoppen; und
- private CA-Schlüssel und Geräte-Zugangsdaten niemals in Node-RED-Flows, Nachrichten, Logs, Dashboards, Screenshots, Support-Pakete oder öffentliche Repositories übernehmen.

Die Easy-RSA-/Private-CA-Integration ist **optional**, standardmäßig deaktiviert und nur für Anwender vorgesehen, die ihr lokales PKI-, Zertifikatsvertrauens-, Schlüsselschutz-, DNS- und Geräte-Recovery-Modell verstehen. Der private CA-Schlüssel muss außerhalb von Node-RED bleiben.

Die Software wird ohne Gewährleistung bereitgestellt. Der Anwender ist dafür verantwortlich zu entscheiden, ob eine Aktion für die jeweiligen Geräte und die eigene Umgebung geeignet ist. **Die Nutzung der Software und insbesondere ihrer administrativen Funktionen erfolgt auf eigene Gefahr.** Dies ist ein inoffizielles Community-Projekt ohne Verbindung zu oder Unterstützung durch Shelly/Allterco.

Weitere Grenzen:

- Trendbeobachtungen sind keine garantierten Ausfallvorhersagen.
- Das Projekt ersetzt weder Herstellerschutz, Rauchmelder, fachgerechte Elektroinstallation und Prüfung noch beaufsichtigte Wartung.
- Automatische Temperaturabschaltung bleibt aus, solange sie nicht durch Richtlinienmodus und exakte Gerätepolicy aktiviert wird. Ausgänge werden niemals automatisch wieder eingeschaltet.
- Konfigurations-Restore bleibt eine Vorschau und ist kein Firmware-Rollback.
- Hardware- und Firmwarefähigkeiten unterscheiden sich. Fehlende Nachweise führen zu einem sicheren Abbruch.

## Dokumentationsübersicht

- [Beispielanleitung](examples/README.de.md) · [English](examples/README.md)
- [Message API – Deutsch](docs/MESSAGE-API.de.md) · [English](docs/MESSAGE-API.md)
- [Optionale eigene CA](docs/OPTIONAL-CUSTOM-CA.de.md) · [English](docs/OPTIONAL-CUSTOM-CA.md)
- [Release-Ablauf](RELEASE.md)
- [Release Notes 1.0.1](RELEASE-NOTES-1.0.1.de.md) · [English](RELEASE-NOTES-1.0.1.md)
- [Changelog](CHANGELOG.md)
- [Sicherheitsrichtlinie](SECURITY.md)

## Entwicklung und Prüfung

```bash
npm ci
npm run lint
npm test
npm run test:coverage
npm pack --dry-run
```

Release-Artefakte bauen:

```bash
npm run release:build
```
