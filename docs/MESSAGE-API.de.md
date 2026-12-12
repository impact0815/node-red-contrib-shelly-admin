# Message- und Action-API — 0.6.1

Die Runtime akzeptiert Befehle am Node-Eingang (`msg.action`) und über Start-/Abbrechen-Schaltflächen im Editor-Dialog der deployten Node. Beide Wege verwenden denselben Action-Dispatcher und erzeugen dieselben Outputs. Unbekannte Aktionen liefern `ERR_ACTION` und die unterstützten Aktionen.

## Einheitlicher Lifecycle

Jeder Lauf erhält eine eindeutige `runId`. Ergebnis- und Fortschrittsnachrichten enthalten:

```json
{
  "runId": "discovery-...",
  "operation": "discovery",
  "action": "scan",
  "state": "running",
  "phase": "scanning",
  "processed": 4,
  "total": 254,
  "unprocessed": 250,
  "lifecycle": {
    "schema": "shelly-admin.lifecycle/1",
    "state": "running",
    "startedAt": "...",
    "cancelRequestedAt": null,
    "completedAt": null
  }
}
```

Zustände: `started`, `running`, `cancel-requested`, `cancelled`, `completed`, `completed-with-issues`, `failed`. Phasen sind vorgangsspezifisch. `status` ist rein lesend. `cancel` ist idempotent und liefert ohne aktiven Lauf `accepted:false`, `state:"idle"`, `reason:"no-active-run"`.

Der Abbruch verwendet `AbortController` von der Node über Parallelisierung, HTTP-Requests, Firmwareprüfungen, Validierungsabfragen bis zu Staffelwartezeiten. Nach dem Abbruchstart wird keine neue Gerätearbeit begonnen. Abgeschlossene Geräteergebnisse bleiben erhalten und werden konsistent persistiert. Ein abgebrochener Vollscan setzt den Full-Scan-Abschlusszeitpunkt nicht. Ein bereits vom Gerät angenommenes Update/Reboot kann nicht zurückgerollt werden; das Endergebnis benennt Gerät und Abbruchpunkt.

Alle Outputs erhalten eingehende Message-Eigenschaften und ergänzen `topic`, `payload` sowie `shellyAdmin` mit Schema, Zeitstempel, `runId` und Zustand.

Jede gerätespezifische Observation bzw. jedes Geräte-Event enthält in 0.6.0:

```json
{
  "notify": true,
  "deviceClass": "critical",
  "device": {"id":"shellyplus1-aabbcc","name":"Küche","hostname":null,"ip":"192.0.2.20"}
}
```

`notify` ist bereits nach Geräte-Override → Geräteklasse → allgemeine Benachrichtigungseinstellung aufgelöst. Externe Benachrichtigungsflows filtern mit `item.notify === true`, statt die Policy erneut abzubilden. `deviceClass` ist `standard`, `critical`, `test` oder `poor-connection`. `device.name` ist der am Shelly konfigurierte Name (oder `null`); verständliche Texte verwenden danach Hostname/Geräte-ID und IP als Ersatz.

## Discovery-Node

| `msg.action` | Wirkung |
|---|---|
| `start`, `scan` | Scan mit `msg.mode` oder Editoreinstellung |
| `full` | Vollscan |
| `incremental` | bekannte Inventaradressen validieren |
| `cancel` | aktiven Discovery-Lauf abbrechen |
| `status` | aktiven Lauf lesen, ohne Arbeit zu starten |

Optional: `msg.mode` (`initial`, `incremental`, `full`), `msg.targets` (temporäre IP-/Bereich-/CIDR-Liste), `msg.allowScheduledFull`.

```json
{"action":"scan","mode":"full","targets":"192.0.2.0/24"}
```

Ausgänge: (1) vollständiges `shelly-admin.discovery-result/2`-Inventar, (2) Fortschritt, Lifecycle und Änderungen, (3) strukturierte Fehler. Ein abgebrochenes Ergebnis enthält `processed`, `total`, `unprocessed` und `cancelled:true`; noch nicht gestartete Ziele werden nicht fälschlich als offline markiert.

