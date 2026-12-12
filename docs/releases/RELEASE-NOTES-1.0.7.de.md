# @impact0815/node-red-contrib-shelly-admin 1.0.7

## Verwaltete Kategorien, lokale Anzeigenamen und Räume

Version 1.0.7 basiert auf der veröffentlichten 1.0.6. Sie ergänzt die vorhandene Shelly-Admin-Config-Node um eine zentrale Kategorienverwaltung sowie lokale, menschenlesbare Gerätenamen und Raumzuordnungen.

### Wichtigste Änderungen

- Erhält bei der automatischen Migration die vier vorhandenen Kategorien und deren stabile IDs.
- Unterstützt insgesamt bis zu 10 Kategorien.
- Benennt Kategorien um und sortiert sie, ohne IDs oder Gerätezuordnungen zu ändern.
- Erstellt Kategorien aus allgemeinen Standardwerten oder aus den Richtlinieneinstellungen einer vorhandenen Kategorie.
- Kopiert ausschließlich Einstellungen—niemals Zuordnungen, IDs, Namen, gerätespezifische Overrides, Inventar, Historie, Findings, Wartungsdatensätze oder Laufzeitstatus.
- Löscht leere Kategorien und verlangt vor dem Löschen einer belegten Kategorie eine ausdrückliche Geräteübertragung.
- Aktualisiert die Kategorienliste `Kategorie auswählen` sofort nach Hinzufügen, Umbenennen, Verschieben und Löschen; das Übertragungsziel ist ein getrennt beschriftetes Bedienelement.
- Speichert genau einen benutzerdefinierten Namen pro Kategorie; Kategorienamen sind nicht sprachabhängig.
- Ergänzt jedes inventarisierte Gerät optional um einen lokalen Anzeigenamen und einen Raum.
- Speichert lokale Namen und Räume ausschließlich in Node-RED. Der vom Shelly gemeldete Gerätename bleibt erhalten und keine Gerätekonfiguration wird geändert.
- Gibt `displayName`, `room`, `categoryName` und den unveränderten Rohwert `name` für Inventar-, Monitoring-, Wartungs-, Findings- und Dashboard-Verbraucher aus.
- Zeigt den zugeordneten Raum zusätzlich im Geräte-Dropdown von Konfiguration, Monitoring und Wartung direkt hinter dem Anzeigenamen an (z. B. `Lampe · Raum: Küche · Typ · IP`). Ohne Raum bleibt die bisherige Darstellung erhalten; Sortierung und Geräte-ID sind unverändert.
- Aktualisiert beide mitgelieferten Dashboard-Flows: lokale Anzeigenamen haben Vorrang, Räume und Kategorienamen sind durchsuchbar, Räume werden angezeigt und Gerätekacheln können nach Raum gruppiert werden.
- Bündelt die gesamte Verwaltung in der gemeinsamen `shelly-admin-config`-Node.

### Kompatibilität und Migration

Die bisherigen IDs `standard`, `critical`, `test` und `poor-connection` bleiben unverändert. Vorhandene Config-Node-IDs, `admin`-Referenzen, `deviceClass`-Werte, `deviceClassSettings`, `deviceSettings`, Zugangsdaten, Inventar, Historie und Daten des Zustandsschemas 2 bleiben kompatibel. Die Migration läuft automatisch und kontaktiert oder verändert keine Geräte.

Vorhandene `deviceSettings`-Einträge werden additiv um die optionalen Strings `displayName` und `room` erweitert. Leere Felder erhalten die bisherige Fallback-Reihenfolge Shelly-Name/Hostname/ID. Lokale Metadaten bleiben an die stabile Geräte-ID gebunden, auch wenn ein Gerät vorübergehend nicht im Inventar steht und später erneut erkannt wird.

Der Editor-Snapshot wechselt additiv auf `shelly-admin.device-settings/3`. Laufzeit- und Nachrichtenverträge verwenden aus Kompatibilitätsgründen weiterhin `deviceClass`; der ursprüngliche Gerätewert `name` bleibt neben dem lokalen `displayName` verfügbar.

### Dokumentation und Beispiele

- Neue englische und deutsche Anleitung zu Kategorien, lokalen Namen, Räumen und Upgrade.
- Neues vollständig kommentiertes, importierbares Kategorienbeispiel mit synthetischen Daten und ohne Zugangsdaten.
- Beide READMEs, Upgrade-Anleitungen, Beispielanleitungen, Changelog, Build-Informationen, Release-Runbook und Dashboard-Beispiele aktualisiert.

### Prüfung und Datenschutz

Neue Regressionstests prüfen Migration, stabile IDs, Reihenfolge und Namen, die sofortige Aktualisierung von `Kategorie auswählen` beim Ablauf Umbenennen–fünfte Kategorie hinzufügen, Kopie aus Standard-/Quellkategorie, Obergrenze 10, Übertragung beim Löschen belegter Kategorien, Erhalt gerätespezifischer Overrides, Normalisierung und Löschen lokaler Metadaten, Erhalt des Rohnamens, Raumweitergabe, Dashboard-Nutzung, Snapshot-Metadaten und Editor-Bedienelemente. Das verpflichtende Release-Gate durchsucht Quellstand, exakten npm-Pack-Inhalt und alle Distributionsarchive nach Secrets und datenschutzrelevanten Werten.

