# Security-Reiter: Schritt für Schritt für Einsteiger (1.0.8)

[English — Standardanleitung](SECURITY-TAB-BEGINNER-1.0.8.md). Diese Anleitung erklärt den **Security-Reiter** (manchmal „Secret Reiter“ genannt) in der **Shelly Admin Maintenance-Node** im Node-RED-Editor. Hier geht es ausschließlich um die **lokale Authentifizierung am Shelly-Gerät**, **nicht** um WLAN, MQTT, Shelly Cloud oder die Anmeldung an Node-RED. MQTT-Zugangsdaten werden weder in 1.0.8 noch im Dokumentations-Patch 1.0.9 verwaltet; die Aufgabe bleibt offen.

> **WICHTIG — Zugriffsverlust möglich:** Eine Passwortänderung kann Automationen unterbrechen und das Gerät unzugänglich machen. Nur eigene bzw. freigegebene Geräte bearbeiten. **Mit einem unkritischen, physisch erreichbaren Gerät beginnen**. Node-RED-Flows und Credentials **einschließlich Verschlüsselungsschlüssel** sichern, Gerätewiederherstellung vor Ort vorbereiten und Gerät/Weboberfläche erreichbar halten. Gen1 bis Gen4 unterscheiden sich je nach Firmware und API. Vor einem weiteren Rollout mit eigener Firmware und wiederherstellbarem Testgerät prüfen.

## 1. Voraussetzungen

1. Node-RED ab Version 3.1 mit Shelly Admin 1.0.8 **in einer Testumgebung** verwenden. Im Node-RED-Editor mit ausreichenden Wartungsberechtigungen anmelden. Für **Set Password**, **Set Default Password** und **Rotate Password** muss bereits der **Node-RED-Editor selbst über HTTPS** geöffnet sein: Die einmalige Passwortübertragung verlangt HTTPS — auch dann, wenn das Zielgerät nur HTTP beherrscht.
2. Eine **Shelly Admin Config-Node** konfigurieren und die **Maintenance-Node** damit verknüpfen; einmal **Speichern und Deployen**. Netzwerkzugriff sicherstellen und zuerst **Discovery** ausführen, damit Geräte mit stabiler ID, IP und Generation im Inventar erscheinen. „Keine Geräte erkannt“ bedeutet nicht automatisch ein Passwortproblem.
3. In der Config-Node die **aktuellen** allgemeinen oder gerätespezifischen Credentials für bereits geschützte Geräte und passende Verbindungs-/TLS-Einstellungen hinterlegen. Zugangsdaten nur im verschlüsselten Node-RED-Credential-Speicher führen, niemals in Inject-/Function-Nodes, `msg`, Dashboard, Debug oder Screenshots. Für die Inventarpersistenz den Node-RED-Context-Store in **`settings.js` → `contextStorage`** einrichten ([README Schritt 3](../README.de.md)); der verschlüsselte Credential-Speicher/Schlüssel ist **zusätzlich** separat zu sichern.
4. Vorher notieren, welche **anderen Shelly-Nodes/Integrationen** dasselbe Gerät nutzen. Deren Passwörter müssen nach einer Änderung **zeitnah** aktualisiert werden; Shelly Admin erledigt das **nicht automatisch**. Wiederholte Anmeldungen mit alten Daten können zu **HTTP 429**, Steuerungsproblemen und vorübergehender **Unerreichbarkeit** beitragen; nicht jeder 429 ist damit erklärt.

## 2. Security öffnen und Gerät auswählen

![Reiter Sicherheit der Maintenance-Node (englische Ansicht, 1.1.0)](images/maintenance-security-tab-1.1.0.png)


