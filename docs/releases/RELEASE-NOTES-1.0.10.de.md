# @impact0815/node-red-contrib-shelly-admin 1.0.10 – MQTT-Konfigurationsverwaltung

Neue MQTT-Standardisierung für Gen2+: globale Broker-Adresse/Port (optional aus sichtbarer Node-RED-Broker-Konfiguration), stabile Client-ID, automatische eindeutige Prefixe, feldweise Overrides pro Gerät, Herkunft und Ist/Soll-Vorschau. Schreiben nur nach Bestätigung, erneuter Prüfung des Ist-Zustands, differenziellem MQTT.SetConfig, separat bestätigtem Neustart und Prüfung des MQTT-Verbindungszustands. Passwortrotation, Dashboard und Schaltfunktionen bleiben unverändert; Kategorien gehören nicht zur MQTT-Vererbung. Gen1 ist für diese Funktion nicht schreibfähig.

**PREVIEW · UNGETESTET:** MQTT-Benutzername/Passwort, TLS und Client-Zertifikate werden nicht geschrieben. Keine reale Geräteabnahme und keine Veröffentlichung behauptet. Details und Freigabekriterien stehen in [der Anleitung](../MQTT-1.0.10.de.md).

### Korrekturbau 1.0.10 (13.12.2026)

- HTTP-Freigabe und HTTP-Fallback der Wartung von „Einstellungen“ nach „Sicherheit“ verschoben; bestehende Feld-IDs und Passwortrotation unverändert.
- Fehlende Lokalisierung der Wartungsdetails und Statusanzeige ergänzt sowie MQTT-Config-Editor, Optionen, Hinweise, Bestätigungen und Ergebnisse durchgängig über `en-US`/`de` lokalisiert.
- MQTT-Ist-Abfrage von unvollständigem/ungültigem Sollzustand getrennt. Eine reine Ist-Vorschau kann niemals eine Schreibfreigabe erzeugen. Broker-Server/Port bleiben bis Speichern/Deploy ein Editorentwurf.
- Ergebnisbox um aktuelle Zeit, letzte Abfrage, Auswahl, Schreibberechtigung, Ablauffrist, bereinigte Ist-Werte, Sollvergleich und gerätespezifische Zustände/Fehler ergänzt; Regressionstests erweitert.
- Dieser Korrekturbau ist **nicht veröffentlicht**. Manuelle Node-RED-Sprach- und echte MQTT-Gerätetests bleiben ausstehend.

### Weitere Editor- und Ist-Abfrage-Korrekturen (13.12.2026)

- Das **gespeicherte Message-API-Passwort** aus den allgemeinen Wartungseinstellungen unter Sicherheit verschoben, ohne den verschlüsselten Credential-Namen oder die einmalige 1.0.8-Passwortrotation zu verändern.
- MQTT-Ist-Abfrage trennt ungültigen Soll-Broker von echten RPC-Fehlern. Bei MQTT.GetStatus-Fehler bleiben erfolgreich gelesene GetConfig-Werte sichtbar, aber Schreiben gesperrt. Ungültige Overrides nicht ausgewählter Geräte verhindern keine Ist-Abfrage; globale Topic-Eindeutigkeit bleibt bevorzugt.
- MQTT-Geräteauswahl mit Raum/Etage, kombinierbaren zweisprachigen Filtern inklusive „Nicht zugeordnet“, beibehaltener Auswahl und Zählern. Zusätzliche Regression-Gates; reale Hardware- und Node-RED-Editor-Abnahme weiterhin offen.

### Editor-Platzierung, effektive MQTT-Werte und Statusaktualisierung (Entwicklungskandidat, 13.12.2026)

