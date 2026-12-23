# Upgrade auf 1.1.0

1.1.0 ist ein Minor-Release. Node-IDs, `admin`-Referenzen, Credentials, Kategorien, Geräteeinstellungen, Inventar und Dashboard-Konfiguration bleiben erhalten. **Das Upgrade verändert kein Gerät**; die MQTT-Verwaltung ist optional.

## Vor dem Upgrade

1. Node-RED-Flows exportieren (inklusive `shelly-admin-config`-Node und eines importierten Shelly-Dashboard-Tabs).
2. Laufende Wartung abschließen lassen; während des Upgrades keine Schreibaktionen starten.
3. Node-RED-Benutzerverzeichnis bzw. Docker-Volume `/data` sichern und die installierte Version für ein Zurückrollen notieren.

## Installation

Aus npm:

```bash
cd ~/.node-red
npm install --omit=dev --no-audit --no-fund @impact0815/node-red-contrib-shelly-admin@1.1.0
```

Aus der mitgelieferten Paketdatei:

```bash
cd ~/.node-red
npm install --omit=dev --no-audit --no-fund /pfad/zu/impact0815-node-red-contrib-shelly-admin-1.1.0.tgz
```

Docker (Node-RED-Benutzerverzeichnis `/data`):

```bash
docker cp impact0815-node-red-contrib-shelly-admin-1.1.0.tgz <container>:/tmp/
docker exec -w /data <container> npm install --omit=dev --no-audit --no-fund /tmp/impact0815-node-red-contrib-shelly-admin-1.1.0.tgz
```

Danach **Node-RED neu starten** (`docker restart <container>` bzw. über den Dienstmanager) und den Editor neu laden. Ohne Neustart arbeitet Node-RED weiter mit dem zuvor geladenen Modul.

Aktive Version prüfen: `npm ls @impact0815/node-red-contrib-shelly-admin` im Benutzerverzeichnis (Docker: `docker exec -w /data <container> npm ls @impact0815/node-red-contrib-shelly-admin`).

## Nach dem Upgrade

