# @impact0815/node-red-contrib-shelly-admin 1.0.4

## Zusammenfassung

Version 1.0.4 ist ein Patch-Release auf Basis des korrigierten 1.0.3-Stands. Die Basic-/Digest-Authentifizierungs- und HTTP-/JSON-Fehlerbehebungen bleiben erhalten. Das mitgelieferte FlowFuse-Dashboard verwendet für den Geräte-Weblink HTTPS nur dann, wenn TLS aktuell verifiziert ist und der gewählte Host zum Zertifikats-SAN passt.

## Enthaltene Korrekturen

- Passwortgeschützte Dashboard-Anfragen für Gen1 und Gen2+ verwenden `shelly-admin-request` sowie Zugangsdaten, gerätespezifische Profile, Protokoll-/TLS-Regeln, Timeout-Regeln und Serialisierung der gewählten `shelly-admin-config`.
- `WWW-Authenticate` wird ohne Beachtung der Groß-/Kleinschreibung verarbeitet. Gültiges Digest wird bevorzugt, Basic wird unterstützt, Anführungszeichen in Challenge-Parametern bleiben erhalten, ein fehlerhaftes Digest verdeckt kein nutzbares Basic und nicht unterstützte/fehlerhafte Challenges liefern eindeutige, geheimnisfreie Fehler.
- HTTP 401 und alle anderen Fehlerstatus werden vor der JSON-Dekodierung klassifiziert. Eine Text- oder HTML-Anmeldeantwort bleibt ein Authentifizierungsfehler und wird nicht zu einem nachgelagerten JSON-Parse-Fehler.
- Gen1 `/status`, `/settings` und `/relay/{id}` sowie Gen2+ `Shelly.GetStatus`, `Shelly.GetConfig` und `Switch.Set` nutzen den gemeinsamen authentifizierten Transport.
- Der Dashboard-Link verwendet HTTPS nur bei aktuell verifiziertem TLS-Nachweis und wenn DNS-Name oder IP durch den DNS-/IP-SAN des Zertifikats abgedeckt sind. DNS-Wildcards werden als Ein-Label-Match unterstützt.
- Ein aktueller fehlgeschlagener oder nicht verifizierter TLS-Zustand hat Vorrang vor einem älteren Erfolg. Kann kein zertifikatsgültiger Host gewählt werden, wird auf `http://<inventory-ip>` zurückgefallen.
- Dokumentation, Beispiele, Paketmetadaten und Veröffentlichungsablauf wurden auf Englisch und Deutsch aktualisiert. Ein erneuter Secret-/Privacy-Audit umfasst Quellstand, npm-Paket, Dashboard-Flow, Beispiele, Dokumentation und Release-ZIP.

## Upgrade

1. Node-RED-Benutzerverzeichnis oder Docker-Volume `/data` sichern und den importierten Dashboard-Flow exportieren.
2. `@impact0815/node-red-contrib-shelly-admin@1.0.4` oder das mitgelieferte TGZ installieren und Node-RED neu starten.
3. Vorhandene `shelly-admin-config` und gespeicherte Zugangsdaten beibehalten.
4. Bei Dashboard-Nutzung den alten importierten Dashboard-Tab durch `08-dashboard-safe-change-tls-1.0.4.json` ersetzen; npm kann einen bereits importierten Flow nicht aktualisieren.
5. Bei mehreren Shelly-Admin-Konfigurationen in **Shelly HTTP (authentifiziert)** die richtige auswählen.
6. Einen Nur-Lese-Scan/Monitorzyklus und einen TLS-Flottencheck ausführen. Je eine Gen1- und Gen2+-Kanalabfrage vor einem Schaltbefehl testen.
7. Ein verifiziertes HTTPS-Gerät und ein HTTP-only/nicht verifiziertes Gerät über das Dashboard öffnen und Schema sowie Host prüfen.

Ausführliche Anleitungen: [Upgrade](docs/UPGRADING.de.md), [Einsteiger](docs/BEGINNER-GUIDE.de.md), [Veröffentlichung](RELEASE.md), [Disclaimer](docs/DISCLAIMER.de.md).

## Kompatibilität

- Node.js 18 oder neuer
- Node-RED 3.1 oder neuer
- FlowFuse Dashboard 2.x nur für das optionale Dashboard-Beispiel
- Shelly Gen1–Gen4 über lokale Gen1- und Gen2+-HTTP-APIs

Weder der Stromverbrauchs-Flow noch der separate Lichtsteuerungs-Flow ist Bestandteil dieses Releases oder wurde dafür verändert.

## Verifikationsgrenze

Automatisierte Tests decken authentifizierte Gen1-/Gen2+-Anfragen, Basic-/Digest-Challenges, gemischte/fehlerhafte Challenges, Nicht-JSON-401-Antworten, Dashboard-Verdrahtung und die HTTPS-/HTTP-SAN-Entscheidung ab. Zusätzlich werden JSON-, Paket- und Archivstruktur sowie Secret-/Privacy-Muster geprüft. Ein Hardware-in-the-Loop-Test mit echten Shelly-Geräten war im Build-Container nicht möglich. Vor breiter Nutzung ein unkritisches, physisch erreichbares Gerät testen.

## Disclaimer

Diese Software kann administrative Aktionen an realen Geräten ausführen. Trotz Dry-Run, Bestätigung, Capability-, DNS-, Backup- und Verifikationsschranken können Ausfälle, Konfigurationsänderungen, fehlgeschlagene Updates oder Verbindungsverluste entstehen. Aktuelle Sicherungen und einen getesteten Wiederherstellungsweg bereithalten. Gerätezugangsdaten und private CA-Schlüssel schützen. Die Software wird ohne Gewährleistung und auf eigenes Risiko verwendet. Es handelt sich um ein inoffizielles Community-Projekt ohne Zugehörigkeit zu oder Unterstützung durch Shelly/Allterco. Siehe den vollständigen [deutschen Disclaimer](docs/DISCLAIMER.de.md) und [englischen Disclaimer](docs/DISCLAIMER.md).