1. Im Node-RED-Editor die **Shelly Admin Maintenance-Node doppelklicken**, dann den Reiter **Security** (nicht die Passwortfelder der Config-Node) wählen. Die Bereiche heißen **Authentication overview**, **Password management** und **Execution & verification** bzw. ihre lokalisierten Entsprechungen. Die Oberfläche richtet sich nach der Browser-/Editor-Sprache.
2. Falls nötig **Refresh/Aktualisieren** klicken. In der **Geräteauswahl** genau **ein** bekanntes, wiederherstellbares Gerät anhaken. Name, stabile ID und IP abgleichen.
3. **All discovered devices/Alle erkannten Geräte** beim ersten Test **ausgeschaltet** lassen. Der Schalter erfasst ausdrücklich das derzeitige **Inventar**, nicht automatisch alle Geräte im Netzwerk. Ohne Auswahl und ohne Alle-Schalter wird der Lauf abgewiesen. Ist die Liste leer, Deploy, Discovery, Config-Zuordnung, Netzwerk und Editor-Berechtigungen prüfen.

## 3. Welche Aktion macht was?

| Aktion im Security-Reiter | Wirkung | Geeigneter Einsatz |
| --- | --- | --- |
| **Audit Authentication** (`auth-audit`) | Liest, ob Geräteschutz aktiv/deaktiviert ist; **keine** Passwortänderung. | Bestandsaufnahme vor einem Eingriff. |
| **Set Password** (`auth-set`) | Setzt ein neues Passwort nur auf gewählten, **noch ungeschützten** Geräten; geschützte werden übersprungen. | Ein einzelnes ungeschütztes Gerät absichern. |
| **Set Default Password** (`auth-set-default`) | Vergibt bewusst **dasselbe neue Passwort** an ausgewählte **ungeschützte** Geräte; geschützte werden übersprungen. | Gemeinsames Passwort bei der Erstabsicherung, mit erhöhtem Risiko eines geteilten Secrets. |
| **Rotate Password** (`auth-rotate`) | Tauscht ein **bereits vorhandenes** Gerätepasswort nach Prüfung des alten Zugangs aus; ungeschützte Geräte werden übersprungen. | Bestehendes Passwort wechseln. |
| **Remove Authentication** (`auth-remove`) | Schaltet den Passwortschutz auf geschützten Geräten aus; zusätzliche Bestätigung nötig. | Nur bei bewusst akzeptierter **Sicherheitsverschlechterung**. |
| **Verify Authentication** (`auth-verify`) | Prüft nur lesend Schutzstatus sowie authentifizierten/anonymen Zugriff. | Nach Änderungen und Neustart verifizieren. |

Audit und Verify bleiben auch bei ausgeschaltetem Dry Run **nur lesend**. Unbekannter Status, nicht unterstützte Firmware, fehlerhafte Identität oder fehlender gültiger Zugang sind **kein Erfolg**. Die Erklärung neben der Aktionsauswahl vor Execute lesen.

## 4. Passwort und Qualitätsprüfung (nur Set, Set Default, Rotate)

1. Neues eindeutiges Passwort in **New password/Neues Passwort** eingeben, **identisch** in **Confirm password/Passwort bestätigen** wiederholen. Beide Felder sind verdeckt und erforderlich; leere oder ungleiche Eingaben blockieren **auch den Dry Run**.
2. Die **Shelly-Admin-Kompatibilitätsrichtlinie** lässt **8–128 druckbare ASCII-Zeichen** zu. Das sind **keine nachgewiesenen universellen Shelly-Firmwaregrenzen**. Häufige/schwache Muster, Steuerzeichen und Nicht-ASCII werden abgewiesen. Eine einzigartige zufällige Passphrase mit möglichst **mindestens 16 Zeichen** verwenden. Tipps zur Qualität ersetzen keinen Test am eigenen Firmwarestand. Siehe [Passwort-Kompatibilitätsrichtlinie](DEVICE-AUTH-PASSWORD-POLICY-1.0.8.de.md).
3. Vor **Execute/Ausführen** das neue Passwort **nicht speichern oder deployen**. Die Security-Oberfläche sendet die Eingabe **einmalig** an einen berechtigungsgeschützten HTTPS-Editor-Endpunkt; sie gehört nicht in Flow-JSON oder Nachrichten. Nach echtem Versuch bzw. Schließen werden die Eingaben gelöscht. **Anders bei der Message-API:** Sie nutzt ein zuvor separat gespeichertes/deploytes verschlüsseltes Maintenance-Credential; per Nachricht dürfen **keine Passwörter** übergeben werden.
4. Ist das neue Passwort dem **verifiziert aktuellen Gerätepasswort** gleich, meldet die Rotation `skipped-unchanged` und schreibt nichts. Gleichheit mit dem **allgemeinen Config-Passwort** allein kann die Warnung `AUTH_PASSWORD_CONFIG_MATCH` ergeben, blockiert aber nicht pauschal die Rotation eines abweichenden Gerätepassworts. Bei unbekanntem/abgewiesenem altem Passwort erscheint `ERR_AUTH_CURRENT_CREDENTIAL` bzw. `AUTH_CURRENT_PASSWORD_UNKNOWN`; zuerst die gespeicherten Credentials geschützt korrigieren.