`devices` ist das persistente Inventar und wird durch einen Full-Scan bewusst nicht automatisch bereinigt. `foundDevices` ist die in diesem Lauf tatsächlich gefundene Teilmenge. `summary.foundThisScan`, `notFoundThisScan`, `inventoryNotScanned` sowie `lastScan.status` (`found|not-found|not-scanned`) je Gerät trennen aktuellen Nachweis und gespeicherten Zustand. `reachable` folgt dem letzten direkten Abruf; `confirmedOffline` bildet getrennt die konfigurierte Bestätigungsschwelle für Hinweise ab.

## Monitor-Node

| `msg.action` | Wirkung |
|---|---|
| `start`, `poll`, `check` | Inventar abfragen und Observations auswerten |
| `cancel` | laufende Requests/Analyse abbrechen |
| `status` | Lauf- und Intervallzustand lesen |
| `enable`, `disable` | periodischen Timer bis zum nächsten Deploy schalten |
| `refresh-device` | Alle Daten für `msg.device` direkt neu laden |
| `wait-device` | Auf Erreichbarkeit von `msg.device` bis zum Timeout warten |
| `remove-device` | `msg.device` entfernen; verlangt `msg.confirm:true` |

Einmallauf-Overrides: `msg.automationMode`, `msg.firmwarePolicy`, `msg.outputMode`.

Geplante Läufe überspringen Geräte mit deaktivierter effektiver Überwachung oder noch nicht fälligem Geräte-Polling-Intervall. Manuelle Starts beachten die Aktivierung, ignorieren aber die Fälligkeit. Offline wird erst nach der effektiven Zahl aufeinanderfolgender Fehler geöffnet. Frühere Fehler bleiben als strukturierte technische Fehler und persistierte Vorfallzähler erhalten. Recovery wird erst nach der effektiven Mindestdauer des bestätigten Offline-Zustands ausgegeben.

Ausgänge: (1) Health/Inventar/History in `shelly-admin.monitor-result/2`, (2) Alerts plus Fortschritt/Lifecycle, (3) strukturierte Fehler. Additiv liefern Health und Alerts `summaryText`, `summaryTextDe`, `humanSummary`, `findingsSummary` und gruppierte `cards`, ohne Observations zu ersetzen. Observation-Lifecycle: `opened`, `present`, `updated`, `cleared`, `suppressed`. Kategorien: Recovery, Firmware, Temperatursicherheit, Latenz-/Temperaturtrends, Neustarts, Ressourcen, elektrische Werte und Peer-/Netzkontext. Reguläre Null-/Ausphasen und übliche Aus-/Lastzyklen öffnen keine elektrische Anomalie; aktive Lastabweichungen brauchen genügend aktive Historie und dauerhafte Bestätigung, korrelierte Leistungs-/Ratenbefunde werden zusammengeführt. Bei Teilabbruch bleiben abgeschlossene Inventarergebnisse erhalten; eine flottenweite Anomalieauswertung auf unvollständigen Daten wird nicht durchgeführt.

### Editoransichten und Lese-API

Der normale Dialog der deployten Monitor-Node bietet die Tabs **Einstellungen**, **Aktuelle Befunde**, **Historie** und **Gerätedetails**. Ein Ergebnis-Tab lädt beim ersten Wechsel im aktuell geöffneten Dialog, nach erneutem Öffnen oder über seine sichtbare Aktualisieren-Schaltfläche. Es gibt kein periodisches Editor-Refresh. Jede Geräteansicht besitzt genau ein eigenes Dropdown direkt über den Details; seine Feldfolge entspricht der Sortierung (`Name · Typ · IP`, `Typ · Name · IP` oder `IP · Name · Typ`) und der führende Schlüssel ist fett; eine separate Button-Liste aller Geräte gibt es nicht. Das aktive Sortierfeld Typ/Name/IP ist fett, Ersatznamen bleiben grau/kursiv, lange Einträge nutzen Ellipsis/Tooltip. Bedienung: Pfeiltasten, Enter, Escape und Schließen per Außenklick. Das Modell-/Typ-Popover bleibt in seiner Breite innerhalb des Dialogs und bricht lange Bezeichnungen um, sodass Checkboxen und Auswahltexte lesbar bleiben. Manuelles Aktualisieren erhält Scrollposition, Geräteauswahl sowie persistente Sortierung und Modell-/Typ-Mehrfachfilter. Standard ist Name, IPv4 wird numerisch sortiert; Wartungsstatusfilter werden mit dem Typfilter kombiniert. Lade-, Request-Fehler- und Leerzustände sind sichtbar.

