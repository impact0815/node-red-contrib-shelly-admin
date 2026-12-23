- `10-device-auth-audit-1.0.8.json`: sicherer Geräte-Authentifizierungs-Audit ohne Passwort im Flow. Details: `docs/DEVICE-AUTH-1.0.8.de.md`.

# Importierbare Beispiele

[English (Standard)](README.md) · **Deutsch**

Jede JSON-Datei ist ein vollständiger Node-RED-Flow. Zuerst **ein** Beispiel importieren und seine Ausgaben verstehen; erst danach das nächste ergänzen. Mehrere vollständige Flows gleichzeitig können doppelte Config-Nodes, Zeitpläne, Dashboard-Seiten und Link-Nodes erzeugen.

## Vor jedem Import

1. Node-RED-Benutzerverzeichnis oder Docker-`/data` sichern.
2. Einen `localfilesystem`-Context-Store in `settings.js` konfigurieren und Node-RED neu starten.
3. Netzwerkzugriff des Node-RED-Hosts auf die Shelly-Geräte prüfen.
4. Das exakte autorisierte Zielnetz festlegen, z. B. `192.0.2.0/24`.
5. Beim Kennenlernen alle echten Wartungsaktionen deaktiviert lassen.

Importpfad: **Menü → Importieren → JSON-Datei auswählen → Importieren**. Vor **Deployen** jede importierte Config-Node öffnen.

## Welcher Flow passt?

| Flow | Verwenden, wenn… | Verändert Geräte? |
|---|---|---|
| `00-first-time-user.json` | dies die erste Installation ist | Nein, mit den nummerierten Standardschritten |
| `01-discovery-monitor.json` | ein kompakter lesender Scanner/Monitor gesucht wird | Nein |
| `02-safe-maintenance.json` | Discovery verstanden ist und abgesicherte Wartung benötigt wird | Erst nach bewusster Dry-run-/Bestätigungsänderung |
| `03-complete-operations-en.json` | der vollständige englische Betriebsflow gewünscht ist | Einige Pfade können; echte Pfade sind gesperrt |
| `04-kompletter-betrieb-de.json` | der gleichwertige deutsche Betriebsflow gewünscht ist | Einige Pfade können; echte Pfade sind gesperrt |
| `05-notify-routing.json` | nur Observations mit `notify === true` weitergeleitet werden sollen | Nein |
| `06-fleet-dashboard-flowfuse.json` | das **einfache** eigenständige Flotten-Dashboard genügt (ohne Backup- & Konfigurationszentrale, ohne TLS-Verwaltung, ohne Quittier-Schaltflächen – dafür 08 verwenden) | Schalt-/Wartungsaktionen können Geräte ändern |
| `07-safe-change-pipeline.json` | Backup, Restore-Vorschau, Snapshots und Drift benötigt werden | Backup kann rebooten; Restore bleibt Vorschau |
| `08-dashboard-safe-change-tls.json` | das vollständige Dashboard (ab 1.1.0 mit Übersicht **Gespeicherte Sicherungen**) mit authentifizierten Kanalabfragen, detaillierter TLS-Diagnose, Safe Change, optionaler Zertifikatsvorbereitung/-deployment und korrigierten Alert-Lebenszyklen gewünscht ist | Ja, aber Schalten, Ausstellung und reale Pfade verlangen ausdrückliche Schranken |
| `09-category-management-1.0.7.json` | ein kommentiertes, nur lesendes Beispiel für das 1.0.7-Kategorienmodell und die reine Einstellungskopie gewünscht ist | Nein |
| `10-device-auth-audit-1.1.0.json` | eine lesende Prüfung der Geräteauthentifizierung und die abgesicherten Security-Aktionen per Nachricht gewünscht sind | Nur `auth-audit`/`auth-verify` sind lesend; Änderungen brauchen Bestätigung |
| `11-security-message-api-1.1.0.json` | die geheimnisfreie Nachrichten-API für Security-Aktionen benötigt wird | Standardmäßig Dry Run; echte Aktionen brauchen Bestätigung |
| `12-mqtt-standardization-1.1.0.json` | die kommentierte MQTT-Verwaltung als Anleitung gewünscht ist (deaktiviert, nur Dokumentation) | Nein – MQTT wird im Konfigurationsknoten bedient; siehe [MQTT-Anleitung](../docs/MQTT-1.1.0.de.md) |

