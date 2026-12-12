# Geräte-Authentifizierung — 1.0.8

**Neu im Maintenance-Reiter „Security“ („Secret“)?** Zuerst die [deutsche Schritt-für-Schritt-Anleitung für Einsteiger](SECURITY-TAB-BEGINNER-1.0.8.de.md) oder die [englische Standardversion](SECURITY-TAB-BEGINNER-1.0.8.md) lesen. Die folgenden Sicherheitsregeln und der Nachrichtenvertrag bleiben erhalten.

Verwaltet **lokale Shelly-Geräteauthentifizierung** (Gen1 bis Gen4, soweit Firmware und API es erlauben), ausdrücklich **nicht** MQTT, WLAN oder Cloud. Bestehende Node-IDs, Config-Nodes, Zuordnungen, Gerätekategorien, Räume, Etagen, Monitoring und Wartungsaktionen bleiben erhalten. Die Funktionen befinden sich in der bestehenden Maintenance-Node.

## Sicherheitsregeln

1. Zuvor Node-RED-Credential-Speicher und Verschlüsselungsschlüssel sichern; Gerätezugriff und Wiederherstellung vor Ort sicherstellen. Andere Integrationen benötigen ggf. neue Zugangsdaten.
2. Zuerst ein einzelnes Testgerät verwenden. Bevorzugt zertifikatgeprüftes HTTPS konfigurieren. Für absichtlich als HTTP konfigurierte Geräte ist `allowHttp:true` im isolierten vertrauenswürdigen LAN erforderlich. Der separate Schalter **„Wenn kein HTTPS verfügbar, dann Fallback auf HTTP“** (`fallbackToHttp:true`) probiert bei Auto-/HTTPS-Konfiguration ohne zuvor verifizierten HTTPS-Endpunkt zuerst geprüftes HTTPS. Nur bei einem Verbindungsfehler wird HTTP zugelassen, nie bei Zertifikats-, Identitäts-, Authentifizierungs-, API- oder HTTP-Statusfehlern. Einmal gewählt, bleibt der Transport für den gesamten Lauf einschließlich Schreib- und Nachprüfschritten fest gebunden. Beide Schalter sind standardmäßig aus. Über HTTP werden Passwörter unverschlüsselt übertragen.
3. Neues Gerätepasswort im Reiter **Sicherheit** der bereits deployten Maintenance-Node zweimal eingeben; **weder speichern noch deployen**. Niemals in `msg`, Dashboard, Debug, Beispielen oder Logs. Ein gemeinsames Standardpasswort für mehrere Geräte erhöht das Schadensausmaß bei Kompromittierung.
4. Stabile Geräte-IDs/IPs im Geräteauswahlfeld kommasepariert oder zeilenweise auswählen. Ohne Auswahl nur mit `allowAll: true`; standardmäßig Dry Run. Für Änderungen `confirm: true`; beim Entfernen zusätzlich `confirmRemove: true` und beim Entfernen auf allen Geräten wörtlich `confirmAllRemove: "REMOVE AUTHENTICATION FROM ALL DEVICES"`.
5. Gerätweise, ohne parallele Änderung: `auth-audit` prüft den Status, `auth-set` setzt das Passwort nur auf bisher ungeschützten Geräten, `auth-set-default` weist gezielt das gemeinsame Passwort nur ungeschützten Geräten zu, `auth-rotate` rotiert nur geschützte Geräte, `auth-remove` entfernt Schutz nur von geschützten Geräten. Unbekannter Zustand oder fehlende Fähigkeit: sicher abbrechen statt raten.
6. Erfolg erst nach Statusprüfung, Authentifizierungsprobe mit neuen Zugangsdaten und Prüfung, dass anonyme bzw. alte Zugangsdaten abgelehnt werden und Sicherung im Node-RED-Credential-Speicher. Bei Teilerfolgen liefert jedes Gerät einen eigenen Status; `verified-credential-save-failed` erfordert manuelle Wiederherstellung. Secrets/Hashes/Antwortinhalte gelangen nicht in Resultat, Fortschritt oder Debug.