- In Maintenance-**Settings** stehen nur reguläre Wartungsaktionen. Gespeicherte Freigabe aller Geräte, Dry-run und Fail-fast sowie Message-API-Passwort, Passwort- und Transportoptionen befinden sich unter **Sicherheit**. Gespeicherte `auth-*`-Standardaktionen bleiben für Nachrichten kompatibel, werden aber nicht mehr im allgemeinen Aktionsfeld angeboten. Doppelte HTTP-Schalter entfernt.
- Eigener Konfigurationsreiter **Sicherheit** für Zugangsdaten, TLS und PKI-Zertifikatsverwaltung. Bestehende verschlüsselte Credentials, IDs, Passwortrotation und Dashboard unverändert.
- MQTT-Overrides zeigen Ja/Nein, vollständigen Host:Port, aufgelöste gerätespezifische Topic-Prefixe, Herkunft und letzten Ist-Wert. Nach jedem Schreibversuch werden Ist-Konfiguration und Brokerstatus erneut gelesen; Gerät, Verifikation, Neustartstatus und Zeitpunkt werden angezeigt. Scheitert die Nachabfrage, bleibt das Schreibergebnis sichtbar.
- Regressionstests und zweisprachige Dokumentation ergänzt. Keine Veröffentlichung oder reale Geräteabnahme.

### Sichtbarer MQTT-Abfragestatus (1.0.10-Entwicklungskandidat, 13.12.2026)

- **Ist-Zustand lesen / Vorschau** zeigt unmittelbar unter den Buttons einen Spinner mit „Lese MQTT-Konfiguration …“, danach eine deutliche grüne, gelbe oder rote Ergebnisbox mit Zeitpunkt und Gerätenamen. Vorherige Ergebnisse sind während einer neuen Abfrage als veraltet markiert.
- Die Anzeige enthält echte, nicht geheime `MQTT.GetConfig`-Ist-Werte, den Brokerstatus aus `MQTT.GetStatus` (verbunden, getrennt oder unbekannt), Soll-Ist-Abweichungen bei gültiger Sollkonfiguration und Erfolgs-/Fehlerzahlen pro Gerät. Gerätefehler haben verständliche Hinweise und aufklappbare Fehlercodes; Transportfehler zeigen zusätzlich den HTTP-Status.
- Teilergebnisse, unbekannter Brokerstatus, ungültige Sollvorgaben, nicht unterstützte Geräte und Anfragefehler werden nicht als uneingeschränkt erfolgreiche Prüfung dargestellt. **Lesen** ruft kein `SetConfig` auf; die vorhandenen Schreibsicherungen bleiben bestehen. Automatische UI-/Locale-/Lese-Regressionstests sind enthalten. Browser- und Hardware-Abnahme stehen weiterhin aus.

### MQTT generation and persistence follow-up

Der Reiter heißt MQTT-Einstellungen / MQTT Settings. Reines Lesen erzeugt keine Schreibfreigabe; die getrennte Schreibvorschau verwendet nur deployte Werte. Gen2–4 verwendet MQTT-RPC, bestätigte unterstützte Gen1-Modelle verwenden authentifizierte /shelly-, /settings- und /status-Zugriffe mit eingeschränkten Feldern und Identitätskontrolle. Unbekannte/ungeeignete Varianten bleiben ohne Schreibfreigabe. Dateinamen bleiben unverändert; Hardware-Abnahme und Veröffentlichung stehen aus.

#### MQTT-Korrektur Device Name (13.12.2026)
- Gerätekonfigurierten Shelly-Namen vor Inventar- und Anzeigenamen aus Gen2+-RPC beziehungsweise Gen1-/settings lesen; technische ID nur als gewarnten letzten Fallback und automatische Eindeutigkeit deterministisch anwenden.
- Bereits konfigurierte, passende Topic-Prefixe (einschließlich Groß-/Kleinschreibung) und Client-IDs erhalten; Editor-/Runtime-Vorschau und explizite Overrides abgleichen.
- Hostname/IP-Brokeralias als ungeprüft kennzeichnen und Schreibfreigabe vor Klärung verhindern; Gen1-MQTT-ID-Semantik bleibt erhalten. Hardware-/Browser-Gates bleiben separat erforderlich.