Das 1.0.7-Dashboard ersetzt die generische HTTP-Request-Node durch **Shelly HTTP (authentifiziert)**. Bei genau einer deployten `shelly-admin-config` wird diese automatisch verwendet; bei mehreren Konfigurationen vor dem Deployen in der Request-Node die gewünschte Config auswählen.

Das 1.0.7-Dashboard erzeugt außerdem den Geräte-Weblink konservativ: HTTPS wird nur bei aktuell verifiziertem TLS-Zustand und einem zum Zertifikats-SAN passenden DNS-Namen oder einer passenden IP verwendet; alle anderen Fälle nutzen die Inventory-IP über HTTP.

Die 1.0.7-Beispiele korrigieren außerdem den dauerhaft gespeicherten Dashboard-Alert-Cache. Aktive Observations mit `opened`, `updated` und `present` bleiben erhalten; `cleared` und `suppressed` entfernen den aktiven Hinweis. Ein veralteter `availability`-Alert wird nur nach einem fehlerfreien, strukturell vollständigen `shelly-admin.monitor-result/2`-Snapshot entfernt, der genau dieses Gerät ausdrücklich als erreichbar bestätigt. Ein normaler Poll darf dabei `processed: 0` und `total: 0` melden; die Vollständigkeit ergibt sich dann aus der kompletten `devices`-Liste und konsistenten Summary-Zählern für `devices`, `reachable` und `unreachable`. Geräte, die in diesem Snapshot fehlen, bleiben gespeichert: Ein Reservegerät oder vorübergehend entfernter Shelly wird weder gelöscht noch stillschweigend online gesetzt.

Beide Dashboard-Beispiele bevorzugen den optionalen, nur in Node-RED gespeicherten `displayName` und erhalten gleichzeitig den vom Shelly gemeldeten `name`. Sie zeigen `room`, beziehen lokale Namen, Räume und Kategorienamen in die Suche ein und ergänzen **Raum** als Kachelgruppierung. Diese Felder in der gemeinsamen Config-Node unter **Kategorien & Geräte** setzen, deployen und danach das Dashboard aktualisieren.

### Beispiel zur Kategorienverwaltung

`09-category-management-1.0.7.json` enthält eine gemeinsame Config-Node mit den vier stabilen migrierten IDs sowie einer synthetischen Kategorie **Outdoor devices**. Deren Richtlinienwerte demonstrieren eine reine Einstellungskopie von **Poor connection**. Das Beispiel enthält bewusst weder Zugangsdaten noch Gerätezuordnungen. Die Discovery-Node öffnen, deren gemeinsame Konfiguration bearbeiten und danach **Kategorien & Geräte → Kategoriekonfiguration** wählen. Vor dem Speichern oder Löschen einer Kategorie die drei Kommentar-Nodes lesen.

## Erster erfolgreicher Lauf

### Schritt 1 — `00-first-time-user.json` importieren

In der Shelly-Admin-Config-Node setzen:

- **Targets:** `192.0.2.0/24` durch autorisiertes Netz ersetzen;
- **Context store:** dateibasierten Store auswählen;
- **Zugangsdaten:** nur Credential-Felder verwenden, nie Function-/Inject-Nodes;
- **Firmware-Richtlinie:** Stable-only beibehalten;
- **Geplante Neustarts:** deaktiviert lassen.

Deployen und die nummerierten Inject-Nodes verwenden:

1. **Vollscan** — erwartete Ausgabe ist ein Inventar mit gefundenen Geräten.
2. **Einmal überwachen** — erwartete Ausgabe ist aktueller Zustand; fehlende Messwerte erscheinen als nicht verfügbar, nicht als Null.
3. **Firmware prüfen** — erwartete Ausgabe zeigt Verfügbarkeit, installiert aber nichts.

Erscheint kein Gerät, Zielbereich, Routing/Firewall, lokale API und Zugangsdaten prüfen. Discovery arbeitet lokal und nutzt die Shelly Cloud nicht.

### Schritt 2 — Fehler vor dem Fortfahren prüfen

