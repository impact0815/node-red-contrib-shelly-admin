# @impact0815/node-red-contrib-shelly-admin 1.0.2

## Zweck

1.0.2 ist ein gezieltes Patch-Release auf Basis des finalen, bereinigten 1.0.1-Stands. Sämtliche Privacy-, Disclaimer-, Sicherheits-, Dashboard-, Test- und Release-Hygiene-Änderungen aus 1.0.1 bleiben erhalten. Hinzu kommt die Zertifikatsvorbereitung für Gen2+-Geräte, die die automatischen Shelly-Zertifikats-Upload-RPCs nicht verwenden können.

## Zertifikatsvorbereitung und manueller Upload

- Die Flottenaktion **An alle ohne verifiziertes HTTPS** trennt nun Zertifikatsausstellung und Geräte-Deployment.
- Geräte mit `Shelly.PutHTTPServerCert` und `Shelly.PutHTTPServerKey` durchlaufen weiterhin Ausstellung, automatischen Upload, Reboot und HTTPS-Prüfung.
- Für Gen2+-Geräte ohne diese Upload-RPCs kann auf dem PKI-Host ein geprüftes Zertifikat/Key-Paar vorbereitet werden. Das Ergebnis lautet `prepared-manual-upload`; es erfolgen weder Upload noch Reboot oder Geräteänderung.
- Gen1 bleibt nicht unterstützt und wird ohne Zertifikatsausstellung übersprungen.
- Die neue Aktion **Zertifikate für geeignete Geräte vorbereiten** stellt Zertifikate ohne Upload, Reboot oder Geräteänderung aus – auch für Geräte, die automatischen Upload unterstützen.
- Die Vorbereitung bleibt bei deaktivierter Automation, Unerreichbarkeit, falscher Geräteidentität, fehlendem Broker/CA-Zugriff oder fehlerhaftem DNS-zu-Inventory-IP-Gate fail-closed. Bei DNS-Fehlern wird kein Zertifikat ausgestellt.
- Private Schlüssel erscheinen niemals in Dashboard-, Debug-, Maintenance-History- oder öffentlichen Ergebnis-Messages.

Der Host-Installer installiert jetzt `shelly-pki-export-manual`. Ein Administrator muss den im Dashboard angezeigten Root-Exportbefehl bewusst auf dem PKI-Host ausführen. Das Hilfsprogramm prüft Zertifikat/Key und CA, überschreibt nichts, erzeugt ein Verzeichnis mit Modus 0700, schreibt den Key mit Modus 0600 und legt Prüfsummen sowie Sicherheitshinweise bei.

## Detaillierte Fehlerdiagnose

Normale Gerätedetails und Fleet-/TLS-Ansicht zeigen für jeden TLS-Blocker oder Fehler:

- Inventory-/Gerätename und technische Device-ID;
- Generation und Firmware;
- aktuelle Inventory-IP;
- erzeugten Zertifikats-DNS-Namen;
- aufgelöste DNS-Adresse(n);
- exakten Status-/Reason-Code;
- verständliche deutsche und englische Erklärung; und
- konkrete nächste Aktion.

Aggregierte Zähler sind anklickbare Filter. Ein Klick auf **DNS-Gate**, **nicht unterstützt**, **fehlgeschlagen**, **vorbereitet**, **nicht verarbeitet** oder eine andere Kategorie listet unmittelbar die betroffenen Geräte. Ein DNS-Mismatch wird ausdrücklich als `DNS-IP … ≠ Inventory-IP …` dargestellt. Die Diagnose umfasst nicht auflösbares DNS, DNS-Mismatch, Gen1, fehlende Upload-RPCs, Firmware unter 2.0.0, Backup-Gate, Vorbereitungs-/Deploymentfehler und HTTPS-Verifikationstimeouts.

## Kompatibilität und Sicherheit

- Vorhandene Node-Typen, Config-Node-IDs/-Referenzen, Drei-Ausgangs-Verträge, Inventory-/History-Schemas und 1.0.1-Flows bleiben kompatibel.
- Bereits importierte Dashboard-Flows werden durch npm nicht geändert; für neue Aktion und Diagnose den mitgelieferten 1.0.2-Dashboard-Flow importieren.
- Automatischer Upload bleibt evidenzbasiert und strikt sequenziell.
- Manuelle Vorbereitung ist eine Zertifikatsausstellung und verlangt im mitgelieferten Dashboard weiterhin Wartungsfreigabe, `allowAll:true` und ausdrückliche Bestätigung.
- Privacy-Beispiele bleiben synthetisch (`home.arpa`, RFC-5737-Adressen, synthetische Geräte-IDs). Privacy-Regression und Sicherheitshinweise aus 1.0.1 bleiben aktiv.

## Upgrade

1. Node-RED-Benutzerverzeichnis oder Docker-`/data` sichern.
2. `@impact0815/node-red-contrib-shelly-admin@1.0.2` installieren und Node-RED neu starten.
3. Bestehende `shelly-admin-config`-Node und alle Referenzen behalten.
4. `tools/easyrsa/install-host-service.sh` auf dem PKI-Host erneut ausführen, damit der manuelle Export-Helper installiert wird.
5. Bei Dashboard-Nutzung den alten importierten Dashboard-Tab nach Sicherung des Flows durch `08-dashboard-safe-change-tls-1.0.2.json` ersetzen.
6. Lesenden TLS-Flottencheck ausführen, anklickbare Diagnose prüfen und anschließend genau ein unkritisches, physisch erreichbares Gerät testen.

## Prüfgrenze

Automatisierte Tests decken Auswahl zwischen Vorbereitung/Deployment, DNS-Sperre vor Ausstellung, Secret-Ausschluss, No-Upload-/No-Reboot-Verhalten, Host-Export-Schranken, UI-Befehle, Filter und Detaildiagnose ab. Im Build-Container fand kein Hardware-in-the-loop-Test mit Shelly-Geräten und kein realer manueller Upload statt. Vor breiter Nutzung den dokumentierten Canary-Ablauf vollständig durchführen.