Alle Ergebnisrouten verlangen `shelly-admin.read`, setzen `Cache-Control: no-store` und liefern ausschließlich freigegebene Felder ohne Zugangsdaten:

- `GET /shelly-admin/nodes/:id/findings` – aktuelle Karten, gruppiert in `firmware`, `temperature`, `recovery`, `trends`, `resources` und `electrical`; das bestehende Aggregat `anomalies` bleibt kompatibel verfügbar.
- `GET /shelly-admin/nodes/:id/history?limit=50` – neueste zuerst angezeigte, menschenlesbare Einträge für `opened`, `updated`, `present`, `cleared` und Recovery. Der Server begrenzt den Wert auf 1–200 und liefert keine Rohmesswerte.
- `GET /shelly-admin/nodes/:id/devices` – Inventarauswahl plus sichere Details aller inventarisierten Geräte: konfigurierter Name und Fallback-Metadaten, Modell, Generation, IP, Erreichbarkeit, Firmware, Temperatur, Latenz, Ressourcen, aktive Befunde, aufgelöste Fehler und kompakte Baselines aus der gespeicherten Historie. Die Geräteauswahl erfolgt anschließend lokal ohne weiteren Request.

Mutationen in Gerätedetails verwenden `POST /shelly-admin/nodes/:id/action` mit `shelly-admin.write`:

- `{"action":"refresh-device","device":"<id>"}` – frischer Direktabruf mit vollständigem Detail-Snapshot;
- `{"action":"wait-device","device":"<id>","timeoutMs":60000}` – begrenztes Retry/Warten;
- `{"action":"remove-device","device":"<id>","confirm":true}` – Inventar sowie Betriebshistorie/-zustand entfernen. Klassen-/Override-Konfiguration bleibt für sichere Wiedererkennung erhalten.

Während Discovery, Monitor oder Wartung aktiv ist, liefern diese Aktionen `ERR_BUSY`. Ein fehlgeschlagenes Neuladen speichert direkte Nichterreichbarkeit; der Editor bietet Erneut versuchen, Retry/Warten und Entfernen.

Karten enthalten Schweregrad, verständlichen Titel und Erklärung, Gerät/Modell, IP, aktuellen Wert, Baseline/Ziel, Lifecycle und Zeitpunkt. Fehlende Gerätemesswerte sind im JSON `null` und erscheinen als **Nicht verfügbar**, sodass ein echter Zahlenwert `0` unterscheidbar bleibt. Reine Beta-Informationen unter Stable-only sind Info statt Warnung.

Recovery-Beispiel:

```json
{"schema":"shelly-admin.observation/2","kind":"availability","category":"recovery","notify":true,"deviceClass":"standard","severity":"cleared","lifecycle":"cleared","observation":{"state":"online","resolvedError":{"code":"ETIMEDOUT"}}}
```

Temperatur-Beispiel:

```json
{"schema":"shelly-admin.observation/2","kind":"temperature","category":"temperatureSafety","notify":true,"deviceClass":"standard","severity":"warning","lifecycle":"opened","observation":{"temperatureC":72.5}}
```

Automatische Abschaltung erfordert weiterhin Monitor-Modus `actions` und eine exakte Geräterichtlinie `temperature.autoShutdown:true`. Automatisches Wiedereinschalten gibt es nicht.

## Maintenance-Node