**Warnung bei Passwort setzen, Standardpasswort setzen oder Passwort rotieren:** Andere Shelly-Nodes und Integrationen, die unabhängig von Shelly Admin auf dieselben Geräte zugreifen, müssen ihre gespeicherten Zugangsdaten ebenfalls **zeitnah** auf das neue Passwort umstellen. Das geschieht durch Shelly Admin **nicht automatisch**. Wiederholte Zugriffsversuche mit dem alten Passwort können zu unerwartetem Verhalten, **HTTP 429 (zu viele Anfragen)** und zeitweiser **Unerreichbarkeit** führen. Der Zusammenhang mit HTTP 429 ist als mögliches Risiko zu verstehen, nicht als nachgewiesene alleinige Ursache. Die Warnung erscheint im Security-Reiter und vor jeder echten Passwortänderung in der Bestätigung; für Aktionen über `msg.action` gilt sie ebenfalls, dort ohne interaktiven Dialog.

## Beispiel ohne Zugangsdaten

Der standardmäßig deaktivierte Schalter **„Neues Passwort auch in Config übernehmen“** steht nur bei **„Passwort rotieren“ + „Alle erkannten Geräte“** zur Verfügung (`updateConfigPassword:true` in der Nachrichten-API). Das allgemeine Config-Passwort wird erst gespeichert, wenn alle ausgewählten Geräte erfolgreich rotiert und verifiziert sowie die gerätespezifischen Credentials gesichert wurden. Bei Teilerfolg oder übersprungenen Geräten bleibt es unverändert. Profile und IDs bleiben erhalten. Die bisherige geräteweise Rotation wurde laut Nutzer erfolgreich an der gesamten Flotte getestet; die neue Config-Übernahme und ihre Neustartpersistenz benötigen noch eigene Praxisabnahme. Siehe [Nachrichtenvertrag](DEVICE-AUTH-MESSAGE-API-1.0.8.de.md).

```json
{"action":"auth-audit","devices":["shelly-test-01"],"dryRun":true}
```

Nach Eingabe des Passworts im Credential-Feld der Node und Test an einem einzelnen wiederherstellbaren Gerät:

```json
{"action":"auth-set","devices":["shelly-test-01"],"dryRun":false,"confirm":true,"allowHttp":false,"fallbackToHttp":false}
```

Für ein Gerät ohne erreichbaren HTTPS-Endpunkt in einem isolierten vertrauenswürdigen LAN im Security-Reiter den separaten Fallback-Schalter aktivieren oder `"fallbackToHttp":true` senden. Die Rückgabe zeigt `transport:"http"` und `httpFallback:true`, wenn der Fallback benutzt wurde; Credentials werden dabei nicht ausgegeben. Die genaue Firmware-Abgrenzung muss mit echter Hardware bestätigt werden.

Vor dem Einsatz auf weiteren Geräten müssen die jeweilige Shelly-Firmware (besonders Gen1 POST `/settings/login`, Gen2+ `Shelly.SetAuth`, Deaktivierung), TLS/HTTP und der Credential-Neustart mit echten Testgeräten validiert werden. Die Funktion wurde in 1.0.8 veröffentlicht und nicht auf echter Hardware verifiziert. Verbindlich vor Release: `npm run release:build` inklusive Quellcode-/npm-Pack-/ZIP-/Secret-/Privacy-Prüfung.

Offizielle API-Dokumentation: https://shelly-api-docs.shelly.cloud/gen1/ und https://shelly-api-docs.shelly.cloud/gen2/General/Authentication/

## Security-Tab / Message-API

Der separate Security-Reiter bietet Authentication overview, Password management und Execution & verification. Der [vollständige Nachrichtenvertrag](DEVICE-AUTH-MESSAGE-API-1.0.8.de.md) beschreibt auch die lesende Aktion `auth-verify` und alle drei Ausgänge.

### Security-Oberfläche: Passwortbestätigung und sichere Geräteauswahl

Der Maintenance-Reiter **Sicherheit** verwendet durchgehend die Sprache von Node-RED/Browser (Deutsch oder Englisch) für Überschriften, Aktionen, Beschreibungen und Fehler. **Passwort setzen** betrifft nur gezielt ausgewählte, bisher *ungeschützte* Geräte. **Standardpasswort setzen** vergibt bewusst ein gemeinsames Passwort an ausgewählte *ungeschützte* Geräte (auch bei ausdrücklich gewählter Gesamtauswahl). **Passwort rotieren** betrifft ausschließlich bereits *geschützte* Geräte mit gültigen bisherigen Zugangsdaten. Bei gemischter Auswahl wird der Status geräteweise geprüft: unpassende Geräte werden übersprungen, unbekannte Zustände sicher abgewiesen. Entfernen erfordert zusätzliche Bestätigung; Prüfen und Verifizieren sind nur lesend.

