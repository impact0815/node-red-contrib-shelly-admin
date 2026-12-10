# @impact0815/node-red-contrib-shelly-admin 1.0.6

## Gezielter Node.js-24-HTTP(S)-Hotfix

Version 1.0.6 ist ein reines Patch-Release auf Basis von 1.0.5. Es behebt in `lib/http-client.js` diesen HTTPS-Fehler unter Node.js 24:

```text
ERR_INVALID_ARG_TYPE: The "options.checkServerIdentity" property must be of type function. Received undefined
```

Der Client lässt `checkServerIdentity` jetzt weg, wenn kein eigener Callback konfiguriert ist. Dadurch verwendet Node.js weiterhin seine integrierte Zertifikats-/Hostnamenprüfung; die TLS-Prüfung wird nicht deaktiviert.

## Beibehaltenes Sicherheitsverhalten

- `rejectUnauthorized` bleibt aktiv, sofern eine bestehende ausdrückliche Konfiguration es nicht auf `false` setzt.
- Konfigurierte CA-Zertifikate und `servername` werden weiterhin an HTTPS übergeben.
- Eine konfigurierte `checkServerIdentity`-Funktion wird weiterhin übergeben und ausgeführt.
- SHA-256-Zertifikats-Fingerprint-Pinning bleibt bei konfiguriertem `fingerprint256` zwingend. Der Peer-Fingerprint wird erfasst, solange der TLS-Socket verfügbar ist, und vor Annahme der Antwort verglichen.
- Hostnamenfehler des Zertifikats und Fingerprint-Abweichungen schlagen weiterhin geschlossen fehl.

## Regressionstests

Die neue Node.js-24-Regressionssuite startet echte lokale HTTP- und HTTPS-Server und prüft:

- normales HTTP ohne undefinierten TLS-Callback;
- CA-vertrauenswürdiges HTTPS mit passendem Hostnamen;
- Ausführung eines eigenen Identity-Callbacks;
- Erfolg bei passendem SHA-256-Zertifikats-Fingerprint;
- Ablehnung eines falschen Hostnamens durch die Standardprüfung; und
- Ablehnung eines falschen Fingerprints.

## Dashboard-Recovery für Verfügbarkeits-Alerts

Die mitgelieferten FlowFuse-Dashboard-Flows gleichen ihren persistenten Alert-Cache jetzt nach einem fehlerfreien, nicht abgebrochenen und strukturell vollständigen Monitor-Lauf ab. Ein alter `availability`-Alert wird nur geschlossen, wenn dasselbe Gerät in einem maßgeblichen `shelly-admin.monitor-result/2`-Snapshot mit vollständiger Geräteliste und konsistenten Flottenzählern ausdrücklich als erreichbar bestätigt wurde. Normale Poll-Ergebnisse mit `processed: 0` und `total: 0` werden akzeptiert, wenn diese strukturellen Nachweise vollständig sind. Echte Offline-Alerts und im Snapshot fehlende Geräte bleiben aktiv beziehungsweise gespeichert; die abgeglichene Recovery bleibt in der Alert-Historie erhalten. Abgebrochene, fehlerhafte, problembehaftete und strukturell unvollständige Ergebnisse löschen keine gespeicherten Alerts.

Die aktiven Observation-Lebenszyklen `opened`, `updated` und `present` werden einheitlich übernommen; `cleared` und `suppressed` entfernen nur den jeweils passenden aktiven Hinweis. Regressionstests decken in beiden Dashboard-Flows 28 gespeicherte gegenüber 27 überwachten Geräten, gültige 0/0-Poll-Zähler, positive vollständige Arbeitszähler, wieder erreichbare und ausdrücklich offline gemeldete Geräte, alle fünf Lebenszyklen, Nicht-Availability-Findings, Abbrüche, Laufzeitfehler, Problemzustände und strukturell unvollständige Snapshots ab.

## Publish-Workflow

Quell- und Release-Archiv enthalten `.github/workflows/publish.yml` mit Node.js 24, unveränderlich gepinnten Action-Commits, `npm ci`, dem verpflichtenden Gate `npm run check`, `npm publish --dry-run` sowie npm Trusted Publishing/OIDC mit Provenance. Ein langlebiges npm-Publishing-Token wird nicht verwendet.

Shelly-Admin-Node-Typen, Ausgänge, Nachrichtenverträge, Persistenzschemata, Discovery-Semantik, Richtlinien, Zugangsdaten und Wartungsaktionen bleiben unverändert.

## Installation

```bash
cd ~/.node-red
npm install @impact0815/node-red-contrib-shelly-admin@1.0.6
```

Alternativ das mitgelieferte Paket direkt installieren:

```bash
npm install /pfad/zu/impact0815-node-red-contrib-shelly-admin-1.0.6.tgz
```

Node-RED danach neu starten und Discovery/Monitoring zunächst nur lesend mit repräsentativen HTTP- und verifizierten HTTPS-Geräten prüfen. Wurde der Dashboard-Flow bereits importiert, muss er durch die mitgelieferte `examples/08-dashboard-safe-change-tls.json` ersetzt werden; die npm-Installation kann einen vorhandenen Node-RED-Flow nicht überschreiben.