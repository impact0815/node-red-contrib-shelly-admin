# Sicherungen außer Haus aufbewahren und wiederherstellen (1.1.0)

[English](BACKUP-OFFLINE-1.1.0.md) · **Deutsch**

Shelly Admin erstellt verschlüsselte native Gerätesicherungen und speichert sie im Node-RED-Benutzerverzeichnis (Standard: `shelly-admin/backups`). Geht dieser Rechner verloren, sind auch die Sicherungen weg. Ab 1.1.0 können Sie Sicherungen deshalb **außer Haus** aufbewahren und später wieder in Node-RED übernehmen.

> **Wichtig:** Alles auf dieser Seite betrifft nur die Sicherungsablage in Node-RED. **Kein Shelly-Gerät wird dabei verändert.** Ein Wiederherstellen auf ein Gerät ist weiterhin nicht implementiert; die Restore-Funktion bleibt eine Vorschau.

## Wo bediene ich das?

![Reiter Sicherungen im Shelly-Admin-Konfigurationsknoten (englische Ansicht)](images/config-backups-tab-1.1.0.png)


| Aufgabe | Ort | Schutz |
|---|---|---|
| Sicherung erstellen | Maintenance-Node (`msg.action = "backup"`) oder Dashboard-Beispiel 08 → *Backup- & Konfigurationszentrale* | Probelauf, Freischaltung, Bestätigung |
| Überblick: welche Geräte haben eine aktuelle Sicherung? | Dashboard-Beispiel 08 → Karte **Gespeicherte Sicherungen** oder `msg.action = "backup-list"` | nur lesend |
| Sicherungsdatei herunterladen, Schlüssel exportieren, Datei übernehmen | Node-RED-Editor → Shelly-Admin-Konfiguration → Reiter **Sicherungen** | Node-RED-Anmeldung und -Berechtigungen |

Herunterladen, Schlüssel-Export und Import sind bewusst **nur im Node-RED-Editor** möglich. Das Dashboard ist häufig ohne Anmeldung im Heimnetz erreichbar; der Editor dagegen ist durch die Node-RED-Anmeldung (`adminAuth`) geschützt. Ohne konfigurierte `adminAuth` ist auch der Editor ungeschützt – dann gilt die Absicherung des Node-RED-Rechners selbst.

## Schritt für Schritt: Sicherung außer Haus ablegen

1. Konfiguration deployen und mindestens eine Sicherung erstellen.
2. Im Editor die **Shelly-Admin-Konfiguration** öffnen (z. B. über eine Discovery-Node → Stift-Symbol neben der Konfiguration) und den Reiter **Sicherungen** wählen.
3. Unter **1 Gespeicherte Sicherung auswählen** die gewünschte Sicherung wählen. Gerät, Modell, Firmware, Datum, Größe, Verschlüsselung und Herkunft werden angezeigt.
4. Unter **2 Außer Haus sichern** auf **Sicherungsdatei herunterladen** klicken. Sie erhalten eine Datei `Gerätename_JJJJMMTT-HHMM.shellybackup`. Sie enthält die Sicherung und eine Prüfsumme, **aber nie den Schlüssel**.
5. Ist die Sicherung verschlüsselt (Standard), zusätzlich den **Wiederherstellungsschlüssel** exportieren:
   - eine Passphrase mit **mindestens 16 Zeichen** zweimal eingeben – empfohlen ist eine zufällig erzeugte, deutlich längere Passphrase aus einem Passwortmanager;
   - bestätigen, dass die Passphrase sicher notiert ist;
   - **Schlüsseldatei herunterladen** klicken. Die Felder werden danach automatisch geleert.
6. Sicherungsdatei, Schlüsseldatei und Passphrase **getrennt** aufbewahren, z. B. Dateien auf NAS bzw. USB-Stick und die Passphrase im Passwortmanager.

Ohne Schlüsseldatei **und** Passphrase ist eine verschlüsselte Sicherung nach dem Verlust von Node-RED nicht mehr verwendbar. Die Passphrase wird nirgends gespeichert und kann nicht wiederhergestellt werden.

## Schritt für Schritt: Sicherung wieder übernehmen (z. B. nach Neuinstallation)