Bei **Passwort setzen**, **Standardpasswort setzen** und **Passwort rotieren** im Security-Reiter das neue Passwort zweimal identisch eingeben. Zunächst ein einzelnes Testgerät auswählen, **Probelauf** aktiviert lassen und **Ausführen** klicken — **kein vorheriges Speichern oder Deployen des Passworts**. Ergebnis prüfen, dann Probelauf deaktivieren und die echte Änderung ausdrücklich bestätigen. Das neue Passwort geht ausschließlich über einen berechtigungsgeschützten Node-RED-Admin-Endpunkt, nie als Flow-Eigenschaft, `msg.payload`, Dashboard-Wert oder Debug-Ausgabe. Die Eingaben werden nach einem echten Versuch bzw. beim Schließen gelöscht. Der Node-RED-Editor muss für die geschützte Übertragung über **HTTPS** erreichbar sein. Nur die separate Nachrichten-API verwendet weiterhin das zuvor sicher gespeicherte und deployte Maintenance-Credential; per Nachricht sind Passwörter verboten. Prüfen, Verifizieren und Entfernen erfordern kein neues Passwort.

Die Security-Oberfläche nutzt begrenzte responsive Breiten; lange Labels und Hilfetexte brechen um, statt Dropdowns zu überlagern. Der gelbe Hinweis zur optionalen Config-Passwortübernahme nimmt die ganze verfügbare Breite ein. Status- und Security-Ausgaben lassen sich markieren und über „Status kopieren“ als Text kopieren. Bei laufender Markierung wird die automatische Statusaktualisierung ausgesetzt.

**Wichtig:** Der Security-Reiter verwendet jetzt ausschließlich das gerade eingegebene, einmalige Zielpasswort; Speichern oder Deployen vor Execute ist nicht nötig. Ist es mit dem verifizierten aktuellen Gerätepasswort identisch, erscheint `skipped-unchanged`; ist das aktuelle Passwort nicht verifizierbar, `ERR_AUTH_CURRENT_CREDENTIAL`. Die separate Message-API verwendet weiterhin das zuvor deployte Credential.

Länge, Zeichen/Kodierung und Qualitätsregeln erläutert die [Passwortrichtlinie (DE)](DEVICE-AUTH-PASSWORD-POLICY-1.0.8.de.md). Offizielle API-Quellen belegen keine allgemeinen Gen1-/Gen2+-/Modell-/Firmwaregrenzen. Die Begrenzung auf 8–128 druckbare ASCII-Zeichen ist eine **Betreiber-Kompatibilitätsrichtlinie**, keine behauptete Shelly-Grenze.

## Laufzeit-Credentials und abgesicherter HTTP-401-Fallback

Discovery, Monitoring, Maintenance und Request-/Steuerungs-Nodes nutzen denselben Credential-Resolver. Ermittelte IP-Adressen werden anhand des bekannten Inventars wieder stabilen Geräte-IDs zugeordnet, damit gespeicherte `deviceAuthOverrides` auch nach erneuter Discovery greifen. Benannte Profile ohne explizites Passwort übernehmen ein sicher gespeichertes neues allgemeines Config-Passwort, ausdrücklich konfigurierte Profil-Passwörter bleiben unverändert.

Nur nach einem echten **HTTP 401** mit abweichendem Geräte-/Profilpasswort wird **einmal** das allgemeine Config-Credential probiert: identische URL, Methode, Port, Transport- und TLS-Einstellungen. Bei erneutem 401 wird abgebrochen; 403, Timeout, TLS-/Zertifikatsfehler und alle anderen Fehler lösen keinen Credential-Fallback aus. Keine zusätzliche HTTPS-zu-HTTP-Herabstufung. Auth-Audits, Rotationen und Verifikationsproben deaktivieren den Credential-Fallback ausdrücklich; explizite Prüf-Credentials (`authOverride`) nutzen ihn ebenfalls nicht. Nach erfolgreicher Authentifizierung wird nur für das betroffene Gerät ein verschlüsselt gespeicherter Override angelegt; gemeinsame Profile und andere Geräte werden nicht überschrieben. Scheitert die Speicherung, bleibt die Laufzeitauflösung unverändert; der Fehler wird ohne Secrets gemeldet. Verbindungsmetadaten enthalten nur `credentialSource: general-config-fallback` und `credentialSync: saved`.

Automatisierte Neustarttests rekonstruieren die Auflösung aus gespeicherten Credentials. Die reale dauerhafte Speicherung durch die installierte Node-RED-Version und der Gerätezugriff nach Prozessneustart müssen vor produktivem Einsatz auf weiteren Gerätefamilien auf Hardware bestätigt werden.