| `msg.action` | Wirkung |
|---|---|
| `start` | konfigurierte Editoraktion ausführen |
| `check` | lesende Firmwareprüfung |
| `update` | Firmwareupdate-Workflow |
| `reboot` | Neustart plus Validierung |
| `backup` | Verschlüsseltes natives Backup planen/erstellen; echte Ausführung startet das Gerät neu |
| `restore-plan` | Kompatibilität/Risiken für `msg.backupRef` nur anzeigen, niemals wiederherstellen |
| `snapshot` | Kanonischen geheimnisbereinigten Gen2+-Konfigurations-Snapshot erfassen |
| `drift-check` | Snapshot erfassen, mit Baseline/Sollzustand vergleichen und Drift-Lifecycle aktualisieren |
| `set-baseline` | Letzten/gewählten Snapshot als Baseline planen oder übernehmen |
| `tls-plan` | Easy-RSA-/HTTPS-Capability, Broker, CA, Inventory-Namens-SAN, DNS-zu-Inventory-IP-Gate und Backup-Gate nur lesend planen |
| `tls-prepare` | Bestätigte Flottenausstellung für geeignete Gen2+-Geräte ohne Upload, Reboot oder Geräteänderung; private Keys bleiben auf dem PKI-Host |
| `tls-deploy` | Bestätigte sequenzielle Ausstellung/Upload/Reboot/Prüfung für uploadfähige Geräte; Flottenmodi bereiten bei fehlenden Upload-RPCs Material für manuellen Upload vor |
| `tls-renew` | Standardmäßig Erneuerung planen; echte Rotation mit `dryRun:false` und Bestätigung |
| `cancel` | Request, Validierung oder Staffelwartezeit abbrechen |
| `status` | aktiven Lauf lesen |

Auswahl und Sicherheit: `msg.devices` (exakte IDs/IPs/MACs), `msg.deviceClass` (`standard`, `critical`, `test`, `poor-connection`) als klassenweiter Selektor, `msg.allowAll:true`, `msg.dryRun`, für echte Updates/Reboots/Backups/TLS-Vorbereitung/-Deployments zwingend `msg.confirm:true`, `msg.firmwarePolicy`, `msg.condition` sowie die dokumentierten Zeitlimits/Staffelwerte. Backup-/Konfigurationsfelder: `msg.encrypt` (Standard true), `msg.backupRef`, `msg.snapshotId`, `msg.setBaseline`. Für TLS darf `msg.certificate` `dnsName`, `dnsSuffix`, `includeIpSan`, `validDays` und `renewBeforeDays` für genau diese Operation überschreiben. Ohne `dnsName` wird der Inventory-/Gerätename normalisiert; bei leerem, unbrauchbarem oder kollidierendem Namen greift stabil `shelly-<geräte-id>`. Der DNS-SAN muss auf die aktuelle Inventory-IP auflösen, sonst brechen Planung, Vorbereitung und Deployment sicher ab. Private Schlüssel werden nie als Eingabe oder Ausgabe akzeptiert.

`msg.deploymentMode` steuert `tls-deploy`: `selected` (Standard), `missing-only` (bereits verifiziertes HTTPS überspringen) oder `force` (unabhängig vom Ist-Zustand neu ausstellen). Flottenmodi verlangen `allowAll:true` und `confirm:true`. Nicht uploadfähige Gen2+-Geräte mit bestandenem Vorbereitungs-Gate liefern `prepared-manual-upload`; Gen1 und DNS-Fehler bleiben blockiert. Nach erfolgreichem Deployment enthalten `response.recheck` und `response.tlsStatus` die erneute lesende TLS-Prüfung.

Bei TLS-Flottenläufen überschreibt ein ausdrücklich in der Message gesetztes `failFast:false` die Editor-Einstellung. Wiederholbare Gerätefehler werden gespeichert; spätere Geräte laufen weiterhin sequenziell. `outcome` unterscheidet `already-secure`, `prepared-manual-upload`, `unsupported`, `dns-gate-failed`, `updated`, `preparation-failed`, `deployment-failed`, `verification-failed` und `not-processed`. `results` enthält für jedes ausgewählte Gerät einen Eintrag; noch nicht gestartete Platzhalter erhöhen `summary.processed` nicht. Summary, Completion und Lifecycle liefern zusätzlich `prepared` und `manualUploadRequired`. Completed umfasst alle verarbeiteten, nicht fehlgeschlagenen Endzustände; es gilt `selected = completed + failed + unprocessed`.

Die automatische TLS-Upload-Fähigkeit arbeitet fail-closed. Gen1 ist nicht unterstützt und kann nicht vorbereitet werden. Bekannte Gen2/Plus-Firmware unter 2.0.0 erhält `firmware-below-2.0.0`; fehlende Upload-RPCs ergeben `methods-not-advertised`. `certificatePreparationSupported` kennzeichnet Gen2+ getrennt. Vorbereitung verlangt weiterhin aktivierte Automation, Erreichbarkeit/Identität, Broker/CA und DNS-Gate, jedoch nicht das Deployment-Backup-Gate.

