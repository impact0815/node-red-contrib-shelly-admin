# @impact0815/node-red-contrib-shelly-admin

[English (Standard)](README.md) · **Deutsch**

Sicherheitsorientierte, lokale Shelly-Flottenverwaltung für Node-RED: Discovery, Inventar, Monitoring, abgesicherte Firmwarewartung, verschlüsselte native Backups, Konfigurationsdrift, geplante Neustarts und optionale HTTPS-Zertifikatsautomation. Das Paket unterstützt Shelly Gen1–Gen4 über die lokalen Gen1- und Gen2+-HTTP-APIs; Shelly Cloud und MQTT sind nicht erforderlich.

## Neu in 1.1.0

**MQTT-Verwaltung für Gen1 und Gen2+** im Tab **MQTT-Einstellungen** des Konfigurationsknotens:

- Ein flottenweiter MQTT-Standard (Broker-Host/-Port, Profil, Topic-Syntax), optional aus einem vorhandenen Node-RED-`mqtt-broker` übernommen (nur Host und Port), dazu Geräte-Overrides mit sichtbarer Herkunft.
- **Freigegebene Broker:** MQTT einschalten oder den Broker wechseln ist nur zu `Host:Port`-Zielen möglich, die der Betreiber lokal freigegeben hat. Das Paket enthält keine Brokeradressen; Node-RED-Broker werden nie automatisch freigegeben.
- Rein lesender Ist/Soll-Vergleich je Gerät inklusive Brokerverbindung sowie Raum- und Etagenfilter.
- Abgesichertes Schreiben: Vorbereitung nur aus deployten Einstellungen, einmalig und 5 Minuten gültig, ausdrückliche Bestätigung, **gesonderte Bestätigung bei Brokerwechsel** und Neustart, erneutes Lesen vor dem Schreiben und Prüfung danach. Ein deaktivierter Schreib-Button zeigt immer seinen Grund.
- Gen2–Gen4 über MQTT-RPC; freigegebene Gen1-Modelle über authentifiziertes `/settings` (aktiv, Server, MQTT-ID). MQTT-Zugangsdaten, TLS und Client-Zertifikate werden nie geschrieben.

**Monitoring:** Befunde nicht abgefragter Geräte bleiben erhalten; Fälligkeitsstempel nutzen den Laufstart (Geräte wurden zuvor bis zu ein Intervall zu spät abgefragt); geplante Läufe ohne fällige Geräte schreiben den gespeicherten Zustand nicht mehr; der periodische Zeitplan kann sich nicht mehr überlappen oder ein Redeploy überleben.

**Sicherungen außer Haus:** Neuer Reiter **Sicherungen** im Konfigurationsknoten. Sicherungen als `.shellybackup`-Datei herunterladen, den Schlüssel passwortgeschützt exportieren und Dateien – etwa nach einer Neuinstallation – geprüft und nach Bestätigung wieder übernehmen. Geschützt durch die Node-RED-Anmeldung; kein Gerät wird verändert. Neue lesende Maintenance-Aktion `backup-list`. **Backups für alle Geräte** in einem sequenziellen Lauf (Gen1-, Offline- und kritische Geräte werden übersprungen; kritische nur mit zusätzlicher Bestätigung), optional nur die neuesten Sicherungen pro Gerät behalten.