## 5. Sicherer Testablauf mit genau einem Shelly

1. Ein **unkritisches, physisch erreichbares Gerät** auswählen; notwendige Automationen für das Wartungsfenster absichern. Credential-Speicher, Verschlüsselungsschlüssel und Gerätekonfiguration sichern. Unabhängige Shelly-Integrationen identifizieren.
2. Im Security-Reiter **nur dieses Gerät** wählen, **Audit Authentication** auswählen, **Dry run/Probelauf** aktiviert lassen und **Execute** klicken. Ergebnis `enabled` (geschützt) oder `disabled` (ungeschützt) prüfen. Bei ungeschütztem Gerät **Set Password**, bei geschütztem Gerät mit funktionierendem altem Zugang **Rotate Password** verwenden. Bei unbekannt/Fehler **abbrechen und Ursache beheben**.
3. Die beiden HTTP-Schalter zunächst **aus** lassen, außer eine ausdrücklich akzeptierte Ausnahme (unten) ist erforderlich. Aktion wählen, neues Passwort zweimal eingeben, **Dry Run aktiviert lassen**, **Execute** klicken. Es sollten `planned` oder `skipped-*` erscheinen, aber **Updated/Geändert: 0**. Der Probelauf darf lesen und Authentifizierung prüfen, schreibt aber **kein neues Passwort**.
4. **Geräte-ID, IP, Aktion, Status, Transport und Zähler** prüfen. Bei Unklarheiten stoppen. Dann **Dry Run deaktivieren**, nochmals exakt dasselbe **eine** Ziel prüfen, auf **Execute** klicken und die **echte Änderung bestätigen**. Bei **Remove Authentication** muss eine zweite Warnung bestätigt werden; eine Entfernung auf allen Geräten erfordert zusätzlich einen wörtlichen Bestätigungssatz und ist **kein** Einsteiger-Test.
5. Nach dem Schreiben **Verifikation und sichere Speicherung** abwarten. „Anfrage gesendet“ heißt nicht „erfolgreich“: Bei gesetztem Schutz darf anonymer Zugriff nicht mehr funktionieren; nach Rotation muss das alte Passwort abgewiesen werden. `verified-credential-save-failed`, `error`, `failed` oder `completed-with-issues` bedeuten **keinen vollständig erfolgreichen Lauf**.
6. **Verify Authentication** für dasselbe Gerät auswählen und **Execute** klicken. Geräte-Weboberfläche sowie normale Steuerung/Monitoring mit den neuen Credentials kontrollieren. **Sofort Zugangsdaten in allen anderen Shelly-Nodes/Integrationen aktualisieren**, andernfalls deren Zugriffe bis zur Aktualisierung sicher pausieren. Anschließend den **Node-RED-Prozess wirklich neu starten** (Deploy genügt nicht), Verify und Steuerung wiederholen und die dauerhafte Credential-Funktion bestätigen. Passwörter gehören niemals in Debug, Statuskopien oder Logs.

## 6. HTTPS und zwei unterschiedliche HTTP-Ausnahmen

