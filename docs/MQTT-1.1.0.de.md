# MQTT-Verwaltung 1.1.0 – Bedienungsanleitung

Diese Anleitung beschreibt die MQTT-Verwaltung im Tab **MQTT-Einstellungen** des Shelly-Admin-Konfigurationsknotens: ein flottenweiter MQTT-Standard, optionale gerätespezifische Overrides, ein rein lesender Ist/Soll-Vergleich und ein abgesicherter, ausdrücklich zu bestätigender Schreibpfad.

Bestehende Flows für Dashboard, Schalten, geplante Neustarts sowie Geräteauthentifizierung/Passwortrotation sind davon unabhängig und bleiben unverändert.

## 1. Unterstützte Geräte

| Generation | Schnittstelle | Schreibbare Felder |
|---|---|---|
| Gen2, Gen3, Gen4 | RPC `MQTT.GetConfig`, `MQTT.SetConfig`, `MQTT.GetStatus`; Gerätename aus `Sys.GetConfig` (Ersatz: `Shelly.GetDeviceInfo`) | MQTT aktiv, Server, Client-ID, Topic-Präfix, MQTT Control, RPC über MQTT, RPC-Benachrichtigungen, Statusbenachrichtigungen |
| Gen1 (nur freigegebene Modellcodes) | Authentifiziertes HTTP `/shelly`, `/settings`, `/status` | MQTT aktiv (`mqtt_enable`), Server (`mqtt_server`), MQTT-ID (`mqtt_id`, zugleich die Topic-Identität unter `shellies/`) |
| Gen1 mit unbekanntem Modellcode | nur lesend | keine – mit lokalisiertem Hinweis „Modell nicht unterstützt“ |
| Unbekannte Generation | – | nicht in der MQTT-Auswahl |

**Nie geschrieben:** MQTT-Benutzername/-Passwort, TLS (`ssl_ca`) und Client-Zertifikate (`use_client_cert`). Sie erscheinen in Vorschauen als *experimentell*; vorhandene Werte am Gerät bleiben bei den Teilaktualisierungen unberührt. Geheimnisse werden weder in Vorschauen noch in Logs angezeigt.

Offizielle API-Dokumentation: <https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/Mqtt/> und <https://shelly-api-docs.shelly.cloud/gen1/>.

## 2. Flottenstandard festlegen

1. Shelly-Admin-**Konfiguration** öffnen → **MQTT-Einstellungen**.
2. **Broker:** eine in Node-RED vorhandene `mqtt-broker`-Konfiguration auswählen (übernommen werden *nur Host und Port* – nie Zugangsdaten, TLS oder Zertifikate) oder Host und Port manuell eintragen.
3. **Profil:** *Standard* (MQTT, MQTT Control, RPC über MQTT und Statusbenachrichtigungen an; RPC-Benachrichtigungen aus), *Nur Monitoring* (ohne Control/RPC) oder *Benutzerdefiniert*.
4. **Topic-Syntax:** `shellies/{deviceName}`, `shellies/{deviceId}`, `shellies/{floor}/{deviceName}`, `{deviceId}` oder ein eigenes Muster mit diesen Platzhaltern. Namen werden in Kleinbuchstaben/ASCII mit Bindestrichen umgewandelt (`Küche Licht` → `kueche-licht`); erzeugte Duplikate erhalten ein stabiles Geräte-ID-Suffix, manuelle Kollisionen werden abgelehnt.
5. **Geräte-Overrides:** Für ein Feld **Global / Automatik** abwählen, um einen eigenen Wert zu setzen; **Auf Standard zurücksetzen** entfernt die lokalen Werte im Editor-Entwurf. Kategorien sind nicht Teil des MQTT-Vererbungsmodells.
6. Broker freigeben (Abschnitt 3), dann **Aktualisieren** und **Deploy**.

### Regeln für Gerätenamen und Identität

