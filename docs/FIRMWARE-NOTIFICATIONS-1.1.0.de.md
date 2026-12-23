# Firmware-Updates und Firmware-Sammelmeldung (1.1.0)

[English](FIRMWARE-NOTIFICATIONS-1.1.0.md) · Deutsch

Wenn Shelly eine neue Firmware veröffentlicht, melden viele Geräte gleichzeitig ein Update. Bis 1.0.x erzeugte jedes Gerät einen eigenen Hinweis – eine einzige Firmware-Version konnte so zehn und mehr fast gleiche Einträge in der Hinweisliste auslösen. Ab 1.1.0 werden diese Angebote zu **einer Firmware-Sammelmeldung** zusammengefasst, und Sie legen fest, wie oft sie zur Benachrichtigung markiert wird.

Die Screenshots stammen aus einer echten Installation; Gerätenamen und IP-Adressen wurden durch Platzhalter ersetzt (`192.0.2.x` ist ein reiner Dokumentations-Adressbereich).

## Was sich ändert

![Vor 1.1.0: ein Hinweis je Gerät für dieselbe Firmware-Version](images/firmware-alerts-overview-1.1.0-before.de.png)

*Vor 1.1.0: Jedes Gerät mit Stable-Update hatte einen eigenen Eintrag unter **Aktive Hinweise**, und seine Gerätekachel wurde orange.*

Ab 1.1.0:

- **Eine Sammelmeldung** unter *Aktive Hinweise*, zum Beispiel: *Für 10 Gerät(e) sind Stable-Firmwareupdates verfügbar (Version 2.2.2). 10 Gerät(e) bieten zusätzlich eine Beta an (wird nicht automatisch installiert).* Die Meldung zeigt die Anzahl der Geräte, die Zielversionen und die gewählte Benachrichtigungshäufigkeit. Antippen öffnet die **Firmware**-Ansicht.
- **Gerätekacheln** werden nicht mehr nur wegen eines verfügbaren Stable-Updates orange. Das blaue Update-Kennzeichen (zum Beispiel `2.2.0 → 2.2.2`) bleibt auf der Kachel und in der Tabelle sichtbar.
- **Gerätedetails** zeigen den Firmware-Hinweis des Geräts weiterhin unter *Hinweise (nur Information)*.
- **Beta-Angebote** werden im Text der Sammelmeldung genannt, aber nie als Stable-Update behandelt. Freiwillig eingeschaltete Beta-Hinweise (Konfigurationsknoten → *Hinweise zu Beta-Firmware anzeigen*) behalten ihr bisheriges Verhalten (einmal je Beta-Version).
- Geräte, bei denen Firmware-Benachrichtigungen in der Kategorie oder den Geräteeinstellungen ausgeschaltet sind, gehören nicht zur Sammelmeldung.
- Firmwareprüfung, Firmware-Ansicht, Update-Berechtigung und Maintenance-Node bleiben **unverändert**. Es wird nie automatisch aktualisiert.

![Vor 1.1.0: Gerätekachel im Warnzustand wegen eines Firmware-Updates](images/firmware-device-tile-1.1.0-before.png)

*Vor 1.1.0: Allein das Firmware-Angebot setzte die Kachel in den Warnzustand („1 warning“). Ab 1.1.0 behält die Kachel das Update-Kennzeichen, zählt das Angebot aber nicht mehr als Warnung.*

## Wie oft werde ich benachrichtigt?

Konfigurationsknoten → Reiter **Allgemeine Einstellungen** → Abschnitt **Erkennung und Firmware** → **Firmware-Benachrichtigungen**:

| Einstellung | Verhalten |
|---|---|
| **Jedes Mal** | Jeder Monitor-Lauf, der noch Angebote findet, markiert die Sammelmeldung zur Benachrichtigung. |
| **Einmal am Tag** (Standard, empfohlen) | Eine neu angebotene Firmware wird sofort gemeldet; sonst höchstens einmal alle 24 Stunden, solange Updates offen sind. |
| **Einmal je neuer Firmware** | Nur eine Firmware, die vorher nicht angeboten wurde (Gerät + Stable-Version), wird gemeldet. |

Die Einstellung steuert das Feld `notify` der Sammelmeldung, das Benachrichtigungs-Flows wie `05-notify-routing.json` auswerten. Im Dashboard bleibt die Sammelmeldung sichtbar, solange Updates verfügbar sind (außer Sie quittieren sie, siehe unten). Der Zustand (welche Angebote bereits gemeldet wurden, wann zuletzt benachrichtigt wurde) wird mit dem übrigen Shelly-Admin-Zustand gespeichert und übersteht Node-RED-Neustarts.

Geräte, die ihr Update abgeschlossen haben, öffnen die Sammelmeldung nie erneut. Ein kurzzeitig nicht erreichbares Gerät behält sein letztes bekanntes Angebot und löst bei Rückkehr keine neue Benachrichtigung aus.

## Gesehen und Akzeptieren

Die Sammelmeldung hat die gewohnten Schaltflächen:

- **Gesehen** – zählt nicht mehr als Warnung; die Meldung wandert zu *Gesehene Hinweise*.
- **Akzeptieren** – entfernt die aktuelle Sammelmeldung aus allen aktiven Ansichten.

Beides gilt für die **aktuelle Firmware-Episode**. Sobald eine Firmware angeboten wird, die vorher nicht angeboten war, beginnt eine neue Episode und die Sammelmeldung erscheint wieder. Sind alle Geräte aktuell, verschwindet die Meldung und ihre Quittierung wird entfernt.

## Firmware-Ansicht

![Firmware-Ansicht mit zehn ausgewählten Updates, Stable-Ziel und Beta-Angebot](images/firmware-updates-1.1.0.de.png)

Die Firmware-Ansicht listet jedes Gerät mit Update, aktuelle und Zielversion sowie getrennt ein Beta-Angebot. Geräte auswählen, **Probelauf** ausführen, dann bei freigeschalteter Wartung **Updates ausführen**. Es gilt die Stable-Richtlinie der Maintenance-Node.

## Für Flow-Ersteller

Der Hinweis-Ausgang des Monitors enthält zusätzlich eine Observation `kind: "firmware-summary"` mit `id: "fleet:firmware-summary"`, `fleet: true`, `deviceId: "global"`, `notify`, `notificationFrequency`, `nextNotificationAt`, `title`/`titleDe`, `summaryText`/`summaryTextDe` und `firmwareSummary` (`devices`, `versions`, `latestStable`, `betaOffers`, `offers[]`). Das vollständige Beispiel steht in der [englischen Fassung](FIRMWARE-NOTIFICATIONS-1.1.0.md#for-flow-builders).

Die bisherigen `firmware-update`-Observations je Gerät werden weiterhin gesendet (Health-Ausgang, Editor-Befunde, Gerätedetails), tragen aber `"notify": false` und `"aggregatedInto": "fleet:firmware-summary"`. Ist das letzte Update installiert, wird die Sammelmeldung einmal mit `"lifecycle": "cleared"` gesendet. Flows, die nur `notify === true` weiterleiten, erhalten so eine Nachricht je Benachrichtigung statt einer je Gerät. Siehe auch [Nachrichten-API](MESSAGE-API.de.md#firmware-sammelmeldung-110).
