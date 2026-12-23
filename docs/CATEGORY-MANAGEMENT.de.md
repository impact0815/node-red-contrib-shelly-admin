# Kategorienverwaltung (1.0.7)

Shelly Admin 1.0.7 ersetzt die vier fest codierten Auswahlwerte für Geräteklassen durch zentral verwaltete Kategorien in der vorhandenen `shelly-admin-config`-Node. Zur Kompatibilität verwendet die Laufzeit weiterhin das Feld `deviceClass` und die vier bisherigen stabilen IDs. Vorhandene Flows und Zuordnungen funktionieren deshalb weiter.

## Verhalten beim Upgrade

Beim ersten Deploy nach dem Upgrade werden diese vorhandenen Kategorien in derselben Reihenfolge materialisiert:

1. `standard` — **Standard**
2. `critical` — **Critical**
3. `test` — **Test device**
4. `poor-connection` — **Poor connection**

Die IDs ändern sich beim Umbenennen oder Sortieren nicht. Vorhandene Config-Node-IDs, `admin`-Referenzen, Gerätezuordnungen, gerätespezifische Overrides, Inventar, Historie, Findings und Laufzeitstatus werden nicht neu geschrieben. Die Migration kontaktiert oder verändert kein Shelly-Gerät.

## Kategorien verwalten

Die gemeinsame Shelly-Admin-Config-Node öffnen und **Kategorien & Geräte → Kategoriekonfiguration** wählen.

- Den Namen der gewählten Kategorie direkt bearbeiten. Pro Kategorie wird genau ein Name gespeichert; er wird nicht je UI-Sprache übersetzt.
- Zum Erstellen einen Namen eingeben und die Quelle der Anfangseinstellungen auswählen.
- Mit **Nach oben** und **Nach unten** die Anzeigereihenfolge ändern.
- Eine leere Kategorie direkt löschen.
- Vor dem Löschen einer belegten Kategorie eine andere Kategorie als Übertragungsziel wählen. Shelly Admin verschiebt alle zugeordneten Geräte dorthin und erhält dabei jede Geräte-ID sowie alle gerätespezifischen Overrides.
- Mindestens eine Kategorie muss bestehen bleiben. Maximal sind 10 Kategorien möglich.

Änderungen werden erst mit **Aktualisieren/Deployen** in Node-RED gespeichert.

## Was beim Erstellen kopiert wird

**Allgemeine Standardwerte** erstellt eine Kategorie ohne kategoriespezifische Overrides. Die allgemeinen Einstellungen werden damit normal weitervererbt.

Bei Auswahl einer vorhandenen Kategorie werden ausschließlich deren Richtlinieneinstellungen kopiert, einschließlich eines vorhandenen eingebauten Presets und der ausdrücklich gesetzten Kategorie-Overrides. Nicht kopiert werden:

- Gerätezuordnungen;
- die ID der Quellkategorie;
- der Name der Quellkategorie;
- gerätespezifische Overrides;
- Inventar- oder Gerätedatensätze;
- Historie, Findings, Wartungsdatensätze oder Laufzeitstatus.

Die neue Kategorie erhält eine neue stabile, undurchsichtige ID. Umbenennen oder Sortieren verändert diese ID nicht.

## Konfigurationsdaten

Kategoriedefinitionen liegen in der Eigenschaft `deviceCategories` der Config-Node mit dem Schema `shelly-admin.device-categories/1`. Kategorie-Overrides bleiben in `deviceClassSettings`; Gerätezuordnungen und gerätespezifische Overrides bleiben in `deviceSettings`. Diese Trennung ist beabsichtigt: Anzeigedaten lassen sich ändern, ohne Richtlinienschlüssel oder Gerätereferenzen zu destabilisieren.

Verkürztes Beispiel:

```json
{
  "deviceCategories": "{\"schema\":\"shelly-admin.device-categories/1\",\"categories\":[{\"id\":\"standard\",\"name\":\"Alltagsgeräte\",\"order\":0},{\"id\":\"category-a1b2c3\",\"name\":\"Außengeräte\",\"order\":1}]}",
  "deviceClassSettings": "{\"category-a1b2c3\":{\"pollIntervalSeconds\":300}}",
  "deviceSettings": "{\"synthetic-device\":{\"deviceClass\":\"category-a1b2c3\",\"overrides\":{}}}"
}
```

IDs in exportierten Flows nicht manuell bearbeiten. Kategorien ausschließlich im Editor erstellen, sortieren, umbenennen, übertragen oder löschen.

## Lokale Anzeigenamen und Räume

Derselbe Reiter **Kategorien & Geräte** speichert außerdem optionale Darstellungsmetadaten je Gerät:

- **Lokaler Anzeigename** (`displayName`): der menschenlesbare Name für Shelly Admin und die mitgelieferten Dashboards.
- **Raum** (`room`): eine freie Raumzuordnung; bereits verwendete Räume werden als Vorschläge angeboten.

Beide Werte werden auf eine Zeile normalisiert und auf 80 Zeichen begrenzt. Sie liegen unter der stabilen Geräte-ID in `deviceSettings`, überstehen vorübergehendes Entfernen aus dem Inventar und spätere Wiedererkennung und werden niemals an das Gerät gesendet. Der ursprüngliche, vom Shelly gemeldete `name` bleibt separat verfügbar. Feld leeren und deployen, um den normalen Namens-Fallback wiederherzustellen oder die Raumzuordnung zu entfernen.


## Optionale Etagen und aktualisiertes Dashboard (eingeführt in 1.0.7)

Der Editor **Kategorien & Geräte** speichert `floor` innerhalb der vorhandenen, nach stabiler Geräte-ID geschlüsselten `deviceSettings` – zusätzlich zu `displayName` und `room`. Die drei Angaben sind reine lokale Anzeigedaten und werden niemals auf dem Shelly geändert. Die Etage ist optional (maximal 80 Zeichen). Das frei beschreibbare Auswahlfeld schlägt `KG`, `EG`, `OG`, `DG`, `Sonstige` und bereits verwendete eigene Werte vor. Eine separate Etagenverwaltung gibt es nicht. Gleichnamige Räume auf verschiedenen Etagen sind möglich. Ohne Etage wird *Nicht zugeordnet* angezeigt. Ältere Konfigurationen ohne `floor` bekommen eine leere Etage; vorhandene Räume, Kategorien, Namen, IDs, Zugangsdaten und IPs bleiben erhalten. Das Löschen einer Etage entfernt nur die Etagenzuordnung, nicht den Raum oder Gerätenamen.

Der vollständige importierbare FlowFuse-Dashboard-2-Flow `examples/08-dashboard-safe-change-tls.json` verwendet `displayName`, `room`, `floor`, `categoryName` sowie den unveränderten Gerätewert `name`. TLS, Safe-Change, Firmware, Backups/Restore-Planung, Leistungswerte, Health und Findings mit bestehenden Schutzmechanismen bleiben erhalten. Die Suche berücksichtigt Anzeigename, Geräteoriginalname, Etage, Raum, Modell, Kategorie und IP. Unabhängige Filter stehen für Etage, Raum, Kategorie und Status bereit; Sortierung nach Anzeigename, Etage, Raum, Gerätekategorie, Status oder numerischer IP; Gruppierung nach Etage oder nach Etage+Raum (zwei Bäder auf verschiedenen Etagen bleiben getrennt). Typ-, Generation-, Firmware- und weitere vorhandene Bedienelemente bleiben. Ohne Zuordnung kann ebenfalls gefiltert werden. Die Geräteauswahl in Config, Monitor und Maintenance zeigt bei Belegung `Etage: ...`, danach `Raum: ...`; die tatsächliche Auswahl verwendet weiter die unveränderte ID.