- Der Platzhalter `{deviceName}` verwendet den **am Shelly konfigurierten** Namen (Gen2+: `Sys.GetConfig.device.name`; Gen1: `/settings.name`), danach den gespeicherten Inventarnamen, den lokalen Anzeigenamen und den Hostnamen. Ein Dashboard-Anzeigename (z. B. „XBox“) ist lokale Node-RED-Information und wird nie auf den Shelly geschrieben – soll das Topic ihm folgen, den Namen am Gerät selbst setzen.
- Ist nur die Geräte-ID bekannt, markiert die Vorschau einen *Namens-Fallback* und bietet kein Schreiben an, bis der Name auflösbar ist oder ein manuelles Topic-Override gesetzt wurde.
- Ein vorhandenes gleichwertiges Präfix (nur Groß-/Kleinschreibung verschieden) und die vorhandene Client-ID bleiben unverändert, damit bestehende Abonnements nicht brechen (Herkunft `existing`).
- Ein geändertes Topic-Präfix kann Anpassungen an Abonnements in Node-RED und anderen MQTT-Clients erfordern.

## 3. Freigegebene Broker

Direkt unter Host und Port befindet sich der Bereich **Freigegebene Broker**.

- Die Liste ist **standardmäßig leer**, bei Neuinstallationen wie bei Updates. Das Paket enthält keine Brokeradressen.
- In Node-RED gefundene Broker sind nur Vorschläge; sie werden **nie automatisch freigegeben**.
- Freigeben: Host und Port prüfen, *Ich vertraue diesem Broker (Host und Port)* anhaken, **Aktuelles Ziel freigeben** klicken, danach **Aktualisieren** und **Deploy**.
- Eine Freigabe gilt für genau dieses `Host:Port`. Unterschiedliche Schreibweisen desselben Brokers (Hostname oder IP, DNS-Aliase) gelten **nicht** als gleich – jedes tatsächlich genutzte Ziel freigeben.
- Eine Freigabe ist erforderlich, sobald ein Schreibvorgang **MQTT einschaltet** oder **den Server ändert**. Das Backend prüft dies beim Vorbereiten der Schreibvorschau und erneut unmittelbar vor dem Schreiben jedes Geräts. Eine entfernte (und deployte) Freigabe sperrt weitere Schreibvorgänge zu diesem Ziel.
- Reine Ist-Abfragen benötigen nie eine Freigabe.

## 4. Lesen, vorbereiten, schreiben

| Schritt | Schaltfläche | Wirkung |
|---|---|---|
| 1 | **Ist-Zustand lesen / Vorschau** | Nur lesend. Zeigt je Gerät MQTT-Istwerte, Brokerverbindung, Sollwerte und Unterschiede. Schaltet nie das Schreiben frei. |
| 2 | **Schreibvorschau vorbereiten (deployte Werte)** | Verwendet ausschließlich die *deployten* Einstellungen. Liefert eine einmalige, 5 Minuten gültige Freigabe, wenn alle ausgewählten Geräte lesbar, unterstützt und zulässig sind. |
| 3 | **Bestätigt schreiben / verifizieren** | Fragt nach Bestätigung – zusätzlich gesondert bei Brokerwechsel und erforderlichem Neustart –, schreibt nur abweichende Felder und liest das Gerät danach erneut. |

Ist **Bestätigt schreiben / verifizieren** deaktiviert, steht der Grund direkt unter den Schaltflächen und als Tooltip, zum Beispiel:

| Grund | Abhilfe |
|---|---|
| Schreiben nicht vorbereitet | *Schreibvorschau vorbereiten* für die ausgewählten Geräte ausführen. |
| Reine Ist-Abfrage | Die letzte Aktion war lesend; Schreibvorschau vorbereiten. |
| Ungespeicherte Editor-Änderungen | Zuerst **Aktualisieren** und **Deploy**. |
| Broker nicht freigegeben | Ziel unter *Freigegebene Broker* freigeben, Aktualisieren, Deploy. |
| Gerät nicht vollständig lesbar | Konfiguration oder Brokerstatus nicht lesbar; Erreichbarkeit und Authentifizierung prüfen. |
| Modell/Generation nicht unterstützt | Gerät abwählen. |
| Namens-Fallback | Gerätenamen am Shelly oder manuelles Topic-Override setzen. |
| Ungültiges deploytes Ziel | Host, Port, Präfix oder Override korrigieren, Aktualisieren, Deploy. |