Kategorienverwaltung, Anzeigenamen und Räume führen keine Schreibaktion an Shelly-Geräten aus. Vor dem Upgrade Node-RED sichern, die bestehende Config-Node behalten und das aktualisierte Dashboard-Beispiel importieren, wenn ein vorhandenes Dashboard die neuen Felder nutzen soll.


## Optionale Etagen und aktualisiertes Dashboard (in der Entwicklunge 1.0.7)

Der Editor **Kategorien & Geräte** speichert `floor` innerhalb der vorhandenen, nach stabiler Geräte-ID geschlüsselten `deviceSettings` – zusätzlich zu `displayName` und `room`. Die drei Angaben sind reine lokale Anzeigedaten und werden niemals auf dem Shelly geändert. Die Etage ist optional (maximal 80 Zeichen). Das frei beschreibbare Auswahlfeld schlägt `KG`, `EG`, `OG`, `DG`, `Sonstige` und bereits verwendete eigene Werte vor. Eine separate Etagenverwaltung gibt es nicht. Gleichnamige Räume auf verschiedenen Etagen sind möglich. Ohne Etage wird *Nicht zugeordnet* angezeigt. Ältere Konfigurationen ohne `floor` bekommen eine leere Etage; vorhandene Räume, Kategorien, Namen, IDs, Zugangsdaten und IPs bleiben erhalten. Das Löschen einer Etage entfernt nur die Etagenzuordnung, nicht den Raum oder Gerätenamen.

Der vollständige importierbare FlowFuse-Dashboard-2-Flow `08-dashboard-safe-change-tls-1.0.7.json` verwendet `displayName`, `room`, `floor`, `categoryName` sowie den unveränderten Gerätewert `name`. TLS, Safe-Change, Firmware, Backups/Restore-Planung, Leistungswerte, Health und Findings mit bestehenden Schutzmechanismen bleiben erhalten. Die Suche berücksichtigt Anzeigename, Geräteoriginalname, Etage, Raum, Modell, Kategorie und IP. Unabhängige Filter stehen für Etage, Raum, Kategorie und Status bereit; Sortierung nach Anzeigename, Etage, Raum, Gerätekategorie, Status oder numerischer IP; Gruppierung nach Etage oder nach Etage+Raum (zwei Bäder auf verschiedenen Etagen bleiben getrennt). Typ-, Generation-, Firmware- und weitere vorhandene Bedienelemente bleiben. Ohne Zuordnung kann ebenfalls gefiltert werden. Die Geräteauswahl in Config, Monitor und Maintenance zeigt bei Belegung `Etage: ...`, danach `Raum: ...`; die tatsächliche Auswahl verwendet weiter die unveränderte ID.

Vor einem Import den bisherigen Dashboard-Tab **exportieren und deaktivieren**; alte und neue Kopie nicht gleichzeitig betreiben. In der importierten Node `Shelly HTTP (authenticated)` die vorhandene Shelly-Admin-Konfiguration auswählen; der Flow enthält keine Zugangsdaten. Deployen, einen lesenden Inventarscan ausführen und die Zuordnungen prüfen. Node-RED und FlowFuse Dashboard müssen bereits installiert sein; das Beispiel deklariert `@flowfuse/node-red-dashboard` in `global-config`. Im Releasepaket liegen ein installierbares npm-TGZ und Quell-/Release-ZIPs. Version 1.0.7 bleibt **in der Entwicklung**. Vor einer Veröffentlichung `npm run release:build` mit verpflichtender Secret-/Privacy-Prüfung von Quelle, npm-Pack-Inhalt und Distributionsarchiven durchführen.

## Konfigurierbares Critical-Flag je Kategorie (in der Entwicklung)

Im Bereich **Shelly Admin Config → Kategorien & Geräte → Kategoriekonfiguration** gibt es die Checkbox **Als kritisch markieren**. Sie ist unabhängig vom Kategorienamen. Geräte in der markierten Kategorie erhalten im Dashboard das **Crit-/Schutzschildsymbol** und benötigen eine zweite Bestätigung beim Schalten von Relais/Steckdosen. Auch die serverseitige Befehlsprüfung erzwingt den Schutz; es handelt sich nicht um Temperatur- oder Warnungsschweregrade.

Die Einstellung wird als `deviceCategories.categories[].dashboardCritical` gespeichert. Bei bisherigen Konfigurationen ohne dieses Feld bleibt die ursprüngliche Kategorie-ID `critical` geschützt (`true`), unabhängig davon, ob sie inzwischen `Gen1` heißt. Alle übrigen IDs starten mit `false` – auch eine neu angelegte Kategorie mit dem Namen `Critical`. Explizites `false` hebt den Schutz auch bei der alten ID auf. Beim Kopieren einer Kategorie wird das Flag zusammen mit den Einstellungen übernommen. Kategorienzuordnungen und stabile IDs, Anzeigenamen, Räume, Etagen sowie andere Dashboard- und Upgrade-Funktionen bleiben erhalten. Die aktualisierten Dashboard-Flows übertragen das Feld über das Gerätemodell bis zur Oberfläche und prüfen es zusätzlich am Schaltbefehl. Bestehende Dashboard-Tabs kontrolliert ersetzen, nicht parallel betreiben. Version **1.0.7 bleibt in der Entwicklung**.