Für Änderungen vorzugsweise **zertifikatgeprüftes HTTPS am Shelly** nutzen. Zertifikats-, Identitäts- und Authentifizierungsfehler dürfen **keine** automatische Herabstufung auslösen.

- **Allow HTTP on an isolated trusted LAN/HTTP im vertrauenswürdigen LAN erlauben** (`allowHttp`): für ein Gerät, dessen Verbindung **absichtlich auf HTTP** konfiguriert wurde. Erfordert ausdrückliche Freigabe; Zugangsdaten sind im LAN abhörbar.
- **If HTTPS unavailable, fall back to HTTP/Wenn HTTPS nicht verfügbar, auf HTTP zurückfallen** (`fallbackToHttp`): **separater**, standardmäßig deaktivierter Schalter für Auto-/HTTPS-Profile ohne erreichbaren HTTPS-Endpunkt. Zuerst wird **geprüftes HTTPS** versucht, nur bei bestimmten **Verbindungs-/Erreichbarkeitsfehlern** darf auf HTTP gewechselt werden — **nie** wegen Zertifikats-, 401/403-, Identitäts-, API- oder HTTP-Statusfehlern. Das gewählte Protokoll bleibt bis zum Abschluss aller Prüfungen fest. Für diesen Fallback ist `allowHttp` **nicht zusätzlich** erforderlich.

> **GEFAHR:** HTTP überträgt Gerätepasswörter **unverschlüsselt**. Ausnahmen nur nach bewusster Risikoentscheidung in einem **isolierten vertrauenswürdigen Management-LAN** nutzen. Der **Node-RED-Editor** braucht für das einmalige neue Passwort trotzdem HTTPS. Im bereinigten Ergebnis `transport` und `httpFallback` prüfen. Niemals HTTP als Umgehung für falsche Passwörter oder ungültige TLS-Zertifikate nutzen.

## 7. Alle rotieren und optional Config-Passwort übernehmen

Erst nach erfolgreichem Einzelgerätetest bei **Rotate Password + All discovered devices** erscheint der standardmäßig **ausgeschaltete** Schalter **Also save new password in config/Neues Passwort auch in Config übernehmen**. Das **allgemeine Config-Credential** wird ausschließlich aktualisiert, wenn **jedes ausgewählte Gerät wirklich rotiert, verifiziert, das alte Passwort abgewiesen und das neue Geräte-Credential sicher gespeichert wurde**. Ein Dry Run speichert nichts. Schon **ein Fehler oder Skip** (auch `skipped-unchanged`) führt dazu, dass das allgemeine Passwort **unverändert** bleibt; bereits erfolgreich rotierte Geräte behalten ihre gerätespezifischen neuen Credentials. `configPasswordSync` zeigt `updated`, `withheld`, `dry-run` oder `failed`. „Alle“ heißt nur alle aktuell entdeckten Geräte, **nicht** andere Shelly-Nodes oder nicht erkannte Geräte. Teilerfolge einzeln behandeln.

## 8. HTTP-401-Credential-Fallback ist etwas anderes als HTTP-Transport-Fallback

Beim **normalen** Discovery-, Monitor-, Maintenance- oder Request-/Steuerungszugriff kann ein **echter HTTP 401 Unauthorized** mit abweichendem gespeicherten Geräte-/Profilpasswort **genau einen** erneuten Versuch mit dem **allgemeinen Config-Credential** auslösen — auf **derselben URL, Methode, Port, Transportart und TLS-Konfiguration**. Bei Erfolg wird nur das betroffene **Geräte-Credential verschlüsselt korrigiert**. Gemeinsame Profile und andere Geräte bleiben unverändert. Ein erneuter 401 schlägt fehl. **Kein** Versuch nach 403, TLS-/Zertifikatsfehlern, Timeouts oder anderen Problemen; **kein** automatischer Wechsel auf HTTP. Bei **Audit, Rotation und Authentifizierungs-Verifikation** ist dieser Credential-Fallback bewusst deaktiviert; dort die gültigen gespeicherten Credentials prüfen. `credentialSource: general-config-fallback` und `credentialSync: saved` sind bereinigte Hinweise bei normalem Zugriff, **kein Ersatz** für die Aktualisierung anderer Integrationen.