Dieselben Codes liefert der Server in der Vorschau-Antwort als `blockedReasons`.

### Brokerwechsel

Enthält die Vorschau einen Serverwechsel (z. B. `192.0.2.11:1883` → `broker.example:1883`), zeigt sie einen Hinweis auf einen *möglichen Alias*; das Schreiben erfordert dann eine **zusätzliche Bestätigung** mit allen betroffenen Geräten sowie altem und neuem Ziel. Die Anwendung kann nicht nachweisen, dass zwei Adressen denselben Broker erreichen; DNS/Netzwerk vor dem Bestätigen selbst prüfen.

### Während und nach dem Schreiben

- Jedes Gerät wird unmittelbar vor dem Schreiben erneut gelesen. Haben sich Konfiguration, Name, IP oder Identität seit der Vorschau geändert, wird es übersprungen (`ERR_MQTT_STALE`, `ERR_MQTT_TARGET_CHANGED`).
- Bei Gen1 wird die Identität direkt vor der `/settings`-Anfrage erneut über `/shelly` geprüft.
- Meldet das Gerät einen erforderlichen Neustart, erfolgt dieser nur mit der gesonderten Neustart-Bestätigung; sonst lautet das Ergebnis `restart-required`.
- Ergebnisse je Gerät: `verified`, `broker-disconnected`, `drift`, `verification-pending`, `restart-required` oder `error` mit Code. Ein erfolgreicher Schreibvorgang beweist keine Brokerverbindung – diese wird gesondert über den Status geprüft.
- Nach jeder Schreibantwort liest der Editor die Geräte erneut und zeigt die aktuellen Werte. Jeder weitere Schreibvorgang braucht eine neue Vorschau.
- Teilfehler betreffen nur die jeweiligen Geräte. Es gibt kein automatisches Rollback; das Ergebnis enthält die vorherigen, nicht geheimen Werte für eine manuelle Wiederherstellung.

## 5. Empfohlene Prüfung in der eigenen Installation

Automatisierte Tests ersetzen keine Prüfung mit echten Geräten und Brokern:

1. Hardwaretest mit je einem Gerät pro genutzter Generation (Gen1 und Gen2+): Lesen, Vorbereiten, Schreiben, Verifizieren, Brokerverbindung und Topic-Abonnements.
2. Dabei eine Änderung mit erforderlichem Neustart und ein vorübergehend nicht erreichbares Gerät einbeziehen.
3. Editor auf Deutsch und Englisch prüfen (Browser- bzw. Node-RED-Sprache).
4. Erst danach weitere Geräte in kleinen Gruppen umstellen.

## 6. Fehlerbehebung

- **Nach Installation einer neuen Paketversion keine Änderung sichtbar:** Node-RED behält das bereits geladene Modul im Speicher. Node-RED neu starten (Docker: `docker restart <Container>`) und den Editor neu laden.
- **`ERR_MQTT_SERVER`:** Das *Soll*-Brokerziel fehlt oder ist ungültig; Ist-Abfragen funktionieren trotzdem.
- **Konfiguration gelesen, Status nicht verfügbar:** `MQTT.GetConfig` war erfolgreich, `MQTT.GetStatus` nicht; für dieses Teilergebnis wird kein Schreiben angeboten.
- **`ERR_MQTT_BROKER_CHANGE_CONFIRM`:** Die Bestätigung des Brokerwechsels fehlte.
- **`ERR_MQTT_BROKER_NOT_TRUSTED`:** Die Freigabe wurde nach der Vorschau entfernt oder die deployte Liste enthält nicht exakt dieses Ziel.