```json
{"action":"tls-deploy","allowAll":true,"deploymentMode":"missing-only","dryRun":false,"confirm":true,"failFast":false}
```

```json
{"action":"tls-deploy","allowAll":true,"deploymentMode":"force","dryRun":false,"confirm":true,"failFast":false}
```

```json
{"action":"tls-prepare","allowAll":true,"dryRun":false,"confirm":true,"failFast":false}
```

```json
{"action":"check","allowAll":true,"firmwarePolicy":"stable"}
```

Klassenweite Prüfung:

```json
{"action":"check","deviceClass":"poor-connection","firmwarePolicy":"stable"}
```

```json
{"action":"update","devices":["shellyplus1pm-aabbccddeeff"],"dryRun":true,"firmwarePolicy":"stable"}
```

```json
{"action":"update","devices":["shellyplus1pm-aabbccddeeff"],"dryRun":false,"confirm":true,"firmwarePolicy":"stable"}
```

Ausgänge: (1) Abschluss, Geräteergebnisse, Firmwarebewertung, Validierung, Recovery, Completion und Lifecycle, (2) Start-, Geräte-, Warte-, Abbruch- und Abschlussfortschritt, (3) strukturierte Fehler mit effektiven Zeitlimits. Firmwareprüfungen laufen nach Gerätefehlern weiter. Bei `update` werden zuerst alle ausgewählten Geräte geprüft. Ergebnis und Fortschritt trennen `checked`, `eligible`, `skipped`, `updated`, `failed` und `timeouts`; nicht berechtigte Geräte erhalten `no-policy-eligible-update`. Nur policy-berechtigte Kandidaten durchlaufen seriell Update, Staffelung, Neustart und Validierung; `processed/total` der Updatephase bezieht sich nur auf diese Kandidaten. Der Dry-run liefert `plannedUpdates` mit Gerät, Kanal und Zielversion und führt keine Änderung oder Wartezeit aus. Stable-only verwirft Beta-only-Angebote. `completion.checkedDevices`, `availableUpdates`, `timeouts`, `errors`, `unprocessed` und `termination` machen das Ende prüfbar.

OTA-Ergebnisse enthalten `response.reconciliation` mit `succeeded`, `failed-old-version`, `indeterminate` oder `timed-out`. Maßgeblich sind Zielversion, tatsächlich installierte Version und Wiederverbindungsnachweis.

```json
{"action":"backup","devices":["shellyplus1pm-aabbccddeeff"],"dryRun":false,"confirm":true,"encrypt":true}
```

```json
{"action":"restore-plan","devices":["shellyplus1pm-aabbccddeeff"],"backupRef":"<backup-id>"}
```

Native Backups erkennen die Fähigkeiten aus der Methodenliste, starten explizit neu, laden alle Chunks, prüfen SHA-256 und speichern Archiv/Schlüssel getrennt. `restore-plan` ist rein lesend und meldet Modell/App, Schlüssel, Netzwerk-/Authentifizierungsrisiken, Zähler und `firmwareRollback:false`. Konfigurationsdrift verwendet `kind:"configuration-drift"`, Kategorie `configuration` und `opened|present|updated|cleared`.

### Editoransichten und Lese-API

Der Dialog der deployten Wartungs-Node bietet **Einstellungen**, **Aktueller Status**, **Geräteübersicht** und **Historie**. In Einstellungen stehen Klassenauswahl und eigene Schaltflächen für klassenweite Prüfung, Aktualisierung und Neustart bereit. Sie verwenden denselben `deviceClass`-Pfad wie Messages; echte Klassenupdates/-neustarts verlangen weiterhin Non-Dry-Run-Bestätigung und laufen rollierend/seriell. Aktueller Status zeigt einen aktiven und den letzten abgeschlossenen Lauf. Die Geräteübersicht zeigt verständlich Identität, Erreichbarkeit, policy-bezogene Stable-/Beta-Verfügbarkeit und Berechtigung, letzte Prüfung/Aktualisierung/Erfolg/Fehlschlag, Fehler/Zeitüberschreitungen, Recovery nach Update sowie aktive/abgeschlossene Läufe. Filter sind Update verfügbar, Fehler, Offline, Erfolgreich aktualisiert und Übersprungen. Fehlende Werte erscheinen als **Nicht verfügbar**.

