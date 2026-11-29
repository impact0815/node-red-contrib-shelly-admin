# @impact0815/node-red-contrib-shelly-admin 1.0.1

## Zweck

1.0.1 ist ein Datenschutz- und Release-Hygiene-Patch für die stabile 1.0-Linie. Version 1.0.0 enthielt unbeabsichtigt umgebungsspezifische Namen und Kennungen in historischen Dokumenten und Regressionstests. Enthalten waren keine Passwörter, API-Tokens, npm-/GitHub-Zugangsdaten, produktiven privaten Schlüssel oder privaten CA-Schlüssel.

## Datenschutzbereinigung

Die betroffenen Beispiele verwenden jetzt ausschließlich synthetische oder dokumentationsgeeignete Werte:

- Gerätename: `Shelly-Canary`;
- technische Geräte-ID: `shelly1pmminig3-aabbccddeeff`;
- DNS-Suffix: `home.arpa`;
- Zertifikatshostname: `shelly-canary.home.arpa`;
- IP-Adresse: `192.0.2.42` aus dem RFC-5737-Dokumentationsnetz; und
- Kennung für den Timeout-Test: `112233445566`.

Historische Release Notes, Build-Informationen, deutsche TLS-Anleitungen und die zugehörigen Regressionstests wurden konsistent angepasst. Ein eigener Regressionstest durchsucht nun den Release-Quellstand und schlägt fehl, falls einer der bekannten offengelegten Werte wieder auftaucht.

## Sicherheitsdokumentation

Die englische und deutsche README enthalten jetzt inhaltlich abgestimmte, ausdrückliche Sicherheitshinweise. Sie benennen die realen administrativen Risiken von Konfigurationsänderungen, Firmware-Wartung, Backups und Restore-Planung, Neustarts, TLS-Zertifikatsdeployment und Flottenoperationen. Verlangt werden die Prüfung des Dry-Runs, ein unkritischer Canary, geprüfte Backups, ein getesteter Recovery-Pfad und ein sequenzieller Rollout. Außerdem wird davor gewarnt, private CA-Schlüssel und Geräte-Zugangsdaten in Flows, Nachrichten, Logs, Dashboards, Screenshots, Support-Pakete oder öffentliche Repositories zu übernehmen. Die Easy-RSA-/Private-CA-Integration bleibt klar als optional gekennzeichnet und setzt PKI- und Recovery-Kenntnisse voraus. Die Nutzung der Software und insbesondere ihrer administrativen Funktionen erfolgt auf eigene Gefahr.

## Laufzeitkompatibilität

1.0.1 ändert weder Laufzeitverhalten noch Node-RED-Flow-Verträge:

- Node-Typen, Config-Node-IDs/-Referenzen, Drei-Ausgang-Verträge, Context-Zustand, Inventar, Historie und vorhandene Flows bleiben kompatibel;
- Dashboard-HTTPS-Zustände und Zähler bleiben unverändert;
- TLS-Capability-, DNS-, Backup-, Bestätigungs-, Sequenz- und Nachprüfungs-Gates bleiben unverändert;
- die Private-CA-Integration bleibt optional und standardmäßig deaktiviert; und
- der produktive PKI-Broker bleibt auf Unix-Sockets beschränkt.

## Upgrade

1. Das Node-RED-Benutzerverzeichnis oder Docker-`/data`-Volume sichern.
2. `@impact0815/node-red-contrib-shelly-admin@1.0.1` installieren und Node-RED neu starten.
3. Die vorhandene `shelly-admin-config`-Node und ihre Referenzen beibehalten.
4. Bereits importierte Dashboard-Flows müssen nur wegen dieses Datenschutzpatches nicht ersetzt werden; das mitgelieferte 1.0.1-Dashboard-Artefakt ist funktional unverändert gegenüber 1.0.0.
5. Nach Veröffentlichung von 1.0.1 die npm-Version 1.0.0 mit einem Hinweis auf 1.0.1 oder neuer als veraltet markieren.

## Veröffentlichungshinweis

Die bereits veröffentlichte Version 1.0.0 kann nicht überschrieben werden. Die Release-Historie sollte transparent erhalten bleiben; 1.0.1 wird als korrigierte `latest`-Version veröffentlicht. Empfohlener Hinweis für 1.0.0:

> Durch 1.0.1 ersetzt. Version 1.0.0 enthielt unbeabsichtigt umgebungsspezifische Beispiel-/Testkennungen. Passwörter, API-Tokens, private CA-Schlüssel oder produktive Zugangsdaten waren nicht enthalten.

## Prüfgrenze

Der Release wird durch die in `BUILD-INFO.md` dokumentierten automatisierten Lint-, Regressions-, Paketinhalts-, Archiv-, Prüfsummen- und Datenschutzprüfungen validiert. Im Build-Container wurde kein Hardware-in-the-Loop-Lauf mit Shelly-Geräten und kein realer Zertifikatsrollout durchgeführt; für echte Geräteänderungen bleibt die dokumentierte Canary-first-Abnahme erforderlich.