Mitgelieferte Debug-Nodes öffnen beziehungsweise verbinden. Authentifizierungs-, Timeout- und Erreichbarkeitsfehler zuerst beheben. Nicht durch größere Scanbereiche oder `allowAll:true` umgehen.

### Schritt 3 — sichere Änderungen ergänzen

`07-safe-change-pipeline.json` erst importieren, wenn der lesende Flow funktioniert:

1. Exakte gefundene Geräte-ID in das Beispiel kopieren.
2. Zuerst Backup-Plan ausführen.
3. `dryRun:true` beibehalten, bis der Plan stimmt.
4. Echtes Backup nutzt `dryRun:false` und `confirm:true`; es kann das Gerät neu starten.
5. Zurückgegebene `backup.id` in die Restore-Vorschau kopieren. `restore-plan` lädt kein Archiv hoch.

## Dashboard-1.0.7-Anleitung

### Voraussetzung

FlowFuse Dashboard 2.0 im Node-RED-Benutzerverzeichnis installieren:

```bash
cd ~/.node-red
npm install @flowfuse/node-red-dashboard
```

Node-RED vor dem Dashboard-Import neu starten.

### Umstieg von Beispiel 06

Beispiel 06 und 08 verwenden dieselben Node-Namen, Link-Nodes und Flow-Context-Schlüssel (`shellyDash`); 08 enthält den vollständigen Funktionsumfang von 06. Bereits gesammelte Gerätedaten bleiben beim Umstieg erhalten.

1. Den aktuellen Dashboard-Tab als Sicherung exportieren (**Exportieren → Aktueller Flow**).
2. Eigene Ergänzungen im Tab notieren (zusätzliche Nodes oder geänderte Functions); **Ersetzen** überschreibt Beispiel-Nodes, selbst hinzugefügte Nodes bleiben erhalten.
3. `08-dashboard-safe-change-tls.json` importieren. Meldet Node-RED vorhandene Nodes, nur bei übereinstimmenden Node-IDs **Ersetzen** wählen; andernfalls den alten 06-Tab vorher löschen, damit nie zwei Dashboards parallel laufen.
4. Die Link-Nodes wie unten beschrieben verbinden, einschließlich `Befehl an Monitor` (Quittierungen) und `Befehl an Maintenance` (Sicherungsübersicht), und deployen.
5. Prüfen, dass die Karte **Backup- & Konfigurationszentrale** erscheint und *Gespeicherte Sicherungen* geladen wird.

### `08-dashboard-safe-change-tls.json` importieren und verbinden

Das Beispiel enthält Dashboard-Seiten und benannte Link-Nodes. Vorhandene Shelly-Admin-Ausgänge so verbinden:

| Quellausgang | Dashboard-Link-Node |
|---|---|
| Discovery-Inventar | `Dashboard Inventar` |
| Discovery-Ereignisse | `Dashboard Ereignisse` |
| Monitor-Health | `Dashboard Health` |
| Monitor-Hinweise | `Dashboard Hinweise` |
| Maintenance-Fortschritt | `Dashboard Wartung Fortschritt` |
| Maintenance-Ergebnis | `Dashboard Wartung Ergebnis` |
| Strukturierte Fehlerpfade | `Dashboard Fehler` |

Dashboard-Befehlsausgänge mit den passenden deployten Nodes verbinden:

- `Befehl an Discovery` → Discovery-Eingang;
- `Befehl an Monitor` → Monitor-Eingang;
- `Befehl an Maintenance` → Maintenance-Eingang.

Die vorhandene gemeinsame Config-Node nicht ersetzen. ID und alle `admin`-Referenzen erhalten.

**Bestehendes Dashboard aktualisieren:** Neue Datei importieren und bei vorhandenen Nodes **Ersetzen** wählen. Node-IDs und Link-Namen bleiben zwischen den Versionen gleich, daher bleiben die Link-Verbindungen oben erhalten – nur neu hinzugekommene Link-Nodes müssten verbunden werden (in 1.1.0 keine).

**Automatische TLS-Prüfung (1.1.0):** Inject *TLS-Status prüfen (Start + täglich 03:30)* startet den nur lesenden TLS-Check 2 Minuten nach dem Start und täglich um 03:30. Läuft gerade eine andere Wartung, wird er abgewiesen und beim nächsten Termin nachgeholt.