## 9. Fortschritt lesen, Fehler beheben und Zugriff wiederherstellen

Mit jedem **Execute** wird die vorige Ausgabe geleert und die neue Startzeit angezeigt. Fortschritt/Status aktualisieren sich regelmäßig, **Copy status/Status kopieren** kopiert den bereinigten Text. `processed/total`, **Updated/Geändert**, **Verified/Verifiziert**, **Planned/Geplant**, **Skipped/Übersprungen** und **Failed/Fehlgeschlagen**, je Gerät `before → after`, Transport, Hinweise und Fehler**codes** prüfen. `completed-with-issues` erfordert Kontrolle aller Gerätezeilen. `planned` ist nur ein Plan, `skipped-unchanged` keine Rotation, `verified-credential-save-failed` bedeutet: Gerät eventuell geändert, Credentials aber **nicht sicher gespeichert**.

| Beobachtung | Sichere Abhilfe |
| --- | --- |
| Keine Geräte / kein Security-Status | Config-/Maintenance-Node deployen und Zuordnung prüfen; Discovery, Aktualisieren, Netzwerk und Editorrechte prüfen. |
| Passwortbestätigung/Qualitätsfehler | Beide verdeckten Eingaben gleich wiederholen; 8–128 druckbare ASCII-Zeichen und keine schwachen Muster. Passwörter **niemals** zur Diagnose protokollieren. |
| `ERR_AUTH_TRANSPORT` / HTTP-Warnung | HTTPS-Unterstützung, geprüfte Zertifikate und Verbindungsprofil prüfen. Nur bei echtem HTTP-Bedarf passende LAN-Ausnahme aktivieren; **nicht** TLS-Prüfung umgehen. |
| 401 / `ERR_AUTH_CURRENT_CREDENTIAL` | Aktuelles **Gerätepasswort** und Zielidentität sicher prüfen. Das allgemeine Config-Passwort muss nicht dem lokalen entsprechen. Wiederholte Fehlanmeldungen vermeiden. |
| HTTP 429 / nicht erreichbar | Wiederholte Zugriffe/Polls stoppen, **andere Shelly-Nodes mit altem Passwort** suchen und aktualisieren; Gerät erholen lassen. HTTP 429 beweist keine bestimmte Ursache. |
| Teilerfolg / `verified-credential-save-failed` | **Nicht blind alle erneut rotieren.** Erfolgreich geänderte Geräte feststellen, mit **neuen** Credentials über gesichertes Geräte-UI zugreifen, Node-RED-Credential-Speicher reparieren, einzeln Verify ausführen und wieder synchronisieren. |
| Nach Node-RED-Neustart kein Zugriff | Effektive `settings.js`/Context-Store-Konfiguration, Credential-Speicher **und Verschlüsselungsschlüssel**, Deploy/Config-Zuordnung und Gerätezugriff kontrollieren. Ein Restore alter Node-RED-Credentials **ändert kein Gerätepasswort zurück**. |

Falls notwendig nur die **dokumentierte physische/Hersteller-Wiederherstellung eines einzelnen Geräts** verwenden und es danach neu einrichten. Für Diagnose nur bereinigte Zeitpunkte, Geräte-IDs (soweit zulässig), Aktion, Ergebnis-/Fehlercodes und Transport teilen — **niemals Passwort, Hash, Auth-Header oder ungefilterte HTTP-Antwort**. Weiterhin gelten [Geräteauthentifizierung und Sicherheitsregeln](DEVICE-AUTH-1.0.8.de.md), [Message-API](DEVICE-AUTH-MESSAGE-API-1.0.8.de.md), [Security Policy](../SECURITY.md) und [Sicherheit/Haftungsausschluss](../README.de.md#sicherheit-und-haftungshinweis). **Die Funktion ist seit 1.0.8 veröffentlicht. Neue Firmwarestände und optionale Pfade vor dem Einsatz testen.**