# @impact0815/node-red-contrib-shelly-admin 1.1.0

Minor-Release: MQTT-Verwaltung für Shelly Gen1 und Gen2+, Verwaltung freigegebener Broker, Monitoring-Korrekturen und Performance-Verbesserungen. Bestehende Flows, Node-IDs, Credentials und Dashboard-Konfiguration bleiben kompatibel; die MQTT-Verwaltung ist optional und verändert beim Upgrade kein Gerät.

**Nach der Installation Node-RED neu starten** – sonst bleibt die bisher geladene Runtime aktiv.

- Die abschliessende OTA-Pruefung wiederholt lesende Abfragen bis zum eingestellten Zeitlimit. Dashboard 08 entfernt veraltete ERR_BUSY-Hinweise nach 30 Sekunden oder spaeterem Abschluss.

## MQTT-Verwaltung (neu)

- Tab **MQTT-Einstellungen** im Konfigurationsknoten: flottenweiter Standard (Broker-Host/-Port, Profil *Standard* / *Nur Monitoring* / *Benutzerdefiniert*, Topic-Syntax), optionale Übernahme von Host und Port aus einem vorhandenen Node-RED-`mqtt-broker` (nie Zugangsdaten, TLS oder Zertifikate), Geräte-Overrides mit sichtbarer Herkunft, Raum-/Etagenfilter.
- **Gen2–Gen4** über `MQTT.GetConfig`, `MQTT.SetConfig`, `MQTT.GetStatus`; **Gen1** (freigegebene Modellcodes) über authentifiziertes `/shelly`, `/settings`, `/status` für Aktivierung, Server und MQTT-ID. Unbekannte Gen1-Modelle bleiben mit Begründung nur lesbar; unbekannte Generationen sind ausgeschlossen.
- Topic-Namen verwenden den **am Shelly** konfigurierten Namen; gleichwertige vorhandene Präfixe und Client-IDs bleiben erhalten; ein reiner ID-Fallback sperrt das Schreiben bis zur Klärung.
- **Ist-Zustand lesen** ist ausschließlich lesend. **Schreibvorschau vorbereiten** nutzt nur deployte Einstellungen und erteilt eine einmalige, 5 Minuten gültige Freigabe. **Bestätigt schreiben / verifizieren** liest jedes Gerät erneut, schreibt nur abweichende Felder, prüft das Ergebnis und meldet `verified`, `broker-disconnected`, `drift`, `verification-pending`, `restart-required` oder `error`.
- Neustarts und **Brokerwechsel werden gesondert bestätigt**. Hostname und IP eines Brokers gelten nie automatisch als gleich.
- MQTT-Benutzername/-Passwort, TLS und Client-Zertifikate werden nie geschrieben oder angezeigt.

## Freigegebene Broker (neu)

- MQTT einschalten oder den Server wechseln ist nur zu `Host:Port`-Zielen erlaubt, die der Betreiber im Konfigurationsknoten freigegeben hat. Die Liste ist anfangs leer; **das Paket enthält keine Brokeradressen**; Node-RED-Broker sind nur Vorschläge.
- Geprüft beim Vorbereiten der Schreibvorschau und erneut unmittelbar vor dem Schreiben jedes Geräts; eine entzogene Freigabe sperrt spätere Schreibvorgänge.

## Bedienbarkeit im Editor

- Ein deaktivierter Button **Bestätigt schreiben / verifizieren** zeigt immer einen lokalisierten Grund unter den Schaltflächen und als Tooltip (nicht vorbereitet, ungespeicherte Änderungen, Broker nicht freigegeben, Gerät nicht lesbar, Modell nicht unterstützt, Namens-Fallback, ungültiges Ziel). Der Server liefert dieselben Codes als `blockedReasons`.
- Alle MQTT-Editortexte folgen der Node-RED-/Browsersprache (Deutsch oder Englisch); keine gemischtsprachigen Beschriftungen.
- Wartung → **Sicherheit** enthält alle Sicherheitsoptionen und das gespeicherte Message-API-Passwort; der Konfigurationsknoten hat einen eigenen Sicherheits-Tab für Zugangsdaten, TLS und PKI.