Screenshots aller Karten: [Dashboard-Beispiel 08 – Rundgang](../docs/DASHBOARD-1.1.0.de.md).

### Übersicht „Gespeicherte Sicherungen“ (ab 1.1.0)

Die Karte zeigt, welche Geräte eine aktuelle, veraltete oder noch keine Sicherung haben, und listet die Sicherungen des gewählten Geräts – auch aus Dateien übernommene. Sie nutzt die nur lesende Maintenance-Aktion `backup-list` und braucht **keine Freischaltung**.

- Geladen wird beim Start (Inject *Sicherungsübersicht laden (Start + alle 15 min)*), alle 15 Minuten, direkt nach einem echten Backup und über **Aktualisieren**.
- Bleibt die Karte bei „Noch keine Übersicht geladen“, ist `Befehl an Maintenance` nicht mit einer Maintenance-Node ab 1.1.0 verbunden.
- Herunterladen, Schlüssel-Export und Übernahme von Sicherungsdateien sind bewusst **nicht** im Dashboard, sondern im Node-RED-Editor (Shelly-Admin-Konfiguration → Reiter **Sicherungen**), weil dort die Node-RED-Anmeldung schützt. Anleitung: [Sicherungen außer Haus](../docs/BACKUP-OFFLINE-1.1.0.de.md).

### Bedeutung der HTTPS-Labels

Gerätekacheln und Übersicht verwenden den letzten gespeicherten Safe-Change-/TLS-Nachweis:

- **HTTPS verifiziert** — letzte Evidenz hat CA, SAN, Fingerprint und Identität bestanden;
- **HTTPS nicht verifiziert** — fähig/geprüft, aber kein vollständig verifiziertes Ergebnis;
- **HTTPS nicht unterstützt** — Capability-Evidenz schließt Deployment aus;
- **HTTPS Fehler** — DNS-Gate, Deployment oder Prüfung ist fehlgeschlagen;
- **HTTPS ungeprüft** — noch kein TLS-Ergebnis gespeichert.

Kachel öffnen, um Ablaufdatum, CA-Vertrauen, SANs, Fingerprint, Capability-Grund, fehlende RPC-Methoden, Inventory-/Gerätename, technische ID, Generation, Firmware, Inventory-IP, erzeugten DNS-Namen, aufgelöste DNS-Adressen, exakten Reason-Code, Erklärung und nächste Aktion zu sehen. Flottenzähler sind anklickbare Filter, die betroffene Geräte sofort auflisten; DNS-Mismatch-Zeilen vergleichen ausdrücklich DNS-IP und Inventory-IP.

Nach Import eines neueren Dashboard-Flows ältere importierte Dashboard-Nodes/-Seiten entfernen oder deaktivieren, damit keine doppelten UIs entstehen. Ein npm-Update kann einen bereits importierten Flow nicht verändern.

## Optionale eigene CA und TLS-Operationen

Für normalen HTTP-Betrieb ist keine CA nötig. Zertifikatsautomation deaktiviert lassen, solange keine privaten HTTPS-Zertifikate gewünscht sind.

Für die optionale Einrichtung [Optionale eigene CA](../docs/OPTIONAL-CUSTOM-CA.de.md) ([English](../docs/OPTIONAL-CUSTOM-CA.md)) befolgen. Vor einer Flottenoperation einen lesenden Canary-Plan und ein beaufsichtigtes Canary-Deployment abschließen.

Lesender Flottencheck:

```json
{"action":"tls-plan","allowAll":true,"dryRun":true,"failFast":false}
```

Bevorzugter erster Flottenrollout:

```json
{"action":"tls-deploy","allowAll":true,"deploymentMode":"missing-only","dryRun":false,"confirm":true,"failFast":false}
```

In 1.0.2 bereitet dieselbe Aktion bei Gen2+-Geräten ohne automatische Upload-RPCs ein Zertifikat für manuellen Upload vor. Gen1 und DNS-blockierte Geräte bleiben gesperrt. Reiner Vorbereitungsmodus:

```json
{"action":"tls-prepare","allowAll":true,"dryRun":false,"confirm":true,"failFast":false}
```