Es gilt dieselbe Regel für erstmaligen Tabwechsel, erneutes Öffnen und manuelles Aktualisieren; Statusfilter, Modell-/Typ-Mehrfachfilter, Dropdown-Sortierung, Geräteauswahl und Scrollposition bleiben nach Möglichkeit erhalten. Diese nicht cachebaren Routen verlangen `shelly-admin.read` und liefern nur freigegebene Betriebsfelder:

- `GET /shelly-admin/nodes/:id/maintenance/status`
- `GET /shelly-admin/nodes/:id/maintenance/devices`
- `GET /shelly-admin/nodes/:id/maintenance/history?limit=50`

## Config-Node

Die Config-Node hat keine Message-API. Sie verwaltet Credentials/Transport, autorisierte Scan-Ziele, Parallelität/Zeitlimits, Backup-Aufbewahrung, Sollzustand, Context-Persistenz, Historiengrenzen, Anomalieprofile/-kategorien, Temperaturschwellen, exakte Geräterichtlinien und die geordneten Gerätekategorien. Credentials und optionale CA-Daten verbleiben im Node-RED-Credential-Store. Operativer Zustand wird mit `node.context().get/set` gespeichert; Binärbackups liegen im separaten Dateisystem-Repository. Für Neustartbeständigkeit einen `localfilesystem`-Store verwenden.

Benannte Credential-Profile enthalten Benutzername, Passwort, `protocol` (`http|https|auto`), optional Port, TLS-Prüfung/CA/Fingerprint und Retry-Werte. Eine nicht geheime Zuordnung weist Geräte-ID, IP oder MAC einem Profil zu. Antworten nennen nur Profilnamen und Anzahl. Requests werden je Gerät serialisiert; Digest-Nonces werden mit Zähler wiederverwendet und `408`/`429`/ausgewählte `5xx` begrenzt wiederholt. TLS-Prüfung ist standardmäßig aktiv.

### Backup- und Snapshot-Konfiguration

Der Config-Editor zeigt für alle 0.6.x-Felder zu Transport, Credentials, Backup und Snapshots lokalisierte Inline-Hilfe mit Zweck, Standard, Einheit und Auswirkung. Ein leeres Backup-Verzeichnis wird zu `<Node-RED userDir>/shelly-admin/backups`. Die Aufbewahrung kombiniert das Limit je Gerät (Standard 10) mit dem Maximalalter (Standard 90 Tage); beim Bereinigen werden Archiv und getrennt gespeicherter Schlüssel gelöscht. Die Frische (Standard 30 Tage) wirkt nur auf den Status. Native Downloads verwenden standardmäßig 8192-Byte-Chunks und warten höchstens 120 Sekunden auf den Backup-Neustart.

Automatische Konfigurations-Snapshots sind standardmäßig für erreichbare Gen2+-Geräte aktiv, wenn kein Snapshot vorliegt oder sich die gemeldete Revision ändert. Das Repository behält standardmäßig 20 Snapshots je Gerät. Das Abschalten der Automatik löscht weder vorhandene Snapshots noch die explizite `snapshot`-Action. Sollzustands-JSON wird nach Geräte-ID, dann Geräteklasse, dann `default` aufgelöst; es dient nur zum Vergleich und wendet nie Konfiguration an.


### Dreistufige Geräte-Einstellungen und Kategorien (1.0.7)

Effektive Einstellungen werden als Geräte-Override → Kategorie → allgemein aufgelöst. Kategorien und Gerätezuordnungen sind reguläre Eigenschaften der Config-Node; Inventar und Historie verbleiben im Node-RED-Context. Das kompatible Feld `deviceClass` enthält die stabile Kategorie-ID. Fehlende 1.0.6-Kategoriemetadaten werden als `shelly-admin.device-categories/1` materialisiert, ohne Zuordnungen zu ändern. Der geschützte No-Store-Endpunkt `GET /shelly-admin/config/:id/device-settings` liefert `shelly-admin.device-settings/3` mit sicheren Inventarübersichten, geordneten Kategoriemetadaten, Vorgaben, Overrides, effektiven Werten, Herkunft sowie optionalen `displayName`- und `room`-Werten je Gerät.