1. Shelly Admin installieren, Konfiguration einrichten und **deployen**.
2. Reiter **Sicherungen** → **3 Sicherungsdatei übernehmen** → `.shellybackup`-Datei wählen.
3. Die Datei wird zunächst **nur geprüft** (Format, Größe, Prüfsumme). Angezeigt werden Gerät, Modell, Firmware und Datum. Ist dieselbe Sicherung bereits vorhanden, erscheint ein Hinweis.
4. Bei verschlüsselten Sicherungen die passende **Schlüsseldatei** wählen und die **Passphrase** eingeben.
5. Bestätigen, dass Gerät, Modell und Datum geprüft wurden, und **In Node-RED übernehmen** klicken. Eine Rückfrage folgt.
6. Die Sicherung erscheint danach mit dem Kennzeichen *importiert* in der Liste und im Dashboard.

Die Übernahme legt immer einen **neuen Eintrag** an; vorhandene Sicherungen werden nie überschrieben. Dieselbe Sicherung desselben Geräts wird kein zweites Mal übernommen.

## Häufige Meldungen

| Meldung | Bedeutung / Abhilfe |
|---|---|
| *Diese Konfiguration ist noch nicht deployt* | Erst deployen, dann den Reiter erneut öffnen. |
| *Keine Berechtigung* | Download, Schlüssel-Export und Übernahme brauchen Schreibrecht (`shelly-admin.write` bzw. `*`) in Node-RED. Liste und Prüfung brauchen Leserecht. |
| *Passphrase falsch oder Schlüsseldatei gehört nicht zu dieser Sicherung* | Jede Schlüsseldatei gilt nur für genau eine Sicherung (Geräte-ID und Prüfsumme). Richtige Kombination wählen. |
| *Datei beschädigt oder verändert* | Prüfsumme stimmt nicht. Andere Kopie verwenden. |
| *Für diese Sicherung liegt kein Schlüssel vor* | Der lokale Schlüssel fehlt (z. B. Schlüsselverzeichnis gelöscht). Ein Export ist dann nicht mehr möglich. |

## Technische Details

- **Dateiformat** `shelly-admin.offline-backup/1`: JSON mit Metadaten (Geräte-ID, Name, Modell, App, Firmware, Zeitstempel, Verschlüsselt-Kennzeichen), Größe, SHA-256 und Archiv als Base64. Maximale Archivgröße 16 MiB.
- **Schlüsseldatei** `shelly-admin.recovery-key/1`: lokaler Schlüssel, verschlüsselt mit `scrypt` (N=32768, r=8, p=1) und AES-256-GCM, zufälliges Salt und Nonce; an Geräte-ID und SHA-256 der Sicherung gebunden.
- **Admin-Endpunkte** (nur Editor, nie über `httpNode`): `POST /shelly-admin/config/:id/backup/{list|inspect}` mit `shelly-admin.read`, `POST …/backup/{download|recovery|import}` mit `shelly-admin.write`. Zusätzlich verlangt: `X-Requested-With: XMLHttpRequest`, gleiche Herkunft (`Origin`/`Referer`, `Sec-Fetch-Site`) und `Cache-Control: no-store` in der Antwort. Fehler werden nur als Code (`ERR_…`) gemeldet.
- **Nachrichten-API** `backup-list` (Maintenance-Node, nur lesend): siehe [Nachrichten-API](MESSAGE-API.de.md#maintenance-node). Liefert nur Metadaten – keine Archivinhalte, Schlüssel, Dateinamen oder Pfade.
- Der Editor hält eine gewählte Sicherungsdatei nur im Arbeitsspeicher des Browsers, bis sie übernommen oder der Dialog geschlossen wird. Passphrasen werden weder gespeichert noch protokolliert.

## Testumfang

Automatisiert getestet (synthetische Daten): Export, Schlüssel-Export, Prüfung, Übernahme nach Bestätigung, falsche Passphrase, fehlender Schlüssel, Duplikat, Berechtigungstrennung, Herkunftsprüfung, Neuinstallation (Repository gelöscht und neu angelegt), Dashboard-Übersicht. **Nicht** automatisiert getestet: Bedienung im echten Browser und in einer realen Node-RED-Installation sowie das Wiederherstellen auf ein Gerät (nicht implementiert).

## Sicherungen löschen

Im Editor unter **Sicherungen** können einzelne oder alle lokalen Backups nach Bestätigung gelöscht werden. Standardmäßig bleibt mindestens eine Sicherung je Gerät erhalten. Für „Alle löschen“ muss der Schutz deaktiviert und `DELETE ALL` eingegeben werden. Lokale Archiv- und Schlüsseldateien werden entfernt; externe Exporte bleiben erhalten.
