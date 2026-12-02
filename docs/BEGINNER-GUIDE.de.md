# Einsteigeranleitung

Diese Anleitung beginnt mit Nur-Lese-Aktionen. Wartung, Neustart, Backup oder TLS-Deployment erst aktivieren, wenn Discovery und Monitoring korrekt funktionieren.

## 1. Voraussetzungen

- Node.js 18 oder neuer und Node-RED 3.1 oder neuer
- Netzwerkzugriff von Node-RED zu den Shelly-Geräten
- Berechtigung zum Scannen des Zielnetzes
- Gerätezugangsdaten, falls Authentifizierung aktiv ist
- FlowFuse Dashboard 2.x nur für das optionale Dashboard

Vor der Installation das Node-RED-Benutzerverzeichnis oder Docker-Volume `/data` sichern. Den [Disclaimer](DISCLAIMER.de.md) lesen.

## 2. Installation

```bash
cd ~/.node-red
npm install @impact0815/node-red-contrib-shelly-admin@1.0.4
# Optionale Dashboard-Abhängigkeit:
npm install @flowfuse/node-red-dashboard
```

Node-RED neu starten.

## 3. Persistenten Zustand konfigurieren

In `settings.js` einen dateibasierten Context-Store konfigurieren:

```js
contextStorage: {
  default: "memoryOnly",
  memoryOnly: { module: "memory" },
  file: { module: "localfilesystem", config: { flushInterval: 30 } }
}
```

Node-RED neu starten und in der Shelly-Admin-Config-Node `file` auswählen.

## 4. Starter-Flow importieren

1. In Node-RED **Menü → Importieren** wählen.
2. `examples/00-first-time-user.json` importieren.
3. Vor dem Deploy `shelly-admin-config` öffnen.
4. Das Dokumentations-Subnetz durch ein autorisiertes Netz ersetzen.
5. Zugangsdaten nur in den Credential-Feldern der Config-Node eintragen.
6. Den dateibasierten Context-Store wählen und deployen.

## 5. Nur-Lese-Prüfungen

Die nummerierten Inject-Nodes in dieser Reihenfolge ausführen: **Full scan**, **Monitor once**, dann **Firmware check**. Erwartete Geräte, Namen, Modelle, IPs, Firmware und Erreichbarkeit prüfen. Ein Firmware-Check installiert nichts.

## 6. Optionales Dashboard

`examples/08-dashboard-safe-change-tls.json` importieren und die benannten Link-Nodes gemäß `examples/README.de.md` verbinden. Bei mehreren Shelly-Admin-Konfigurationen in **Shelly HTTP (authentifiziert)** die gewünschte Konfiguration auswählen.

Vor der Nutzung der Geräte-Links einen TLS-Flottencheck ausführen. Der Link nutzt HTTPS nur bei aktuell verifiziertem TLS und wenn DNS-Name oder IP durch den Zertifikats-SAN abgedeckt sind; andernfalls wird HTTP mit der Inventory-IP verwendet.

## 7. Vor jeder Änderung

`examples/07-safe-change-pipeline.json` verwenden, `dryRun:true` beibehalten, das exakte Ziel prüfen und zuerst ein unkritisches Gerät testen. Geräteändernde Aktionen benötigen eine ausdrückliche Bestätigung. Backups und lokalen Wiederherstellungszugriff bereithalten.