Die vier stabilen Presets bleiben `standard`, `critical`, `test` und `poor-connection`. Bis zu zehn Kategorien lassen sich zentral benennen und sortieren. Neue Kategorien beginnen mit allgemeinen Standardwerten oder kopieren ausschließlich Richtlinieneinstellungen einer vorhandenen Kategorie. Config Geräte-Einstellungen zeigt Neustartaktivierung, Intervall, Sofort-/Wartungsfenster-Modus und Uhrzeit je Kategorie sowie zugeordnete Geräte mit `scheduledReboot.scheduledFor`. Das Löschen einer belegten Kategorie verlangt eine ausdrückliche Übertragung; Geräte-IDs und gerätespezifische Overrides bleiben unverändert.

`displayName` und `room` sind additive, nur in Node-RED gespeicherte Darstellungsmetadaten unter der stabilen Geräte-ID. Sie werden auf höchstens 80 Zeichen normalisiert und ersetzen niemals den vom Shelly gemeldeten `name`. Inventar-, Observation-/Findings- und Wartungsansichten geben die lokalen Werte aus und erhalten gleichzeitig Rohname und technische ID für kompatible Automatisierung und sichere Geräteauswahl.


### Uptime, Neustartstatus und effektiver Zeitplan

`GET /shelly-admin/config/:id/device-settings`, Monitor-Gerätedetails und Wartungs-Geräteübersicht liefern `currentUptimeSec`, `uptimeBeforeLastRebootSec`, `lastRebootAt`, `lastRebootDetectedAt`, `lastRebootType` (`planned|requested|unexpected`), `lastRebootReason` und `scheduledReboot.scheduledFor`. `scheduledReboot.settingOrigins` nennt für Aktivierung, Intervall, Modus und Uhrzeit jeweils `global`, `class` oder `device`. Fehlende Messwerte sind JSON-`null`.

Der Scheduler löst jedes Neustartfeld je Gerät auf. Ein Klassenwert überschreibt keinen unabhängigen Geräte-Override; Erben setzt nur das gewählte Feld zurück. Regelmäßige automatische Neustarts sind `planned`, explizite Wartungs-/Firmware-Anforderungen `requested`, Uptime-Abfälle ohne Marker `unexpected`. Neustart-Events und Uptime davor werden in der Gerätehistorie persistiert.

### Vertrag für reine Beta-Hinweise

Die allgemeine Config-Eigenschaft `showBetaFirmwareNotices` ist standardmäßig `false`. Dann bleibt Beta-only-Verfügbarkeit in Firmware-/Inventardaten erhalten, erzeugt aber keine Observation, Karte, keinen Statuszähler und keine Benachrichtigung. Bei `true` gibt die Runtime je Gerät und Beta-Version genau eine `firmware-update`-Observation mit Lifecycle `opened` aus; der persistierte Zustand unterdrückt Wiederholungen bis zu einer neuen Beta-Version. Stable-Update-Verhalten bleibt unverändert.

### Uptime-Felder bei Warning/Critical

Jede Warning-/Critical-Observation und jedes Temperatur-Event enthält:

```json
{
  "severity": "warning",
  "uptimeSec": 532800,
  "uptimeText": "Uptime: 6 days 4 h",
  "uptimeTextDe": "Uptime: 6 Tage 4 Std",
  "summaryText": "... Uptime: 6 days 4 h",
  "summaryTextDe": "... Uptime: 6 Tage 4 Std",
  "observation": { "uptimeSec": 532800 }
}
```

Befundkarten übernehmen die maschinenlesbaren und zweisprachigen Felder und ergänzen `summary`/`summaryDe`. Fehlt die Telemetrie, ist `uptimeSec` gleich `null` und der Text lautet `Uptime: not available` / `Uptime: nicht verfügbar`. Benachrichtigungsflows müssen weiterhin `notify === true` prüfen; `examples/05-notify-routing.json` zeigt `notificationText` mit Uptime.


## 1.0.8 lokale Geräteauthentifizierung (veröffentlicht mit 1.0.8)

Siehe [Security-Tab und vollständiger Nachrichtenvertrag](DEVICE-AUTH-MESSAGE-API-1.0.8.de.md). Sechs `auth-*`-Aktionen, Geräteauswahl, Standard-Probelauf, doppelte Entfernung-Bestätigung sowie redigierte Ergebnisse/Fortschritte/Fehler am bestehenden Maintenance-Node. Keine MQTT-Änderungen.
