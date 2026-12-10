# Upgrade auf 1.0.6

## Vor dem Upgrade

1. Aktuelle Node-RED-Flows exportieren, insbesondere einen importierten Shelly-Dashboard-Tab.
2. Schreibaktionen beenden und laufende Wartung abschließen lassen.
3. Node-RED-Benutzerverzeichnis oder Docker-Volume `/data` sichern.
4. Aktuelle Paketversion notieren und die Nutzbarkeit der Rückrollsicherung prüfen.

## Installation

Veröffentlichtes Paket:

```bash
cd ~/.node-red
npm install --omit=dev --no-audit --no-fund @impact0815/node-red-contrib-shelly-admin@1.0.6
```

Mitgeliefertes TGZ:

```bash
cd ~/.node-red
npm install --omit=dev --no-audit --no-fund /pfad/zu/impact0815-node-red-contrib-shelly-admin-1.0.6.tgz
```

Node-RED neu starten. Vorhandene `shelly-admin-config` und gespeicherte Zugangsdaten beibehalten; Node-IDs und Verknüpfungen nicht neu erstellen.

## Dashboard austauschen

Ein npm-Update verändert keinen bereits importierten Dashboard-Flow. Den bisherigen Dashboard-Tab sichern und deaktivieren, dann `08-dashboard-safe-change-tls-1.0.6.json` importieren. Alte und neue Dashboard-Kopie nicht parallel betreiben. Bei mehreren Shelly-Admin-Konfigurationen **Shelly HTTP (authentifiziert)** öffnen und die richtige Konfiguration auswählen.

## Verifikation

1. Prüfen, dass Node-RED ohne Modul- oder Zugangsdatenfehler startet.
2. Einen Nur-Lese-Voll-/Inkrementalscan und einen vollständigen Monitorzyklus ausführen.
3. Prüfen, dass veraltete Availability-Warnungen nur für ausdrücklich als erreichbar gemeldete Geräte verschwinden. Im Monitor-Snapshot fehlende Geräte, einschließlich bewusst gespeicherter Reservegeräte, müssen gespeichert bleiben und dürfen nicht online gesetzt werden.
4. Authentifizierte Status-/Konfigurationsabfragen an je einem Gen1- und Gen2+-Gerät testen.
5. Einen Nur-Lese-TLS-Flottencheck ausführen.
6. Im Dashboard prüfen, dass ein aktuell verifiziertes Gerät mit HTTPS und SAN-passendem DNS-Namen/IP geöffnet wird.
7. Prüfen, dass nicht verifizierte, fehlgeschlagene oder SAN-unpassende TLS-Nachweise die Inventory-IP mit HTTP öffnen.
8. Erst nach erfolgreichen Nur-Lese-Tests ein unkritisches Gerät schalten.

## Rollback

Node-RED stoppen, gesichertes Benutzerverzeichnis oder `/data`-Volume wiederherstellen, bei Bedarf die vorherige Paketversion installieren und den vorherigen Dashboard-Export zurückspielen. Eine 1.0.6-Dashboard-Kopie nicht parallel zur wiederhergestellten älteren Kopie behalten.
