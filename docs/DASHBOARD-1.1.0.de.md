# Dashboard-Beispiel 08 – Rundgang (1.1.0)

[English](DASHBOARD-1.1.0.md) · Deutsch

Die Screenshots stammen aus einer echten Installation; Gerätenamen, IP-Adressen, IDs, Hostnamen und Prüfsummen sind unkenntlich gemacht. Alle Ansichten folgen dem Schalter **DE / EN** oben rechts – die Wahl gilt für alle Karten gleichzeitig und wird im Browser gespeichert. Ohne gespeicherte Wahl gilt die Browsersprache.

[`examples/08-dashboard-safe-change-tls.json`](../examples/08-dashboard-safe-change-tls.json) importieren und die benannten Link-Nodes wie in der [Beispielanleitung](../examples/README.de.md) beschrieben verbinden. Beim Aktualisieren eines bestehenden Dashboards mit **Ersetzen** importieren, damit Node-IDs und Link-Verbindungen erhalten bleiben.

## 1. Flottenübersicht

![Flottenübersicht mit Gerätekacheln, gruppiert nach Geräteart](images/fleet-overview-1.1.0.de.png)

- **Kopfbereich:** Online/Offline, eingeschaltete Ausgänge, Hinweise, verfügbare Updates, Gesamtleistung und wärmstes Gerät.
- **Schaltflächen:** *Jetzt abfragen*, *Inventar prüfen*, *Vollscan*, *Firmware prüfen* (nur lesend) und *Wartung gesperrt/freigeschaltet*. Echte Updates, Neustarts, Backups und Zertifikats-Deployments funktionieren nur bei freigeschalteter Wartung (10 Minuten).
- **Statusleisten** rechts zeigen den letzten Discovery-, Monitor- und Wartungslauf.
- **Filter und Gruppierung:** Suche nach Name, IP, Modell oder ID; Filter nach Status, Etage, Raum, Generation und Klasse; Umschalten zwischen Kacheln, Tabelle, Hinweisen und Energieansicht.
- **Jede Kachel** zeigt IP, Generation, Etage/Raum, HTTPS-Status, Leistung, Schaltflächen für die Ausgänge und Firmware. Als *Critical* markierte Geräte verlangen vor dem Schalten eine zweite Bestätigung.

## 2. Gespeicherte Sicherungen

![Gespeicherte Sicherungen mit aktuellen, veralteten und fehlenden Sicherungen je Gerät](images/stored-backups-1.1.0.de.png)

Nur lesende Übersicht aller in Node-RED gespeicherten Sicherungen, auch importierter. Älter als 30 Tage gilt als veraltet. Ein Klick auf ein Gerät listet seine Sicherungen und bietet sie für die Restore-Vorschau an. Herunterladen, Schlüssel-Export und Import gibt es bewusst nur im Node-RED-Editor – siehe [Sicherungen außer Haus](BACKUP-OFFLINE-1.1.0.de.md).

## 3. Backups für alle Geräte erstellen

![Probelauf für alle Geräte mit Ergebnis je Gerät](images/fleet-backup-plan-1.1.0.de.png)

1. Umfang wählen: nur Geräte **ohne oder mit veralteter Sicherung** oder **alle Gen2+-Geräte**.
2. Optional als kritisch markierte Geräte einschließen (zusätzliche Bestätigung) und danach aufräumen (pro Gerät nur die neuesten N Sicherungen behalten; importierte Sicherungen bleiben immer erhalten).
3. **Probelauf für alle** ausführen. Jedes Gerät zeigt, was passiert: *wird gesichert (Neustart)*, *Gen1 (kein Backup möglich)*, *Backup erst ab Firmware 2.x*, *Sicherung aktuell*, *offline* oder *kritisch – ausgelassen*.
4. Wartung freischalten, bestätigen, dass die aufgeführten Geräte nacheinander neu starten, und zweimal auf **Backups erstellen** klicken.

Native Backups setzen Gen2+-Geräte mit **Firmware 2.x oder neuer** voraus; Geräte mit Firmware 1.x zuerst aktualisieren. Gibt es nichts zu sichern, bleibt der Start-Button gesperrt und die Karte erklärt den Grund.

### Fortschritt

![Laufendes Flotten-Backup mit Fortschrittsbalken, aktuellem Gerät und Geräteliste](images/fleet-backup-progress-1.1.0.de.png)

Während des Laufs zeigt die Karte einen Fortschrittsbalken (*n von m Geräten erledigt*), aktuelles Gerät und Schritt, Zähler für erfolgreiche, fehlgeschlagene und übersprungene Geräte, eine grobe Restzeit und den Zustand jedes Geräts. **Abbrechen** sichert das aktuelle Gerät noch fertig und stoppt dann – kein weiteres Gerät startet neu.

## 4. TLS-Flottenstatus

![TLS-Flottenrollout mit letzter Prüfung und anklickbaren Zählern (englische Ansicht)](images/tls-fleet-status-1.1.0.png)