## Monitoring-Korrekturen und Performance

- Befunde von Geräten, die in einem inkrementellen Lauf nicht abgefragt wurden, bleiben erhalten; ein geplanter Lauf ohne fällige Geräte löscht keine Warnungen mehr.
- Fälligkeitsstempel verwenden den Laufstart. Bisher wurde der Stempel nach der Abfrage gesetzt, sodass ein Gerät beim nächsten regulären Takt als „noch nicht fällig“ galt und bis zu ein Intervall zu spät abgefragt wurde.
- Geplante Läufe ohne fällige Geräte speichern den Gesamtzustand nicht mehr.
- Periodischer Zeitplan: sich selbst neu planender Timer mit Generationsschutz – keine überlappenden Läufe, kein `ERR_BUSY` durch Hintergrundläufe, kein Timer nach Schließen/Redeploy; das wirksame Intervall wird nach dem Start der Runtime ermittelt, sodass kürzere Kategorie-/Geräteintervalle sofort gelten.
- Geräteeinstellungen werden je Gerät und Lauf nur einmal aufgelöst.

## Sicherungen außer Haus (neu)

- Neuer Reiter **Sicherungen** im Konfigurationsknoten: gespeicherte Sicherungen auflisten und filtern, als `.shellybackup`-Datei herunterladen, den Schlüssel mit einer Passphrase (mindestens 16 Zeichen) als Schlüsseldatei exportieren und Sicherungsdateien zuerst prüfen und erst nach ausdrücklicher Bestätigung übernehmen. Jeder Schritt erklärt, warum ein Button gesperrt ist.
- Nur im Node-RED-Editor verfügbar und durch Node-RED-Anmeldung und -Berechtigungen geschützt (Lesen: Liste/Prüfen; Schreiben: Download/Schlüssel/Übernahme). Passphrasen werden nie gespeichert oder protokolliert. **Kein Gerät wird verändert**; ein Restore auf ein Gerät bleibt eine Vorschau.
- Neue lesende Maintenance-Aktion `backup-list` (Metadaten, Aktualität je Gerät).
- **Backups für alle Geräte:** `backup` mit `allowAll` (ohne Geräteliste) sichert alle Gen2+-Geräte nacheinander. Gen1-, Offline-, kritische und – standardmäßig – Geräte mit aktueller Sicherung werden ohne Kontakt übersprungen. Kritische Geräte brauchen eine zusätzliche Bestätigung. Optional bleiben pro Gerät nur die neuesten N lokalen Sicherungen erhalten; gelöscht wird erst nach geprüftem neuem Backup, importierte Sicherungen nie. Siehe [Message-API](../MESSAGE-API.de.md#backup-für-alle-geräte-110).
- Anleitung: [Sicherungen außer Haus](../BACKUP-OFFLINE-1.1.0.de.md).

## Warnungen quittieren (neu)

- Jeder aktuelle Befund kann **als gesehen markiert**, **akzeptiert** oder die Quittierung **aufgehoben** werden – im Monitor-Editor (*Aktuelle Befunde*) und im Dashboard 08.
- *Gesehen* entfernt die globale Warnung und macht das Gerät grün; der Hinweis bleibt in den Gerätedetails. *Akzeptiert* entfernt das aktuelle Ereignis aus allen aktiven Ansichten.
- Beides gilt nur für das aktuelle Ereignis: Ein neues Ereignis oder eine höhere Schwere wird wieder als normale Warnung gemeldet.
- Zentral und dauerhaft in der Monitor-Node gespeichert; die Editor-Überschrift zählt nur aktive Befunde. Quittierte Befunde bleiben in Historie und Sicherheitsprüfungen erhalten.
- Message-API: `finding-ack` / `finding-acks` an der Monitor-Node, Antwort auf Ausgang 1 ([Message-API](../MESSAGE-API.de.md#befunde-quittieren-110)).

## Dashboard-Beispiel 08

- Quittier-Schaltflächen in Hinweisliste und Gerätedetails; quittierte Hinweise werden getrennt angezeigt und zählen nicht mehr als Warnung. Neuer Inject *Quittierungen laden* (Start und alle 15 Minuten) über den Link *Befehl an Monitor*.
- Nutzer des älteren `06-fleet-dashboard-flowfuse.json`: 06 enthält weder Backup- & Konfigurationszentrale noch TLS-Verwaltung. Umstieg auf 08 siehe [Beispielanleitung](../../examples/README.de.md#umstieg-von-beispiel-06).
- Die *Backup- & Konfigurationszentrale* zeigt für alle Wartungsläufe übersetzte Aktions- und Phasennamen (z. B. „Firmwareupdate“ statt `a_update`) und wiederholt Endzustände nicht mehr („completed · completed“). Bestehende Installationen: `08-dashboard-safe-change-tls.json` erneut importieren und für vorhandene Nodes **Ersetzen** wählen.
- Neue Karte **Backups für alle Geräte erstellen**: Umfang wählen, kritische Geräte optional einschließen (zusätzliche Bestätigung) und optional aufräumen (Standard: 3 pro Gerät behalten). Ein Probelauf zeigt je Gerät, ob es gesichert oder warum es übersprungen wird; der echte Lauf braucht Wartungsfreigabe, einen passenden Probelauf von höchstens 30 Minuten, die Bestätigung der Neustarts und zwei Klicks.
- Neue Karte **Gespeicherte Sicherungen**: Zähler *aktuell / veraltet / ohne Sicherung* (anklickbare Filter), Geräteliste mit Alter der letzten Sicherung, Sicherungen des gewählten Geräts mit Kennzeichen *verschlüsselt*, *Schlüssel fehlt*, *importiert* und Auswahl für die Restore-Vorschau. Hinweis, wo Sicherungen außer Haus gesichert werden.
- Die Übersicht wird beim Start, alle 15 Minuten, nach einem echten Backup und per Knopf aktualisiert (neuer Inject *Sicherungsübersicht laden*, vierter Ausgang der Function *Maintenance-Ergebnis + Firmware-Refresh*). Voraussetzung: Link *Befehl an Maintenance* ist mit der Maintenance-Node verbunden.
- Verständliche Schrittbezeichnungen (*SCHRITT 1–3*, *OPTIONAL*) statt interner Nummern; fehlende Beschriftung „Nächster Schritt“ in der TLS-Flottenliste ergänzt.
- Live-**Fortschritt** für Backups aller Geräte: Fortschrittsbalken, aktuelles Gerät und Schritt, Zähler, grobe Restzeit und Zustand jedes Geräts; **Abbrechen** sichert das aktuelle Gerät fertig und stoppt dann.
- Live-**Fortschritt für Firmwareupdate und Neustart** in der Firmware-Ansicht: laufende Aktion und Schritt, *n von m Geräten*, aktuelles Gerät, Zähler und **Abbrechen** – auch für anderswo gestartete Läufe (z. B. geplanter Neustart). Auswahl, Probelauf und Update sind während jedes Wartungslaufs mit sichtbarem Grund gesperrt, statt nur „Update läuft …“ anzuzeigen. Es werden nur echte Zähler gezeigt, keine geschätzten Prozentwerte oder Restzeiten.
- Geräte mit Firmware 1.x erscheinen als **„Backup erst ab Firmware 2.x“** (`reason:"firmware-below-2.0.0"`); gibt es nichts zu sichern, erklärt der gesperrte Start-Button den Grund.
- **TLS-Flottenliste:** Gen1 sofort „nicht unterstützt“, übrige Geräte „noch nicht geprüft“ statt „unbekannt“; Statuszeile mit der letzten Prüfung; neuer Inject *TLS-Status prüfen (Start + täglich 03:30)* startet den nur lesenden Check automatisch; neuer Zähler „nicht verifizierbar“. Ergebnisse von „Zertifikate vorbereiten“ werden jetzt gespeichert.
- **Sprache:** Alle Karten folgen einem gemeinsamen DE/EN-Schalter (im Browser gespeichert, sonst Browsersprache); Statusangaben und Rückmeldungen sind übersetzt.
- Neuer Rundgang mit Screenshots: [Dashboard-Beispiel 08](../DASHBOARD-1.1.0.de.md).

## Firmware-Sammelmeldung (neu)

- Neue Firmware für viele Geräte erzeugt **eine** Sammelmeldung (*Für 10 Gerät(e) sind Stable-Firmwareupdates verfügbar (Version 2.2.2)*) statt eines Hinweises je Gerät. Gerätekacheln behalten das Update-Kennzeichen, werden durch ein Stable-Angebot aber nicht mehr zur Warnung; die Gerätedetails zeigen den Hinweis als Information.
- Konfigurationsknoten → *Firmware-Benachrichtigungen*: **Jedes Mal**, **Einmal am Tag** (Standard) oder **Einmal je neuer Firmware**. Die Einstellung steuert das Feld `notify` für Benachrichtigungs-Flows; der Zustand übersteht Neustarts. Aktualisierte Geräte öffnen die Meldung nie erneut; ein kurz nicht erreichbares Gerät löst keine neue Benachrichtigung aus.
- *Gesehen* und *Akzeptieren* gelten für die aktuelle Firmware-Episode; eine vorher nicht angebotene Firmware zeigt die Meldung wieder. Beta-Angebote werden gezählt, aber nie als Stable-Update behandelt.
- Nachrichten-API: Observation `kind:"firmware-summary"`; `firmware-update`-Observations je Gerät tragen `notify:false` und `aggregatedInto`. Anleitung: [Firmware-Benachrichtigungen](../FIRMWARE-NOTIFICATIONS-1.1.0.de.md).

## Korrektur der Wartungssperre

- Eine TLS-Prüfung oder ein Backup, das wegen einer anderen aktiven Aktion abgelehnt wurde (`ERR_BUSY`), hinterließ einen scheinbar aktiven Wartungslauf; alle weiteren Wartungsaktionen scheiterten bis zum Node-RED-Neustart. Behoben: Der Lauf wird erst veröffentlicht, nachdem der Operation-Coordinator ihn angenommen hat.
- Nur lesende TLS-Prüfungen enden spätestens beim Lauf-Timeout, auch wenn ein Gerät nicht antwortet.
- Dashboard 08 deaktiviert konkurrierende Wartungsschaltflächen während eines Laufs und zeigt eine abgelehnte Anfrage verständlich, z. B. *Backup nicht gestartet: TLS-Prüfung läuft bereits seit 15:37 (0/27)*.

## HTTPS-Prüfung ohne CA

Ein nur lesender `tls-plan` ohne nutzbare CA meldet Gen2+-Geräte nicht mehr pauschal als `unknown`: Eine Prüfung von Port 443 (dem Zertifikat wird nie vertraut) meldet `missing` oder `unverified`; Gen1 wird nicht geprüft.

## Prüfung

Automatisiert: Lint, Node.js-Testsuite, Release- und Datenschutzprüfung von Quellen, npm-Paket und Archiven, Prüfung der Dokumentationslinks. In der eigenen Installation zuerst je genutzter Generation ein Gerät prüfen (Lesen, Vorbereiten, Schreiben, Verifizieren, Brokerverbindung, Abonnements), bevor weitere Geräte umgestellt werden – siehe [MQTT-Anleitung](../MQTT-1.1.0.de.md).