## Überarbeitete Kategorienverwaltung

Im Bereich **Kategorien & Geräte** steuert der deutlich hervorgehobene Hauptselector **Kategorie auswählen** alle Felder. Direkt darunter stehen **Kategoriename** und **Als kritisch markieren**; die Policy-Einstellungen sind mit **Kategorierichtlinien: [ausgewählte Kategorie]** überschrieben. Der getrennte Bereich **Kategorien hinzufügen, sortieren oder löschen** enthält Neuanlage (Name, Allgemeine Standardwerte oder Einstellungen einer bestehenden Kategorie), Hinzufügen, Nach oben/unten und Löschen. Neue Kategorien werden sofort ausgewählt. Die Geräteübertragung erscheint nur, wenn eine belegte Kategorie gelöscht werden soll; danach folgt die ausdrückliche Bestätigung. Kurze kontextbezogene Hinweise ersetzen den langen gelben Hilfeabsatz. Auswahllisten, Einstellungen und Zusammenfassungen werden ohne erneuten Editoraufruf synchronisiert; IDs, Zuordnungen und gespeichertes Schema bleiben gleich.

## Kategorien- und Gerätekonfiguration (letzte in der Entwicklunge UI-Überarbeitung 1.0.7)

Der Reiter **Kategorien & Geräte** beginnt mit **Kategoriekonfiguration**. Die hervorgehobene Auswahl **Kategorie auswählen** steuert **Kategoriename**, **Als kritisch markieren**, **Kategorierichtlinien: [Name]** und **Zugeordnete Geräte & Wartung**. Der separate Bereich **Kategorien hinzufügen, sortieren oder löschen** bündelt Neuanlage, Verschieben und abgesichertes Löschen. Die doppeldeutige Überschrift „Reihenfolge / Löschen“ entfällt.

Unter **Gerätekonfiguration** folgen **Gerät auswählen**, **Geräteidentität & Standort** (Anzeigename, Raum, Etage und ursprünglicher Shelly-Name), **Kategoriezuordnung**, **Gerätespezifische Richtlinien** (einschließlich effektiver Werte und Herkunft) und **Gerätestatus & Wartung** (Uptime, Neustarts, Inventar). Die Vererbung heißt nun **Allgemeine Einstellungen verwenden** auf Kategorieebene und **Kategorieeinstellungen verwenden** auf Geräteebene. Nur die Beschriftung ändert sich: Eine aktivierte Checkbox bedeutet weiterhin, dass kein eigener Override gespeichert wird. Die Auflösung Gerät → Kategorie → Allgemein bleibt unverändert.

Deutsche und englische Texte sowie Hilfen, kommentiertes Kategorienbeispiel und Dashboard-Importhinweise sind aktualisiert. Die bestehenden Kategorie-/Geräte-IDs, Zuordnungen, Critical-Sicherheitsprüfung, Anzeigenamen, Räume, Etagen, Richtlinienwerte, Persistenz, Upgrade-Kompatibilität, TLS und Wartung bleiben unverändert. Regressionstests decken Abschnittsreihenfolge, zweisprachige Texte, Vererbung, Migration und das Dashboard-Sicherheitsverhalten ab. **1.0.7 bleibt in der Entwicklung**, bis der Praxistest in Node-RED abgeschlossen ist.

## Korrektur der Hilfetexte und Standortsortierung (in der Entwicklung)

Der einleitende Hilfetext verweist nun auf die **darunter** liegende Kategorieauswahl (auch im Englischen korrigiert). Der leere gelbe Balken unter der Geräteauswahl entstand durch einen sichtbaren `form-tips`-Statuscontainer, nachdem eine Inventarabfrage erfolgreich abgeschlossen war. Ohne Meldung wird dieser ausgeblendet; Lade- und Fehlermeldungen bleiben sichtbar.

Im Auswahlfeld **Sortieren nach** stehen zusätzlich **Raum** und **Etage/Ebene** zur Verfügung. Für die Sortierung werden ausschließlich die lokalen Raum- und Etagenangaben verwendet, natürlich und ohne Beachtung der Großschreibung verglichen. Geräte ohne Zuordnung folgen zuletzt; bei Gleichstand entscheiden Anzeigename und IP. Das aktive Sortierfeld steht im Geräte-Dropdown an erster Stelle und wird fett hervorgehoben, bei fehlender Zuordnung als *Nicht zugeordnet*. Die Sortierwahl bleibt unter dem bisherigen lokalen Schlüssel gespeichert. Keine Änderungen an persistentem Schema, IDs, Kategorien, Richtlinien, Hardwarezustand oder Dashboard; **1.0.7 wird noch nicht veröffentlicht**.