Vor einem Import den bisherigen Dashboard-Tab **exportieren und deaktivieren**; alte und neue Kopie nicht gleichzeitig betreiben. In der importierten Node `Shelly HTTP (authenticated)` die vorhandene Shelly-Admin-Konfiguration auswählen; der Flow enthält keine Zugangsdaten. Deployen, einen lesenden Inventarscan ausführen und die Zuordnungen prüfen. Node-RED und FlowFuse Dashboard müssen bereits installiert sein; das Beispiel deklariert `@flowfuse/node-red-dashboard` in `global-config`. Im Releasepaket liegen ein installierbares npm-TGZ und Quell-/Release-ZIPs. Bereits veröffentlichte Versionen nicht überschreiben. Vor einer Veröffentlichung `npm run release:build` mit verpflichtender Secret-/Privacy-Prüfung von Quelle, npm-Pack-Inhalt und Distributionsarchiven durchführen.

## Kritischer Schalterschutz im Dashboard

Unter **Kategorien & Geräte → Kategoriekonfiguration** eine Kategorie bei **Kategorie auswählen** auswählen und **Als kritisch markieren** setzen. Das Flag steuert das Crit-/Schutzschild und die zweite Schaltbestätigung; die serverseitige Prüfung verwendet denselben booleschen Wert. Der Kategoriename ist dafür unerheblich. Alte Konfigurationen behalten den Schutz an der stabilen ID `critical`, auch nach einer Umbenennung. Neue Kategorien starten ohne Schutz oder übernehmen das Flag beim Kopieren aus einer bestehenden Kategorie. Keine Änderung an Shelly-Hardware oder Alarmen.

## Aufbau der Kategorienverwaltung

Der hervorgehobene Selector **Kategorie auswählen** ist die einzige Hauptauswahl: Bei einem Wechsel ändern sich Name, Critical-Checkbox und **Kategorierichtlinien: [Kategorie]** gemeinsam. Im separaten Bereich **Kategorien hinzufügen, sortieren oder löschen** lassen sich Kategorien mit Name und Ausgangseinstellungen anlegen, verschieben und löschen. Eine neue Kategorie wird automatisch ausgewählt. Das Ziel zur Geräteübertragung wird nur beim Löschen einer belegten Kategorie eingeblendet. Kurze Hilfetexte halten den Editor übersichtlich; keine zusätzlichen gespeicherten UI-Felder.

## Aufbau von Kategorien & Geräte

1. **Kategoriekonfiguration:** **Kategorie auswählen**, Namen bearbeiten und **Als kritisch markieren**. Die Auswahl steuert **Kategorierichtlinien: [Name]** (Checkbox **Allgemeine Einstellungen verwenden**) sowie **Zugeordnete Geräte & Wartung**.
2. **Kategorien hinzufügen, sortieren oder löschen:** mit Anfangswerten erstellen, aktuell ausgewählte Kategorie verschieben oder abgesichert löschen. Bei belegten Kategorien ist eine explizite Übertragung mit Bestätigung nötig.
3. **Gerätekonfiguration:** **Gerät auswählen** → **Geräteidentität & Standort** → **Kategoriezuordnung** → **Gerätespezifische Richtlinien** (Checkbox **Kategorieeinstellungen verwenden**) → **Gerätestatus & Wartung**.

Diese Revision ändert nur Beschriftungen und Anordnung; gespeicherte Werte und Schutzfunktionen bleiben gleich.

Hinweis: **Allgemeine Einstellungen verwenden** entfernt nur den expliziten Kategorie-Override. Bei den vier bisherigen Kategorie-IDs gelten bestehende interne Voreinstellungen weiterhin vor allgemeinen Werten, soweit vorhanden; das bleibt aus Kompatibilitätsgründen unverändert.

### Zeitlimits je Kategorie und Gerät

`timeoutMs` und `firmwareCheckTimeoutMs` können über Allgemein → Kategorie → Gerät vererbt werden (500–30.000 ms). Die Kategorie **Poor connection** verwendet standardmäßig 5.000 ms; andere Kategorien 2.500 ms. Offline-Schwellen bleiben unabhängig. Firmwareprüfungen verwenden den wirksamen gerätespezifischen Wert.
