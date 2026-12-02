# @impact0815/node-red-contrib-shelly-admin 1.0.3

## Zweck

1.0.3 behebt auf Basis von 1.0.2 den Dashboard-Kanalpfad für passwortgeschützte Geräte. Discovery und Monitoring verwendeten die Zugangsdaten der Config-Node bereits korrekt; das mitgelieferte Dashboard rief Kanalzustand, Kanalnamen und Schaltbefehle jedoch über eine normale Node-RED-HTTP-Request-Node ab. Diese Direktanfragen umgingen den gemeinsamen Credential-Resolver und konnten deshalb bei allen Geräten Anmeldefehler anzeigen.

## Fix

- Das mitgelieferte Dashboard leitet Kanalabfragen für Gen1 und Gen2+ durch die neue Node `shelly-admin-request`.
- Die Node verwendet die gewählte `shelly-admin-config`-Runtime und damit Standard-Zugangsdaten, gerätespezifische Credential-Profile, Digest-/Basic-Authentifizierung, Protokoll-/TLS-Einstellungen, Timeout-Regeln und Request-Serialisierung gemeinsam mit Discovery und Monitoring.
- Gen1 verwendet authentifizierte Aufrufe von `/status`, `/settings` und `/relay/{id}`.
- Gen2+ verwendet authentifizierte RPCs `Shelly.GetStatus`, `Shelly.GetConfig` und `Switch.Set`.
- `WWW-Authenticate` wird unabhängig von Groß-/Kleinschreibung nach Verfahren ausgewertet. `Basic realm="Shelly"` erzeugt mit den Zugangsdaten der vorhandenen Config-Node eine korrekte Basic-Authorization-Anfrage; nur eine echte Digest-Challenge erreicht die Digest-Implementierung.
- Mehrere Challenges werden ausgewertet, ohne Kommas in Anführungszeichen falsch zu trennen. Eine gültige Digest-Challenge wird bevorzugt, Basic wird verwendet, wenn es verfügbar ist, und eine fehlerhafte Digest-Challenge blockiert keine gültige Basic-Alternative.
- Fehlerhafte unterstützte Challenges und ausschließlich unbekannte Verfahren liefern eindeutige, geheimnisfreie Fehlercodes. Passwörter und Authorization-Werte erscheinen niemals in öffentlichen Fehlermeldungen oder Logs.
- Ist keine Config-Node ausdrücklich gewählt und existiert genau eine deployte Shelly-Admin-Konfiguration, wird sie automatisch verwendet. Bei mehreren Konfigurationen muss die gewünschte Config-Node im Editor gewählt werden.
- Nach einem erfolgreichen Statusabruf aktualisiert das Dashboard `channels` und `channelsAt` und löscht den vorherigen `channelsError`.

## Fehlerbehandlung

Nicht erfolgreiche HTTP-Statuscodes werden jetzt vor dem JSON-Parsing ausgewertet. Insbesondere bleibt eine Klartext- oder HTML-Antwort mit HTTP 401 ein Authentifizierungsfehler und wird nicht mehr zum sekundären, irreführenden `JSON parse error` der generischen HTTP-Request-Node.

Während einer transienten Reboot-/Shutdown-Antwort bleiben vorhandene Kanalwerte weiterhin erhalten. Erwartete Request-Fehler werden strukturiert als `msg.error` und `msg.statusCode` ausgegeben, damit das Dashboard den tatsächlichen Zustand ohne Verlust des Message-Kontexts anzeigen kann.

## Upgrade

1. Node-RED-Benutzerverzeichnis bzw. Docker-`/data` sichern und den aktuellen Dashboard-Flow exportieren.
2. `@impact0815/node-red-contrib-shelly-admin@1.0.3` oder das mitgelieferte TGZ installieren und Node-RED neu starten.
3. Die vorhandene `shelly-admin-config`-Node und ihre gespeicherten Zugangsdaten behalten.
4. Den alten importierten Dashboard-Tab durch `08-dashboard-safe-change-tls-1.0.3.json` ersetzen.
5. Die Node **Shelly HTTP (authentifiziert)** öffnen. Bei mehreren Shelly-Admin-Konfigurationen die richtige auswählen; bei genau einer Konfiguration erfolgt dies automatisch.
6. Vor einem Schaltbefehl je einen Gen1- und Gen2+-Lesezugriff testen.

## Prüfgrenze

Automatisierte Tests decken authentifizierten Gen1-/Gen2+-Transport für Status, Konfiguration und Schalten, Basic- und Digest-Challenges, gemischte/mehrfache Challenges, fehlerhafte und nicht unterstützte Challenges, gemeinsame Credential-Auflösung, 401-Auswertung vor dem JSON-Parsing, Dashboard-Verdrahtung und das Löschen eines Kanalfehlers nach erfolgreicher Abfrage ab. Im Build-Container war kein Hardware-in-the-loop-Test mit echten Shelly-Geräten möglich. Vor breiter Nutzung genau ein unkritisches, physisch erreichbares Gerät testen.