- **TLS-Status aller Geräte neu prüfen** ist nur lesend und braucht keine Freischaltung. Im Beispiel 08 läuft die Prüfung zusätzlich automatisch 2 Minuten nach dem Start und täglich um 03:30. Die Statuszeile zeigt die letzte Prüfung.
- Die Zähler sind anklickbare Filter: verifiziert, bereits sicher, vorbereitet, ohne HTTPS, nicht unterstützt, fehlgeschlagen, nicht verarbeitet, DNS-Gate, nicht verifizierbar und ohne Ergebnis. Gen1-Geräte erscheinen sofort als nicht unterstützt.
- Ohne konfigurierte CA unterscheidet die Prüfung nur *ohne HTTPS* und *HTTPS nicht verifizierbar*; ohne CA wird keinem Zertifikat vertraut.
- Zertifikate vorbereiten oder ausrollen erfordert die Wartungsfreigabe. Details: [Optionale eigene CA](OPTIONAL-CUSTOM-CA.de.md).

## 5. Firmware-Updates

![Firmware-Ansicht mit ausgewählten Updates, Stable-Ziel und Beta-Angebot](images/firmware-updates-1.1.0.de.png)

- Neue Firmware für viele Geräte erscheint als **eine Firmware-Sammelmeldung** unter *Aktive Hinweise* statt als ein Hinweis je Gerät. Antippen öffnet diese Firmware-Ansicht; Gerätekacheln behalten das blaue Update-Kennzeichen, werden aber nicht mehr nur wegen eines Stable-Updates orange. Die Gerätedetails zeigen den Hinweis unter *Hinweise (nur Information)*.
- Wie oft die Sammelmeldung zur Benachrichtigung markiert wird (*jedes Mal*, *einmal am Tag*, *einmal je neuer Firmware*), wird im Konfigurationsknoten eingestellt. **Gesehen** und **Akzeptieren** gelten, bis eine vorher nicht angebotene Firmware erscheint.
- Geräte auswählen, **Probelauf** ausführen, dann bei freigeschalteter Wartung **Updates ausführen**. Beta-Versionen werden getrennt angezeigt und unter der Stable-Richtlinie nie installiert.
- **Fortschritt während des Laufs:** Direkt unter der Aktionsleiste zeigt eine Fortschrittskarte die laufende Aktion (Firmwareupdate, Neustart oder Firmwareprüfung – auch wenn sie anderswo gestartet wurde, etwa ein geplanter Neustart), den aktuellen Schritt (*Prüfung*, *Update wird installiert*, *wartet auf Gerät* …), *n von m Geräten*, das gerade bearbeitete Gerät und die Zähler *Geprüft*, *Aktualisiert*/*Neu gestartet*, *Fehler* und *Übersprungen*. Der Balken nutzt ausschließlich die Zähler der Maintenance-Node – keine geschätzten Prozentwerte oder Restzeiten. **Abbrechen** beendet den Lauf nach dem gerade bearbeiteten Gerät.
- Solange ein Lauf aktiv ist, sind Auswahl, **Probelauf** und **Updates ausführen** gesperrt; die Schaltfläche nennt die laufende Aktion (*Neustart läuft …*), der Tooltip den Grund. Nach dem Ende bleibt die Karte 15 Minuten mit dem Ergebnis sichtbar; fehlgeschlagene Geräte zeigen ihren Grund in der Liste.

Details und Vorher-/Nachher-Screenshots: [Firmware-Benachrichtigungen](FIRMWARE-NOTIFICATIONS-1.1.0.de.md).

## 6. Wenn eine Aktion blockiert ist

Es läuft immer nur eine Wartungsaktion. Während ein Backup, eine TLS-Prüfung, eine Firmwareprüfung oder ein Update läuft, sind die übrigen Wartungsschaltflächen in der Backup- und Konfigurationszentrale deaktiviert, und ein Hinweis nennt die laufende Aktion mit Fortschritt. Wird eine Anfrage trotzdem abgelehnt (zum Beispiel weil ein anderer Flow im selben Moment eine Aktion gestartet hat), zeigt die Karte den Grund 5 Minuten lang – etwa *Backup nicht gestartet: TLS-Prüfung läuft bereits seit 15:37 (0/27)* – und die Hinweisansicht führt ihn unter *Technische Fehler*. Lesende Ansichten, Filter und Navigation bleiben verfügbar.

In der Firmware-Ansicht erscheint dieselbe Ablehnung oberhalb der Fortschrittskarte, bis die laufende Aktion endet; die Karte zeigt dann die laufende Aktion mit Fortschritt.

## Editor-Ansichten

### Konfigurationsknoten – Reiter Sicherungen

![Reiter Sicherungen im Shelly-Admin-Konfigurationsknoten (englische Ansicht)](images/config-backups-tab-1.1.0.png)

Gespeicherte Sicherung auswählen, als `.shellybackup` herunterladen, Schlüssel passwortgeschützt exportieren oder eine Sicherungsdatei zurückholen. Diese Seite schreibt nie auf ein Shelly-Gerät. Schritt für Schritt: [Sicherungen außer Haus](BACKUP-OFFLINE-1.1.0.de.md).

### Maintenance-Node – Reiter Sicherheit

![Reiter Sicherheit der Maintenance-Node mit Geräteauswahl und Passwortverwaltung (englische Ansicht)](images/maintenance-security-tab-1.1.0.png)

Geräteschutz prüfen, Gerätepasswörter setzen oder rotieren und Schutz entfernen – immer zuerst als Probelauf. Schritt für Schritt: [Reiter Sicherheit für Einsteiger](SECURITY-TAB-BEGINNER-1.0.8.de.md).