**Warnungen quittieren:** Befunde lassen sich **als gesehen markieren** (keine globale Warnung, das Gerät wird grün, der Hinweis bleibt in den Gerätedetails) oder **akzeptieren** (das aktuelle Ereignis verschwindet aus allen aktiven Ansichten); ein neues Ereignis oder eine höhere Schwere wird wieder gemeldet, die Quittierung kann aufgehoben werden. Die Monitor-Node speichert den Zustand zentral, Monitor-Editor und Dashboard 08 nutzen ihn gemeinsam; quittierte Befunde bleiben in Historie und Sicherheitsprüfungen erhalten. Siehe [Message-API](docs/MESSAGE-API.de.md#befunde-quittieren-110).

**Dashboard-Beispiel 08:** Schaltflächen zum Quittieren in Hinweisliste und Gerätedetails; neue Karte **Gespeicherte Sicherungen** (welche Geräte haben eine aktuelle, veraltete oder keine Sicherung; importierte Sicherungen sind für die Restore-Vorschau wählbar), verständliche Schrittbezeichnungen statt interner Nummern, übersetzte Aktions- und Phasennamen (z. B. „Firmwareupdate“ statt `a_update`).

**Backups für alle Geräte – Fortschritt:** Fortschrittsbalken, aktuelles Gerät und Schritt, Zähler, grobe Restzeit und Zustand jedes Geräts; Geräte mit Firmware 1.x erscheinen als „Backup erst ab Firmware 2.x“.

**TLS-Flottenliste:** Gen1 sofort „nicht unterstützt“, übrige Geräte bis zum ersten Ergebnis „noch nicht geprüft“; Statuszeile mit der letzten Prüfung; der nur lesende TLS-Check läuft automatisch nach dem Start und täglich um 03:30. Ohne CA unterscheidet er „ohne HTTPS“ und „HTTPS nicht verifizierbar“.

**Firmware-Sammelmeldung:** Neue Firmware für viele Geräte erzeugt **eine** Sammelmeldung statt eines Hinweises je Gerät. Wie oft sie zur Benachrichtigung markiert wird, ist wählbar – *jedes Mal*, *einmal am Tag* (Standard) oder *einmal je neuer Firmware*. Gerätekacheln behalten das Update-Kennzeichen, werden aber nicht mehr nur wegen eines Stable-Updates orange; *Gesehen* und *Akzeptieren* gelten, bis eine vorher nicht angebotene Firmware erscheint. Siehe [Firmware-Benachrichtigungen](docs/FIRMWARE-NOTIFICATIONS-1.1.0.de.md).

**Wartungssperre:** Eine TLS-Prüfung oder ein Backup, das wegen einer laufenden anderen Aktion abgelehnt wurde, hinterlässt keinen scheinbar aktiven Wartungslauf mehr (bisher half nur ein Node-RED-Neustart). Dashboard 08 deaktiviert konkurrierende Wartungsschaltflächen während eines Laufs und erklärt eine abgelehnte Anfrage verständlich.

**Sprache:** Alle Dashboard-Karten folgen einem gemeinsamen DE/EN-Schalter; ohne gespeicherte Wahl gilt die Browsersprache.

![Flottenübersicht des Dashboard-Beispiels 08](docs/images/fleet-overview-1.1.0.de.png)

Rundgang mit Screenshots: [Dashboard-Beispiel 08](docs/DASHBOARD-1.1.0.de.md) · Details: [Sicherungen außer Haus](docs/BACKUP-OFFLINE-1.1.0.de.md)

Details: [MQTT-Anleitung](docs/MQTT-1.1.0.de.md) · [Release Notes](docs/releases/RELEASE-NOTES-1.1.0.de.md) · [Upgrade-Anleitung](docs/UPGRADING.de.md). Nach der Installation einer neuen Paketversion **Node-RED neu starten**, damit die neue Runtime geladen wird.

### Security-Reiter (Geräteauthentifizierung, seit 1.0.8)

**Zum ersten Mal im Reiter „Security“ / „Secret“?** Die [Schritt-für-Schritt-Anleitung für Einsteiger (Deutsch)](docs/SECURITY-TAB-BEGINNER-1.0.8.de.md) und die [englische Standardanleitung](docs/SECURITY-TAB-BEGINNER-1.0.8.md) erklären einen sicheren Einzelgerätetest, Aktionen, Passwortbestätigung, Dry Run, HTTPS/HTTP-Risiken, Wiederherstellung und Fehlerbehebung. Die Maintenance-Node unterstützt `auth-audit`, `auth-set`, `auth-set-default`, `auth-rotate`, doppelt bestätigtes `auth-remove` und das nur lesende `auth-verify`. Im Security-Editor wird das neue Passwort einmalig eingegeben und bestätigt, ohne Speichern/Deployen; die Übermittlung erfolgt ausschließlich über den berechtigungsgeschützten HTTPS-Admin-Endpunkt. Die Message-API nutzt dagegen das separat gespeicherte/deployte verschlüsselte Maintenance-Credential und akzeptiert keine Klartextpasswörter in Nachrichten. Dry Run ist Standard. Siehe auch [Sicherheitshinweise](docs/DEVICE-AUTH-1.0.8.de.md).

## Praktische Schaltzentrale für Shelly-Nutzer

Shelly Admin macht Node-RED zu einer lokalen Betriebszentrale für gemischte Shelly-Installationen. Statt jedes Gerät einzeln zu öffnen, lassen sich Flotte und Zustand zentral erfassen, Firmwarestände vergleichen, Schalt- und Messdaten prüfen sowie bewusst abgesicherte Wartungsabläufe ausführen.

### Nützliche Möglichkeiten

- **Lokale Geräte finden und ordnen:** autorisierte Netze scannen, ein dauerhaftes Inventar aufbauen, verständliche Gerätenamen erhalten und Gen1- bis Gen4-Geräte, Modelle, Profile, Firmware, IP-Adressen, Erreichbarkeit und Capabilities unterscheiden.
- **Flottenzustand auf einen Blick sehen:** Geräte lokal abfragen und – soweit verfügbar – Latenz, WLAN-Signal, Speicher-/Dateisystem-Evidenz, Temperatur, Leistung, Spannung, Strom, Energie, Uptime, Neustart-Evidenz, Firmwareangebote und strukturierte Observations verfolgen.
- **Das mitgelieferte Flotten-Dashboard verwenden:** durchsuch-/sortierbare Gerätekacheln und Tabellen, Kanalzustände, Messwerte, Findings, Firmware- und HTTPS-Status, Detailansichten, anklickbare Diagnosezähler und abgesicherte Geräteaktionen im optionalen FlowFuse-Dashboard-Beispiel.
- **Änderungen und ungewöhnliches Verhalten erkennen:** begrenzte Historie, konservative Baselines, Anomalie-/Trend-Evidenz, Peer-Vergleich, Offline-/Recovery-Übergänge, unerwartete Neustarts und verständliche Findings – ohne den Anspruch einer Fehlerprognose.
- **Firmware sicherer warten:** Stable-/Beta-Verfügbarkeit prüfen, geeignete Ziele im Dry-Run ansehen, reale Updates ausdrücklich bestätigen, riskante Arbeit serialisieren, Fortschritt anzeigen und den Zustand nach dem Wiederverbinden abgleichen.
- **Unterstützte Geräte sichern:** verschlüsselte native Backups erstellen, Archiv und Schlüssel getrennt halten, Prüfsummen und Retention-Metadaten prüfen und vor Recovery-Arbeiten einen Restore-Plan ansehen. Restore-Ausführung bleibt bewusst Preview-only.
- **Konfigurationsdrift verfolgen:** bereinigte kanonische Snapshots erfassen, Soll/Ist vergleichen, Baselines setzen und offene/vorhandene/behobene Drift-Findings verfolgen, ohne Zugangsdaten an den Browser zu geben.
- **Richtlinien nach Kategorie ordnen:** vier kompatible Vorgaben behalten, umbenennen oder sortieren, bis zu sechs weitere ergänzen, Einstellungen kopieren und Geräte beim Löschen belegter Kategorien sicher übertragen.
- **Geplante Pflege automatisieren:** Richtlinien pro Gerät und Kategorie, Wartungsfenster, geplante Neustarts, Firmware-Prüfintervalle, History-Retention und vorsichtig aktivierbare Temperaturaktionen nutzen.
- **Authentifizierte und gemischte Flotten betreiben:** allgemeine oder gerätespezifische Credential-Profile der Config-Node mit Digest/Basic-Authentifizierung, Protokoll-/TLS-Einstellungen, Retries, Timeouts und Request-Serialisierung wiederverwenden.
- **Optional eine eigene CA verwenden:** Shelly-HTTPS-Serverzertifikate mit DNS-, SAN-, CA-, Fingerprint-, Capability-, Backup-, Reboot- und Identitäts-Gates planen, vorbereiten, deployen, erneuern und prüfen – der private CA-Schlüssel bleibt außerhalb von Node-RED.
- **Lokal bleiben:** Discovery, Monitoring, Dashboard-Anfragen und Wartung verwenden die lokalen Geräte-APIs; Shelly Cloud und MQTT sind nicht erforderlich.

Enthalten sind Anfänger-, Read-only-Monitoring-, abgesicherte Wartungs-, Benachrichtigungs-, Safe-Change- und vollständige Dashboard-Beispielflows. Mit dem lesenden Anfänger-Flow beginnen und nur tatsächlich benötigte Abläufe ergänzen.

> **Sicherheit zuerst:** Dieses Projekt kann reale administrative Aktionen ausführen. Schreibaktionen sind bewusst abgesichert; Firmwareupdates, Backups, Neustarts, Schalten, Konfigurationsarbeit und Zertifikatsdeployment können Geräte oder Verbindungen dennoch unterbrechen. Dry-Runs prüfen, mit einem unkritischen wiederherstellbaren Gerät beginnen, aktuelle Backups und einen getesteten Recovery-Pfad bereithalten und vor Mutationen den vollständigen Abschnitt [Sicherheit und Haftungshinweis](#sicherheit-und-haftungshinweis) lesen.

## Neu in 1.0.7

- Zentrale Kategorienverwaltung in der vorhandenen Shelly-Admin-Config-Node: Kategorien umbenennen, erstellen, sortieren und löschen; maximal 10.
- Automatische Migration erhält die vier 1.0.6-Kategorie-IDs, Gerätezuordnungen, Config-Node-IDs, `admin`-Referenzen, gerätespezifische Overrides, Inventar, Historie und Laufzeitstatus.
- Neue Kategorien beginnen mit allgemeinen Standardwerten oder übernehmen die Einstellungen einer vorhandenen Kategorie. Zuordnungen, IDs, Namen, Gerätedaten, Historie und Laufzeitstatus werden nie kopiert.
- Vor dem Löschen einer belegten Kategorie ist ein ausdrückliches Ziel erforderlich; Geräte-IDs und gerätespezifische Overrides bleiben erhalten.
- Pro Kategorie wird genau ein benutzerdefinierter Name statt sprachspezifischer Namen gespeichert.
- Optionale lokale Anzeigenamen und Raumzuordnungen je Gerät werden ausschließlich in Node-RED gespeichert. Der vom Shelly gemeldete Name bleibt unverändert; `displayName` und `room` stehen Inventar, Monitoring, Wartung, Findings und Dashboard zur Verfügung.
- Beide mitgelieferten Dashboard-Flows zeigen und durchsuchen lokale Anzeigenamen, zeigen Räume an und können Kacheln nach Raum gruppieren.
- Neue zweisprachige Dokumentation, kommentiertes Importbeispiel, Regressionstests und verpflichtendes Secret-/Privacy-Gate für Quelle, Paket und Distributionsarchive.

## Schnellstart für Erstanwender

### 1. Voraussetzungen prüfen

Erforderlich sind:

- Node.js 18 oder neuer (18 bleibt für 1.0.x kompatibel, ist aber End-of-Life; Node.js 20 oder neuer wird empfohlen);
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
npm install @impact0815/node-red-contrib-shelly-admin@1.0.9
```

Mitgeliefertes Release-Archiv:

```bash
cd ~/.node-red
npm install /pfad/zu/impact0815-node-red-contrib-shelly-admin-1.0.9.tgz
```

Danach Node-RED neu starten.

### 3. Zustand dauerhaft speichern

Hierzu wird die **allgemeine Node-RED-Laufzeitkonfiguration** geändert, **keine Shelly-Admin-Einstellung**. Die Datei `settings.js` der laufenden Node-RED-Instanz bearbeiten: bei einer Standardinstallation üblicherweise `~/.node-red/settings.js` (z. B. `/home/<benutzer>/.node-red/settings.js`). Bei Docker, Add-ons oder individuellem `--userDir` kann sie an anderer Stelle liegen. Den tatsächlich verwendeten Pfad im Node-RED-Startprotokoll unter **Settings file** nachsehen. Nicht die Shelly-Admin-Paketdateien oder die Shelly-Admin-Config-Node bearbeiten, um einen Context-Store anzulegen.

In dieser Node-RED-Datei `settings.js` innerhalb von **`module.exports = { ... }`** die übergeordnete Eigenschaft `contextStorage` ergänzen bzw. eine vorhandene Konfiguration anpassen (nicht doppelt eintragen):

```js
contextStorage: {
  default: "memoryOnly",
  memoryOnly: { module: "memory" },
  file: { module: "localfilesystem", config: { flushInterval: 30 } }
}
```

`settings.js` speichern und die **Node-RED-Laufzeit neu starten** (ein Flow-Deploy allein reicht nicht), damit Node-RED die geänderte `contextStorage`-Konfiguration lädt. Anschließend in der Shelly-Admin-Config-Node den verfügbaren **persistenten Context-Store `file`** wählen und die Flows deployen. Der Name `file` muss genau dem Store-Namen in `settings.js` entsprechen; nur im dateibasierten Store gespeicherte Daten überleben einen Node-RED-Neustart. Bisher nur im Arbeitsspeicher gehaltene Daten werden nicht automatisch übernommen. Der Dateispeicher schreibt in Intervallen; regelmäßige Backups und Schutz vor Stromausfall sind sinnvoll.

### 4. Anfänger-Flow importieren

1. In Node-RED **Menü → Importieren** öffnen.
2. [`examples/00-first-time-user.json`](examples/00-first-time-user.json) importieren.
3. Die `shelly-admin-config`-Node **vor dem Deploy** öffnen.
4. Das Beispielziel `192.0.2.0/24` durch ein autorisiertes Netz ersetzen.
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

Gen2+-Geräte ohne automatischen Upload können zusätzlich **Zertifikat vorbereitet** anzeigen. Zertifikat und Key bleiben auf dem PKI-Host, bis ein Administrator sie bewusst für den manuellen Upload exportiert. Für Gen1 wird kein Zertifikat vorbereitet.

Die Detailansicht enthält Ablaufdatum, CA-Vertrauen, SANs, Fingerprint, Geräteidentität, Capability-Grund, fehlende RPC-Methoden und nächste Aktion. Zusätzlich erscheinen Inventory-/Gerätename, technische ID, Generation, Firmware, Inventory-IP, erzeugter DNS-Name, aufgelöste DNS-Adressen, exakter Reason-Code und zweisprachige Erklärung. Flottenzähler sind anklickbare Filter. DNS-Mismatches vergleichen ausdrücklich DNS-IP und Inventory-IP.

> **Wichtig:** „Nicht unterstützt“ wird nachgewiesen und nicht aus „Gen2+“ abgeleitet. Gen1 ist nicht unterstützt. Gen2+ gilt nur dann als unterstützt, wenn `Shelly.PutHTTPServerCert` und `Shelly.PutHTTPServerKey` tatsächlich angeboten werden und eine bekannte Firmware nicht unter 2.0.0 liegt.

## Regeln für sicheren Betrieb

- `dryRun:true` verwenden, bis Auswahl und Plan stimmen.
- Echte Updates, Neustarts, Backups und Zertifikatsoperationen benötigen eine ausdrückliche Bestätigung.
- Zertifikatsänderungen für die Flotte verlangen zusätzlich `allowAll:true` und laufen immer sequenziell (`maxSimultaneouslyUnavailable:1`).
- `missing-only` überspringt verifizierte Geräte, deployt zu uploadfähigen Geräten und bereitet bei Gen2+ ohne Upload-RPCs Material für manuellen Upload vor.
- `tls-prepare` stellt für geeignete Gen2+-Geräte ohne Upload, Reboot oder Geräteänderung aus.
- `force` stellt für uploadfähige Geräte neu aus und deployt; nicht uploadfähige Gen2+-Geräte erhalten vorbereitetes Material.
- Mit `failFast:false` wird ein Gerätefehler gespeichert und das nächste Gerät verarbeitet. Mit `failFast:true` werden nicht gestartete Geräte ausdrücklich als `not-processed` markiert.
- Vor einer Flottenoperation immer ein unkritisches, physisch erreichbares Gerät testen.

## Optional: eigene CA verwenden

Das Paket funktioniert über normales HTTP ohne private CA. Die HTTPS-Zertifikatsautomation ist optional und standardmäßig deaktiviert.

Für Zertifikate aus einer eigenen Easy-RSA-CA:

- [Optional custom-CA guide — English](docs/OPTIONAL-CUSTOM-CA.md)
- [Optionale Anleitung für eine eigene CA — Deutsch](docs/OPTIONAL-CUSTOM-CA.de.md)
- [TLS-Abnahmetests](docs/TLS-ABNAHMETESTS.de.md)

Der private CA-Schlüssel bleibt auf dem Host. PKI, Docker-Socket und CA-Key dürfen nicht in Node-RED eingebunden werden. Node-RED spricht über einen Unix-Socket mit dem mitgelieferten allow-list-basierten Broker und erhält nur das kurzzeitig benötigte Zertifikatsmaterial für eine bestätigte Operation.

## Upgrade von 1.0.6 oder früher

1. Node-RED-Benutzerverzeichnis oder Docker-`/data` sichern.
2. `1.0.7` installieren und Node-RED neu starten.
3. Die vorhandene `shelly-admin-config`-Node und ihre Referenzen behalten; nicht neu anlegen oder verdrahten.
4. **Kategorien & Geräte → Kategoriekonfiguration** öffnen und die vier migrierten Kategorie-IDs/-Namen sowie vorhandene Zuordnungen vor dem Speichern prüfen.
5. Bei Dashboard-Nutzung die neue `examples/08-dashboard-safe-change-tls.json` importieren. Ein npm-Update kann einen bereits importierten Flow nicht verändern.
6. Bei mehreren Shelly-Admin-Konfigurationen in **Shelly HTTP (authentifiziert)** die gewünschte Config-Node wählen; eine einzige deployte Konfiguration wird automatisch erkannt.
7. Vor einem Schaltbefehl je einen lesenden Kanalstatusabruf an einem Gen1- und einem Gen2+-Gerät testen.

## Nodes

| Node | Aufgabe | Ausgänge |
|---|---|---|
| `shelly-admin-config` | Zugangsdaten, Transport, Discovery, Persistenz, Backups, Sollzustand, Historie, TLS und Sicherheit | Konfigurationsnode |
| `shelly-admin-discovery` | Vollständige/inkrementelle Erkennung und Inventarvalidierung | Inventar · Ereignisse · Fehler |
| `shelly-admin-monitor` | Abfrage, Historie, Observations und Temperatursicherheit | Gesundheit · Hinweise · Fehler |
| `shelly-admin-maintenance` | Firmware, Backup-/Restore-Planung, Snapshots/Drift, Neustarts und optionale Zertifikate | Ergebnis · Fortschritt · Fehler |
| `shelly-admin-request` | Authentifizierte Dashboard-Status-/Konfigurations-/Schaltabfragen mit gemeinsamem Credential-Resolver | Ergebnis oder strukturierter Fehler |

## Nachrichtenbeispiele

Nur lesender Vollscan:

```json
{"action":"scan","mode":"full","targets":"192.0.2.0/24"}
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

Der vollständige Vertrag steht in [Message API – Deutsch](docs/MESSAGE-API.de.md) ([English](docs/MESSAGE-API.md)). Für eine geführte Erstinstallation siehe [Einsteigeranleitung](docs/BEGINNER-GUIDE.de.md) ([English](docs/BEGINNER-GUIDE.md)); für Updates siehe [Upgrade-Anleitung](docs/UPGRADING.de.md) ([English](docs/UPGRADING.md)).

## Beispiele

Zuerst nur einen Flow importieren, nicht alle gleichzeitig:

- [`00-first-time-user.json`](examples/00-first-time-user.json) — Discovery, Monitor und lesende Firmwareprüfung;
- [`01-discovery-monitor.json`](examples/01-discovery-monitor.json) — kompakter lesender Einstieg;
- [`02-safe-maintenance.json`](examples/02-safe-maintenance.json) — abgesicherte Wartung;
- [`03-complete-operations-en.json`](examples/03-complete-operations-en.json) — vollständiger englischer Betriebsflow;
- [`04-kompletter-betrieb-de.json`](examples/04-kompletter-betrieb-de.json) — gleichwertiger deutscher Flow;
- [`07-safe-change-pipeline.json`](examples/07-safe-change-pipeline.json) — Backup, Restore-Vorschau, Snapshot und Drift;
- [`08-dashboard-safe-change-tls.json`](examples/08-dashboard-safe-change-tls.json) — FlowFuse Dashboard, Safe Change und optionale TLS-Flottenoperationen.
- [`12-mqtt-standardization-1.1.0.json`](examples/12-mqtt-standardization-1.1.0.json) — Anleitung zur MQTT-Verwaltung (nur Dokumentation; siehe [MQTT-Anleitung](docs/MQTT-1.1.0.de.md)).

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

Der vollständige rechtliche und betriebliche Disclaimer ist außerdem auf [Deutsch](docs/DISCLAIMER.de.md) und [Englisch](docs/DISCLAIMER.md) verfügbar.

Weitere Grenzen:

- Trendbeobachtungen sind keine garantierten Ausfallvorhersagen.
- Das Projekt ersetzt weder Herstellerschutz, Rauchmelder, fachgerechte Elektroinstallation und Prüfung noch beaufsichtigte Wartung.
- Automatische Temperaturabschaltung bleibt aus, solange sie nicht durch Richtlinienmodus und exakte Gerätepolicy aktiviert wird. Ausgänge werden niemals automatisch wieder eingeschaltet.
- Konfigurations-Restore bleibt eine Vorschau und ist kein Firmware-Rollback.
- Hardware- und Firmwarefähigkeiten unterscheiden sich. Fehlende Nachweise führen zu einem sicheren Abbruch.

## Dokumentationsübersicht

- [Dashboard-Beispiel 08 – Rundgang mit Screenshots](docs/DASHBOARD-1.1.0.de.md) · [English](docs/DASHBOARD-1.1.0.md)
- [Release Notes 1.1.0](docs/releases/RELEASE-NOTES-1.1.0.de.md) · [English](docs/releases/RELEASE-NOTES-1.1.0.md)
- [Beispielanleitung](examples/README.de.md) · [English](examples/README.md)
- [Kategorienverwaltung](docs/CATEGORY-MANAGEMENT.de.md) · [English](docs/CATEGORY-MANAGEMENT.md)
- [Message API – Deutsch](docs/MESSAGE-API.de.md) · [English](docs/MESSAGE-API.md)
- [Optionale eigene CA](docs/OPTIONAL-CUSTOM-CA.de.md) · [English](docs/OPTIONAL-CUSTOM-CA.md)
- [Release-Ablauf](RELEASE.md)
- [Release Notes 1.0.7](docs/releases/RELEASE-NOTES-1.0.7.de.md) · [English](docs/releases/RELEASE-NOTES-1.0.7.md)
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


## Optionale Etagen und aktualisiertes Dashboard (eingeführt in 1.0.7)

Der Editor **Kategorien & Geräte** speichert `floor` innerhalb der vorhandenen, nach stabiler Geräte-ID geschlüsselten `deviceSettings` – zusätzlich zu `displayName` und `room`. Die drei Angaben sind reine lokale Anzeigedaten und werden niemals auf dem Shelly geändert. Die Etage ist optional (maximal 80 Zeichen). Das frei beschreibbare Auswahlfeld schlägt `KG`, `EG`, `OG`, `DG`, `Sonstige` und bereits verwendete eigene Werte vor. Eine separate Etagenverwaltung gibt es nicht. Gleichnamige Räume auf verschiedenen Etagen sind möglich. Ohne Etage wird *Nicht zugeordnet* angezeigt. Ältere Konfigurationen ohne `floor` bekommen eine leere Etage; vorhandene Räume, Kategorien, Namen, IDs, Zugangsdaten und IPs bleiben erhalten. Das Löschen einer Etage entfernt nur die Etagenzuordnung, nicht den Raum oder Gerätenamen.

Der vollständige importierbare FlowFuse-Dashboard-2-Flow `examples/08-dashboard-safe-change-tls.json` verwendet `displayName`, `room`, `floor`, `categoryName` sowie den unveränderten Gerätewert `name`. TLS, Safe-Change, Firmware, Backups/Restore-Planung, Leistungswerte, Health und Findings mit bestehenden Schutzmechanismen bleiben erhalten. Die Suche berücksichtigt Anzeigename, Geräteoriginalname, Etage, Raum, Modell, Kategorie und IP. Unabhängige Filter stehen für Etage, Raum, Kategorie und Status bereit; Sortierung nach Anzeigename, Etage, Raum, Gerätekategorie, Status oder numerischer IP; Gruppierung nach Etage oder nach Etage+Raum (zwei Bäder auf verschiedenen Etagen bleiben getrennt). Typ-, Generation-, Firmware- und weitere vorhandene Bedienelemente bleiben. Ohne Zuordnung kann ebenfalls gefiltert werden. Die Geräteauswahl in Config, Monitor und Maintenance zeigt bei Belegung `Etage: ...`, danach `Raum: ...`; die tatsächliche Auswahl verwendet weiter die unveränderte ID.

Vor einem Import den bisherigen Dashboard-Tab **exportieren und deaktivieren**; alte und neue Kopie nicht gleichzeitig betreiben. In der importierten Node `Shelly HTTP (authenticated)` die vorhandene Shelly-Admin-Konfiguration auswählen; der Flow enthält keine Zugangsdaten. Deployen, einen lesenden Inventarscan ausführen und die Zuordnungen prüfen. Node-RED und FlowFuse Dashboard müssen bereits installiert sein; das Beispiel deklariert `@flowfuse/node-red-dashboard` in `global-config`. Im Releasepaket liegen ein installierbares npm-TGZ und Quell-/Release-ZIPs. Bereits veröffentlichte npm-Versionen nicht überschreiben. Für jedes neue Release `npm run release:build` mit Status-, Secret-/Privacy-Prüfung für Quelle, npm-Paket und Distributionsarchive ausführen.

## 1.0.7: Kritischer Schalterschutz je Kategorie

Die Checkbox **Als kritisch markieren** in der gemeinsamen Shelly Admin Config-Node ist unabhängig vom Kategorienamen. Sie zeigt das Crit-Schutzschild und fordert beim Schalten eine zweite Bestätigung – auch serverseitig. Beim Upgrade behält die ursprüngliche ID `critical` den Schutz, selbst wenn die Kategorie umbenannt wurde. Eine neu angelegte Kategorie namens „Critical“ ist nicht automatisch geschützt. Im vorhandenen Dashboard den aktualisierten Flow `08-dashboard-safe-change-tls.json` kontrolliert ersetzen, nicht parallel importiert aktivieren. Die Shelly-Hardware wird dabei nicht umbenannt oder verändert.

Der 1.0.7-Kategorieneditor enthält eine zentrale Auswahl, kategorienbezogene Policy-Überschrift, getrennte Verwaltungsfunktionen und eine nur bei Bedarf sichtbare Geräteübertragung. Das bestehende Datenformat bleibt erhalten; Critical ist ein boolesches Flag je Kategorie.

1.0.8 ergänzt den eigenen **Security**-Reiter mit Authentication overview, Password management und Execution & verification sowie die lesende Aktion `auth-verify`. Die [Nachrichten-API](docs/DEVICE-AUTH-MESSAGE-API-1.0.8.de.md) unterstützt dieselben sechs Aktionen; Bestätigungen sind serverseitig obligatorisch.

Für die lokale Geräteauthentifizierung sind in der geprüften offiziellen Shelly-Gen1-/Gen2+-API keine allgemein gültigen Passwortgrenzen belegt. Shelly Admin 1.0.8 verwendet daher eine konservative Betreiber-Kompatibilitätsrichtlinie mit lokalisierten Qualitätshinweisen; siehe [Passwortregeln](docs/DEVICE-AUTH-PASSWORD-POLICY-1.0.8.de.md).