1. Prüfen, dass Node-RED ohne Modul- oder Credential-Fehler startet und die Monitor-Node läuft.
2. **MQTT (optional):** Konfigurationsknoten → *MQTT-Einstellungen* öffnen. Die Liste *Freigegebene Broker* ist leer; den eigenen Broker vor dem ersten Schreiben freigeben. Der [MQTT-Anleitung](MQTT-1.1.0.de.md) folgen und mit einem Gerät je Generation beginnen.
3. **Dashboard-Beispiel 08 (optional):** Für die Übersicht *Gespeicherte Sicherungen* und übersetzte Laufanzeigen `08-dashboard-safe-change-tls.json` importieren und für vorhandene Nodes **Ersetzen** wählen. Eigene Änderungen am bisherigen Dashboard-Tab vorher exportieren, denn **Ersetzen** überschreibt sie. Alte und neue Kopie nicht parallel betreiben. Danach prüfen, dass `Befehl an Maintenance` mit der Maintenance-Node und `Befehl an Monitor` mit der Monitor-Node verbunden ist (nötig für das Quittieren von Warnungen). Basiert das Dashboard auf Beispiel 06, fehlen Backup- und TLS-Verwaltung; siehe [Umstieg von Beispiel 06](../examples/README.de.md#umstieg-von-beispiel-06).
4. **Sicherungen außer Haus (empfohlen):** Konfigurationsknoten → Reiter *Sicherungen* öffnen, wichtige Sicherungen herunterladen und für verschlüsselte Sicherungen den Wiederherstellungsschlüssel exportieren. Siehe [Sicherungen außer Haus](BACKUP-OFFLINE-1.1.0.de.md).
5. **Firmware-Sammelmeldung:** Die Option *Firmware-Benachrichtigungen* steht standardmäßig auf *Einmal am Tag*; vorhandene Konfigurationsknoten nutzen diesen Standard ohne erneutes Deploy. Für die eine Sammelmeldung statt eines Hinweises je Gerät Beispiel 08 (oder 06) mit **Ersetzen** erneut importieren – geändert sind nur *Shelly-Modell aktualisieren*, *Dashboard-Modell erzeugen*, *Shelly Flotten-Dashboard* und *Backup & Konfigurationszentrale*; Node-IDs und Link-Verbindungen bleiben gleich. Benachrichtigungs-Flows, die `notify === true` weiterleiten, erhalten nun eine Firmware-Nachricht je Benachrichtigung statt einer je Gerät.

## Zurückrollen

Node-RED stoppen, gesichertes Benutzerverzeichnis bzw. `/data`-Volume wiederherstellen (oder die vorherige Paketversion installieren), Flow-Export wiederherstellen, Node-RED starten. Von der MQTT-Verwaltung auf Geräte geschriebene Einstellungen werden nicht automatisch zurückgesetzt; das Schreibergebnis enthält die vorherigen, nicht geheimen Werte.

# Historisch: Upgrade auf 1.0.9 (Dokumentations-/Release-Gate-Patch)

## Vor dem Upgrade

1. Aktuelle Node-RED-Flows exportieren, insbesondere die vorhandene `shelly-admin-config`-Node und einen importierten Shelly-Dashboard-Tab.
2. Schreibaktionen beenden und laufende Wartung abschließen lassen.
3. Node-RED-Benutzerverzeichnis oder Docker-Volume `/data` sichern.
4. Aktuelle Paketversion notieren und die Nutzbarkeit der Rückrollsicherung prüfen.

## Installation

npm-Paket (nach Veröffentlichung von 1.0.9):

```bash
cd ~/.node-red
npm install --omit=dev --no-audit --no-fund @impact0815/node-red-contrib-shelly-admin@1.0.9
```

Mitgeliefertes TGZ:

```bash
cd ~/.node-red
npm install --omit=dev --no-audit --no-fund /pfad/zu/impact0815-node-red-contrib-shelly-admin-1.0.9.tgz
```

Node-RED neu starten. Vorhandene `shelly-admin-config` und gespeicherte Zugangsdaten beibehalten; Node-IDs und Verknüpfungen nicht neu erstellen.

## Automatische Kategorienmigration

Beim ersten Deploy werden die bisherigen fest codierten Kategorien als zentral verwaltete Definitionen mit denselben IDs materialisiert: `standard`, `critical`, `test` und `poor-connection`. Vorhandene `deviceClassSettings`, `deviceSettings`, Gerätezuordnungen, gerätespezifische Overrides, Config-Node-IDs, `admin`-Referenzen, Inventar, Historie, Findings und Laufzeitstatus bleiben erhalten.

**Geräteeinstellungen → Kategorienverwaltung** öffnen und Namen, Reihenfolge sowie Mitgliederlisten prüfen. Beim Speichern schreibt die Node das Schema `shelly-admin.device-categories/1`. Die Migration kontaktiert oder verändert kein Shelly-Gerät.

Vor dem Löschen oder Übertragen von Kategorien die [Kategorienverwaltung](CATEGORY-MANAGEMENT.de.md) lesen.

## Lokale Anzeigenamen und Räume

Unter **Geräteeinstellungen** ein Gerät auswählen und optional **Lokaler Anzeigename** sowie **Raum** eintragen. Beide Werte werden unter der stabilen Geräte-ID in `deviceSettings` gespeichert; der vom Shelly gemeldete Name bleibt unverändert. Ein leerer Anzeigename stellt den bisherigen Fallback Shelly-Name/Hostname/ID wieder her, ein leerer Raum entfernt die Zuordnung. Zum Speichern die Config-Node deployen.

## Dashboard

Allein für die Kategorienverwaltung muss ein bereits importiertes 1.0.6-Dashboard nicht ersetzt werden. Damit lokale Anzeigenamen und Räume angezeigt, durchsucht und gruppiert werden können, den bisherigen Dashboard-Tab sichern und deaktivieren, danach `examples/08-dashboard-safe-change-tls.json` importieren. Alte und neue Dashboard-Kopie nicht parallel betreiben. Bei mehreren Shelly-Admin-Konfigurationen **Shelly HTTP (authentifiziert)** öffnen und die richtige Konfiguration wählen.

## Verifikation

1. Prüfen, dass Node-RED ohne Modul- oder Zugangsdatenfehler startet.
2. Die vorhandene Config-Node öffnen und dieselben vier Kategorie-IDs sowie alle erwarteten Gerätezuordnungen prüfen.
3. Eine Kategorie umbenennen und sortieren, deployen, den Editor erneut öffnen und prüfen, dass ID und Zuordnungen unverändert sind.
4. In einem Nicht-Produktivtest je eine Kategorie aus allgemeinen Standardwerten und aus einer vorhandenen Kategorie erstellen; prüfen, dass keine Geräte automatisch zugeordnet werden.
5. Einem Testgerät lokalen Anzeigenamen und Raum geben, deployen, Editor erneut öffnen und prüfen, dass der Shelly-Rohname weiterhin separat vorhanden ist.
6. Einen Nur-Lese-Voll-/Inkrementalscan und einen vollständigen Monitorzyklus ausführen; `displayName` und `room` in Ausgabe und aktualisiertem Dashboard prüfen.
7. Authentifizierte Status-/Konfigurationsabfragen an je einem Gen1- und Gen2+-Gerät testen.
8. Bei Nutzung der TLS-Automation einen Nur-Lese-TLS-Flottencheck ausführen.
9. Erst nach erfolgreichen Nur-Lese-Tests ein unkritisches Gerät schalten.

## Rollback

Node-RED stoppen, gesichertes Benutzerverzeichnis oder `/data`-Volume wiederherstellen, bei Bedarf die vorherige Paketversion installieren und den vorherigen Flow-Export zurückspielen. Beim Rollback Kategorie-IDs nicht manuell bearbeiten.


## Optionale Etagen und aktualisiertes Dashboard (eingeführt in 1.0.7)

Der Editor **Geräteeinstellungen** speichert `floor` innerhalb der vorhandenen, nach stabiler Geräte-ID geschlüsselten `deviceSettings` – zusätzlich zu `displayName` und `room`. Die drei Angaben sind reine lokale Anzeigedaten und werden niemals auf dem Shelly geändert. Die Etage ist optional (maximal 80 Zeichen). Das frei beschreibbare Auswahlfeld schlägt `KG`, `EG`, `OG`, `DG`, `Sonstige` und bereits verwendete eigene Werte vor. Eine separate Etagenverwaltung gibt es nicht. Gleichnamige Räume auf verschiedenen Etagen sind möglich. Ohne Etage wird *Nicht zugeordnet* angezeigt. Ältere Konfigurationen ohne `floor` bekommen eine leere Etage; vorhandene Räume, Kategorien, Namen, IDs, Zugangsdaten und IPs bleiben erhalten. Das Löschen einer Etage entfernt nur die Etagenzuordnung, nicht den Raum oder Gerätenamen.

Der vollständige importierbare FlowFuse-Dashboard-2-Flow `examples/08-dashboard-safe-change-tls.json` verwendet `displayName`, `room`, `floor`, `categoryName` sowie den unveränderten Gerätewert `name`. TLS, Safe-Change, Firmware, Backups/Restore-Planung, Leistungswerte, Health und Findings mit bestehenden Schutzmechanismen bleiben erhalten. Die Suche berücksichtigt Anzeigename, Geräteoriginalname, Etage, Raum, Modell, Kategorie und IP. Unabhängige Filter stehen für Etage, Raum, Kategorie und Status bereit; Sortierung nach Anzeigename, Etage, Raum, Gerätekategorie, Status oder numerischer IP; Gruppierung nach Etage oder nach Etage+Raum (zwei Bäder auf verschiedenen Etagen bleiben getrennt). Typ-, Generation-, Firmware- und weitere vorhandene Bedienelemente bleiben. Ohne Zuordnung kann ebenfalls gefiltert werden. Die Geräteauswahl in Config, Monitor und Maintenance zeigt bei Belegung `Etage: ...`, danach `Raum: ...`; die tatsächliche Auswahl verwendet weiter die unveränderte ID.

Vor einem Import den bisherigen Dashboard-Tab **exportieren und deaktivieren**; alte und neue Kopie nicht gleichzeitig betreiben. In der importierten Node `Shelly HTTP (authenticated)` die vorhandene Shelly-Admin-Konfiguration auswählen; der Flow enthält keine Zugangsdaten. Deployen, einen lesenden Inventarscan ausführen und die Zuordnungen prüfen. Node-RED und FlowFuse Dashboard müssen bereits installiert sein; das Beispiel deklariert `@flowfuse/node-red-dashboard` in `global-config`. Im Releasepaket liegen ein installierbares npm-TGZ und Quell-/Release-ZIPs. Bereits veröffentlichte npm-Versionen nicht überschreiben. Für jedes neue Release `npm run release:build` mit Status-, Secret-/Privacy-Prüfung für Quelle, npm-Paket und Distributionsarchive ausführen.

## 1.0.7 category dashboard flag / Kritisches Dashboard-Flag

Existing configurations with no `dashboardCritical` value automatically keep the original stable `critical` category ID protected; all other category IDs default to false. Explicit boolean values take precedence over names. The migration does not change IDs, device assignments, local display names, rooms, floors, or policies. Import the updated Dashboard example separately to use the flag in the UI and switching command validation.

Der 1.0.7-Kategorieneditor enthält eine zentrale Auswahl, kategorienbezogene Policy-Überschrift, getrennte Verwaltungsfunktionen und eine nur bei Bedarf sichtbare Geräteübertragung. Das bestehende Datenformat bleibt erhalten; Critical ist ein boolesches Flag je Kategorie.
