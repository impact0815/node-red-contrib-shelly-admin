# Disclaimer und Hinweis zur sicheren Nutzung

`@impact0815/node-red-contrib-shelly-admin` ist ein inoffizielles Community-Projekt. Es besteht keine Zugehörigkeit zu, Empfehlung durch oder Unterstützung von Shelly/Allterco.

Die Software wird **wie besehen** und ohne jegliche Gewährleistung bereitgestellt. Sie entscheiden selbst, ob eine Aktion für Geräte, Elektroinstallation, Netzwerk, Sicherheitsmodell und Wiederherstellungsmöglichkeiten geeignet ist. **Die Nutzung der Software und aller administrativen Funktionen erfolgt auf eigenes Risiko.**

Das Projekt kann Geräte finden, Zustandsdaten lesen, Konfigurationen ändern, Firmware prüfen und installieren, verschlüsselte native Backups erstellen, Wiederherstellungspläne vorbereiten, Geräte neu starten, TLS-Zertifikate deployen oder vorbereiten und mehrere Geräte bearbeiten. Dry-Run, Bestätigungsschranken, Capability- und DNS-Prüfungen, sequentieller Rollout und nachgelagerte Verifikation reduzieren Risiken, beseitigen sie aber nicht. Geräteausfall, fehlgeschlagene Updates, Konfigurationsverlust, Verbindungsverlust, unvollständige Wiederherstellung oder andere unerwartete Folgen bleiben möglich.

Vor Schreib- oder Flottenaktionen:

- Node-RED-Benutzerverzeichnis oder Docker-Volume `/data` sichern;
- soweit unterstützt, aktuelle Gerätebackups erstellen und prüfen;
- Ziele, Capability-, DNS- und Dry-Run-Ergebnisse prüfen;
- zuerst ein unkritisches, physisch erreichbares Canary-Gerät testen;
- lokalen Zugriff, Neustartmöglichkeit und einen getesteten Wiederherstellungsweg bereithalten;
- bei fehlenden oder widersprüchlichen Verifikationsnachweisen stoppen; und
- Zugangsdaten, Backup-Schlüssel und private CA-Daten aus Flows, Nachrichten, Logs, Dashboards, Screenshots, Supportpaketen und Repositories fernhalten.

Die optionale Private-CA-/Easy-RSA-Integration richtet sich an Betreiber, die PKI, SAN-Validierung, DNS, Trust-Verteilung und Schlüsselschutz verstehen. Der private CA-Schlüssel bleibt außerhalb von Node-RED. PKI-Verzeichnis, Docker-Socket und privater CA-Schlüssel dürfen nicht in Node-RED eingebunden werden.

Restore-Ausführung ist nicht implementiert; Restore ist nur eine Vorschau. Trendbeobachtungen sind keine garantierten Fehlerprognosen. Die Software ersetzt weder Herstellerschutz noch Rauchmelder, Elektrofacharbeit, Prüfung oder überwachte Wartung. Hardware- und Firmware-Fähigkeiten unterscheiden sich und müssen am tatsächlichen Gerät geprüft werden.