Die Vorbereitung ändert kein Gerät und verursacht keinen Reboot. Der private Schlüssel bleibt auf dem PKI-Host und muss mit dem dokumentierten Root-only-Helper bewusst exportiert werden.

`force` stellt für jedes geeignete Gerät neu aus und ist nur für eine geplante Rotation vorgesehen. Die Verarbeitung bleibt strikt sequenziell.

## Gemischte Zugangsdaten

Profil-Secrets im Credential-Feld der Config-Node speichern:

```json
{"garage":{"username":"admin","password":"secret","protocol":"https","tls":{"rejectUnauthorized":true}}}
```

Geräte-ID/IP im nicht geheimen Feld dem Profil zuordnen:

```json
{"shellyplus1pm-aabbcc":"garage","192.0.2.55":"garage"}
```

Echte Secrets nicht mit einem Flow exportieren.

## Sicherheitscheck vor echter Wartung

Vor Update, Neustart, Backup oder Zertifikatsdeployment:

- [ ] Exakte Geräte sind ausgewählt.
- [ ] Dry-run-/Plan-Ausgabe ist geprüft.
- [ ] Stabile Strom- und Netzwerkversorgung ist vorhanden.
- [ ] Aktuelle Node-RED- und Geräte-Backups existieren.
- [ ] Physisches Recovery-Verfahren ist bekannt.
- [ ] Wartungsfenster wird beaufsichtigt.
- [ ] `confirm:true` gilt nur für den beabsichtigten Lauf.
- [ ] Finales Ergebnis enthält jedes ausgewählte Gerät oder explizite `not-processed`-Einträge.

## Import-Probleme beheben

- **Unbekannte Dashboard-Node:** `@flowfuse/node-red-dashboard` installieren, Node-RED neu starten und erneut importieren.
- **Doppelte Config-Nodes:** die bereits referenzierte Node behalten und importierte Betriebsnodes darauf umstellen.
- **Inventar nach Neustart weg:** konfigurierten Datei-Context-Store auswählen.
- **Nur ein Gerät wird geändert:** Maintenance-Ergebnis/-Fortschritt prüfen und `allowAll:true`, Deployment-Modus sowie finale Geräteergebnisse kontrollieren.
- **HTTPS-Kachel bleibt ungeprüft:** lesenden TLS-Plan/Recheck ausführen; ein Paketupdate erzeugt keine TLS-Evidenz.
- **Kachel zeigt nicht unterstützt:** Firmware und exakt fehlende RPC-Methoden prüfen; die Generation allein reicht nicht.

## 1.0.7: Kritischer Schalterschutz je Kategorie

Die Checkbox **Als kritisch markieren** in der gemeinsamen Shelly Admin Config-Node ist unabhängig vom Kategorienamen. Sie zeigt das Crit-Schutzschild und fordert beim Schalten eine zweite Bestätigung – auch serverseitig. Beim Upgrade behält die ursprüngliche ID `critical` den Schutz, selbst wenn die Kategorie umbenannt wurde. Eine neu angelegte Kategorie namens „Critical“ ist nicht automatisch geschützt. Im vorhandenen Dashboard den aktualisierten Flow `08-dashboard-safe-change-tls.json` kontrolliert ersetzen, nicht parallel importiert aktivieren. Die Shelly-Hardware wird dabei nicht umbenannt oder verändert.

## Bedienung der Kategorienverwaltung

1. In der Config-Node unter **Kategorien & Geräte** per **Kategorie auswählen** eine Kategorie wählen.
2. Namen oder Critical-Checkbox anpassen; **Kategorierichtlinien: [Kategorie]** zeigt die gerade bearbeitete Policy.
3. Unter **Kategorien hinzufügen, sortieren oder löschen** einen Namen eingeben, **Allgemeine Standardwerte** oder eine bestehende Kategorie als Quelle wählen und hinzufügen. Die neue Kategorie wird sofort ausgewählt.
4. Die Auswahl mit **Nach oben / Nach unten** verschieben. Beim Löschen belegter Kategorien erscheint erst dann die Geräteübertragung; Ziel wählen und bestätigen.
5. Speichern und Deploy. Das aktualisierte Dashboard zeigt das Crit-Symbol und fordert vor dem Schalten die zweite Bestätigung. IDs, Etagen, Räume und Namen bleiben erhalten.
