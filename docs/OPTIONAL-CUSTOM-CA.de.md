# Optional: eigene CA für Shelly-HTTPS verwenden

[English](OPTIONAL-CUSTOM-CA.md) · **Deutsch**

> **Optionale erweiterte Einrichtung.** Shelly Admin funktioniert über HTTP ohne private CA. Zuerst normale Installation sowie lesende Inventar- und Monitoring-Prüfungen abschließen. Zertifikatsautomation nicht aktivieren, während die grundlegenden Flows noch kennengelernt werden.

Diese Anleitung verbindet den TLS-Ablauf von Version 1.0.6 auf einem Linux-/Docker-Host mit einer Easy-RSA-CA. Der private CA-Schlüssel bleibt dabei außerhalb des Node-RED-Containers.

## Was diese Einrichtung bewirkt

1. Easy-RSA und die CA bleiben auf dem Host.
2. Ein kleiner allow-list-basierter Broker läuft unter einem eigenen Systembenutzer.
3. Node-RED erhält ausschließlich Zugriff auf einen Unix-Socket und das öffentliche CA-Zertifikat.
4. Eine bestätigte Maintenance-Aktion fordert genau ein Gerätezertifikat an.
5. Bei vorhandenen Upload-RPCs lädt Shelly Admin Zertifikat/Key hoch, rebootet nur bei Bedarf und prüft CA, SAN, Fingerprint und Geräteidentität über HTTPS.
6. Für Gen2+ ohne Upload-RPCs kann Shelly Admin das Paar ohne Geräteänderung auf dem PKI-Host vorbereiten; ein Administrator exportiert es bewusst lokal und lädt es manuell hoch.

Enhanced Security oder mTLS wird nicht automatisch aktiviert. HTTP bleibt während des Piloten als Recovery-Pfad verfügbar.

## Vor dem Start

Ein unkritisches, physisch erreichbares Testgerät auswählen. IP-Adresse, technische Geräte-ID, Gerätename, Firmware und Reset-/Recovery-Verfahren notieren.

Erforderlich sind:

- Debian/Raspberry Pi OS oder kompatibler Linux-Host;
- Docker Engine und Docker Compose v2 bei Node-RED im Container;
- Easy-RSA 3, OpenSSL, Python 3, `curl` und `jq`;
- stabiles DNS oder eine DHCP-Reservierung;
- aktuelles Backup von Node-RED `/data` und, sofern unterstützt, natives Geräte-Backup;
- für automatischen Upload Firmware 2.0.0 oder neuer **und** beide tatsächlich angebotenen RPC-Methoden:
  - `Shelly.PutHTTPServerCert`
  - `Shelly.PutHTTPServerKey`

Pakete installieren:

```bash
sudo apt update
sudo apt install -y easy-rsa openssl python3 curl jq
```

Prüfen:

```bash
docker compose version
python3 --version
openssl version
sudo test -x /usr/share/easy-rsa/easyrsa
```

## Sicherheitsmodell bewusst wählen

### Für Produktion empfohlen

Eine eigene Shelly-Issuing-CA verwenden. Root-CA offline halten und nur die Issuing-CA Gerätezertifikate signieren lassen. CA-Datenbank und privaten Schlüssel schützen und sichern. Bei verschlüsseltem Issuing-Key einen hostseitigen Secret-Mechanismus wie systemd `LoadCredential=` integrieren; das Passwort niemals in Node-RED, Flow oder Compose-YAML speichern.

### Nur für beaufsichtigtes Labor/Pilot vertretbar

Eine getrennte Online-Easy-RSA-CA ausschließlich für diese Geräte ist einfacher, aber eine Host-Kompromittierung kompromittiert dann auch die CA. Keine OpenVPN-, unternehmensweite oder fachfremde Produktions-PKI wiederverwenden.

Der mitgelieferte Installer ändert Eigentümer und Rechte des gewählten PKI-Verzeichnisses. Ohne geprüfte ACL-/Ownership-Auswirkungen immer ein eigenes Verzeichnis verwenden.

## 1. Eigene Easy-RSA-PKI vorbereiten

Wenn bereits eine dedizierte PKI mit `pki/ca.crt` und `pki/private/ca.key` existiert, mit Schritt 2 fortfahren.

Folgendes erzeugt eine **neue, getrennte Pilot-CA**. Interaktiv ausführen und die Passphrase sicher ablegen:

```bash
sudo install -d -m 0700 /var/lib/shelly-easy-rsa
sudo cp -a /usr/share/easy-rsa/. /var/lib/shelly-easy-rsa/
cd /var/lib/shelly-easy-rsa
sudo ./easyrsa init-pki
sudo ./easyrsa build-ca
```

Dateien und öffentliches Zertifikat prüfen:

```bash
sudo test -f /var/lib/shelly-easy-rsa/pki/ca.crt
sudo test -f /var/lib/shelly-easy-rsa/pki/private/ca.key
sudo openssl x509 \
  -in /var/lib/shelly-easy-rsa/pki/ca.crt \
  -noout -subject -issuer -serial -dates -fingerprint -sha256
```

> Ein verschlüsselter CA-Key ist erst nach Einrichtung eines hostseitigen Passphrase-Mechanismus unbeaufsichtigt nutzbar. Die Passphrase nicht nur für bequemere Automation entfernen. Der Broker unterstützt hostseitige Easy-RSA-Umgebungswerte; das Secret bleibt dennoch außerhalb von Node-RED.

## 2. Host-Broker installieren

Im entpackten Projektverzeichnis:

```bash
cd node-red-contrib-shelly-admin/tools/easyrsa
sudo ./install-host-service.sh \
  --pki /var/lib/shelly-easy-rsa/pki \
  --easyrsa /var/lib/shelly-easy-rsa/easyrsa
```

Der Installer erzeugt dedizierte Benutzer/Gruppen, installiert den Broker unter `/opt/shelly-pki-broker`, schreibt `/etc/shelly-pki/broker.env`, stellt die öffentliche CA als `/etc/shelly-pki/ca.crt` bereit und gibt die numerische Client-Gruppen-ID aus.

Als zusätzliche Absicherung kann `/etc/shelly-pki/broker.env` kommagetrennte Werte für `SHELLY_PKI_ALLOWED_UIDS`, `SHELLY_PKI_ALLOWED_DNS_SUFFIXES` und `SHELLY_PKI_ALLOWED_IP_NETWORKS` setzen. UID-Prüfungen verwenden Linux `SO_PEERCRED` und schlagen bei aktivierter, aber nicht verfügbarer Prüfung geschlossen fehl. Vor Aktivierung die host-sichtbare UID für jeden autorisierten Container/User-Namespace bestätigen. SAN-Beschränkungen blockieren Issuance außerhalb des erlaubten Bereichs, bevor Easy-RSA startet.

> **Private-Key-Bootstrap:** Ein Gerät ohne funktionierendes verifiziertes HTTPS kann beim ersten Zertifikats-Deployment seinen neuen Geräte-Private-Key über HTTP erhalten. Nur in einem isolierten vertrauenswürdigen Netz ausführen, `keyTransport` im Ergebnis prüfen und das Zertifikat bei Verdacht auf Transportoffenlegung rotieren. HTTPS-Zertifikats- oder Verifikationsfehler lösen niemals einen automatischen Downgrade aus.

Diese GID für den Compose-Schritt notieren.

Service prüfen:

```bash
systemctl status shelly-pki-broker --no-pager
journalctl -u shelly-pki-broker --since today --no-pager
sudo -u shelly-pki curl \
  --unix-socket /run/shelly-pki/broker.sock \
  http://localhost/v1/health | jq
```

Alle Health-Checks müssen `true` sein. Kann der Broker einen verschlüsselten CA-Key nicht öffnen, zuerst die hostseitige Credential-Lösung einrichten; das Passwort nicht nach Node-RED kopieren.

## 3. Node-RED-Container minimal berechtigen

Das Beispiel-Override neben die bestehende Compose-Datei kopieren oder direkt referenzieren. Die GID des Installers in `.env` eintragen:

```dotenv
SHELLY_PKI_CLIENT_GID=1234
```

Zusammengeführte Konfiguration vor dem Start prüfen:

```bash
docker compose \
  -f docker-compose.yml \
  -f node-red-contrib-shelly-admin/examples/docker-compose.easyrsa.yml \
  config > /tmp/compose.resolved.yml
less /tmp/compose.resolved.yml
```

Folgendes prüfen:

- Service-Name passt zur Node-RED-Installation;
- `/run/shelly-pki` ist read-only;
- `/etc/shelly-pki/ca.crt` ist read-only;
- `group_add` enthält die numerische Client-GID;
- PKI-Verzeichnis und privater CA-Key sind **nicht** gemountet;
- `/var/run/docker.sock` ist **nicht** gemountet;
- bestehende `/data`-, Port-, Netzwerk- und Restart-Einstellungen bleiben erhalten.

Node-RED starten/neu erstellen:

```bash
docker compose \
  -f docker-compose.yml \
  -f node-red-contrib-shelly-admin/examples/docker-compose.easyrsa.yml \
  up -d
```

Im Container prüfen:

```bash
docker compose exec node-red sh -lc '
  id
  test -S /run/shelly-pki/broker.sock
  test -r /etc/shelly-pki/ca.crt
  test ! -e /var/lib/shelly-easy-rsa/pki/private/ca.key
'
```

Bei fehlendem Socket-Zugriff Container-Gruppen mit `getent group shelly-pki-client` vergleichen, GID korrigieren und den Container neu erstellen.

## 4. DNS und Gerät vorbereiten

Einen stabilen lokalen DNS-Namen anlegen, zum Beispiel:

```text
shelly-kueche.home.arpa -> 192.0.2.42
```

Aus der Node-RED-Host-/Containerumgebung prüfen:

```bash
getent hosts shelly-kueche.home.arpa
```

Die Auflösung muss die aktuelle Inventory-IP enthalten. Shelly Admin wiederholt dieses DNS-Gate unmittelbar vor der Ausstellung und bricht bei Abweichung sicher ab.

Gerätemethoden prüfen, ohne das Passwort in die Shell-History zu schreiben:

```bash
curl --digest --user admin \
  -H 'Content-Type: application/json' \
  -d '{}' \
  http://192.0.2.42/rpc/Shelly.ListMethods |
  jq '.methods | map(select(test("Shelly.PutHTTPServer(Cert|Key)")))'
```

Für **automatischen Upload** müssen beide Methoden erscheinen. Andernfalls unterstützte Stable-Firmware installieren und erneut prüfen oder die 1.0.2-Zertifikatsvorbereitung mit beaufsichtigtem manuellem Upload verwenden, sofern die lokale Geräte-UI dies unterstützt. Die Generation allein beweist keine Auto-Upload-Capability. Gen1 bleibt von der Vorbereitung ausgeschlossen.

## 5. Vorhandene Shelly-Admin-Config-Node einstellen

Keine Ersatz-Config-Node anlegen. In der vorhandenen Node die optionalen Easy-RSA-/HTTPS-Felder setzen:

- Zertifikatsautomation aktivieren;
- Broker-Socket: `/run/shelly-pki/broker.sock`;
- öffentliche CA: `/etc/shelly-pki/ca.crt`;
- DNS-Suffix: interne Zone, z. B. `home.arpa`;
- IP-SAN nur bei stabiler/reservierter Adresse;
- Gültigkeit: 365 Tage;
- Erneuerungsfenster: 30 Tage;
- frisches Backup vor Deployment erzwingen.

Flow deployen. Bestehende Node-IDs und Discovery-/Monitor-/Maintenance-Referenzen unverändert lassen.

## 6. Nur lesenden Canary-Plan ausführen

In [`examples/08-dashboard-safe-change-tls.json`](../examples/08-dashboard-safe-change-tls.json) ein unkritisches Gerät auswählen und zuerst **TLS planen/prüfen** ausführen. Entsprechende Nachricht:

```json
{
  "action": "tls-plan",
  "devices": ["EXAKTE-GERAETE-ID-EINTRAGEN"],
  "dryRun": true,
  "confirm": false,
  "failFast": true
}
```

Prüfen:

- exakte Geräte-ID und Inventory-IP;
- Generation und Firmware;
- beide erforderlichen RPC-Methoden;
- erzeugte DNS- und IP-SANs;
- DNS-zu-Inventory-IP-Gate;
- Broker-Health; und
- Anforderung an Backup-Frische.

Ein Plan darf kein Zertifikat ausstellen oder hochladen.

## 7. Genau einen Canary deployen

Erst wenn Plan, Backup, HTTP-Recovery und Wartungsfenster stimmen:

```json
{
  "action": "tls-deploy",
  "devices": ["EXAKTE-GERAETE-ID-EINTRAGEN"],
  "deploymentMode": "selected",
  "dryRun": false,
  "confirm": true,
  "failFast": true
}
```

Erwarteter Ablauf:

1. Identitäts-, Capability-, DNS- und Backup-Gate;
2. genau eine P-256-Zertifikatsausstellung;
3. lokale Zertifikat-/Key-/CA-/SAN-Prüfung;
4. geordneter Chunk-Upload;
5. Reboot erst nach Annahme des vollständigen Paars;
6. Warten auf HTTPS; und
7. Prüfung von CA, DNS-SAN, IP-SAN, Fingerprint und Geräteidentität.

Die Gerätekachel darf erst nach erfolgreichem frischem Recheck auf **HTTPS verifiziert** wechseln.

## 8. Unabhängig verifizieren

Zertifikat und SANs:

```bash
openssl s_client \
  -connect 192.0.2.42:443 \
  -servername shelly-kueche.home.arpa \
  -CAfile /etc/shelly-pki/ca.crt \
  -verify_return_error </dev/null 2>/dev/null |
openssl x509 -noout -subject -issuer -serial -dates \
  -ext subjectAltName -fingerprint -sha256
```

HTTPS-RPC mit Zertifikatsprüfung:

```bash
curl --cacert /etc/shelly-pki/ca.crt \
  --digest --user admin \
  https://shelly-kueche.home.arpa/rpc/Shelly.GetDeviceInfo | jq
```

`curl -k` nicht als Erfolgstest verwenden; es deaktiviert Vertrauens- und Hostnamenprüfung.

## 9. Vorsichtig auf die Flotte ausweiten

Zuerst lesenden Flotten-Recheck ausführen:

```json
{"action":"tls-plan","allowAll":true,"dryRun":true,"failFast":false}
```

Danach bevorzugt `missing-only`:

```json
{"action":"tls-deploy","allowAll":true,"deploymentMode":"missing-only","dryRun":false,"confirm":true,"failFast":false}
```

In 1.0.2 deployt diese Aktion automatisch zu Geräten mit beiden Upload-RPCs und bereitet für geeignete Gen2+-Geräte ohne diese RPCs ein Zertifikat für manuellen Upload vor. Für Gen1 und bei fehlerhaftem DNS-Gate erfolgt keine Ausstellung.

Nur vorbereiten – ohne Upload, Reboot oder Geräteänderung:

```json
{"action":"tls-prepare","allowAll":true,"dryRun":false,"confirm":true,"failFast":false}
```

Das Ergebnis enthält PKI-Namen und sicheren Host-Exportbefehl, niemals aber den privaten Schlüssel. Auf dem PKI-Host das Ziel durch einen geschützten, neuen Pfad ersetzen:

```bash
sudo /usr/local/sbin/shelly-pki-export-manual \
  --pki-name 'EXAKTEN-PKI-NAMEN-AUS-ERGEBNIS-EINTRAGEN' \
  --output-dir /root/shelly-manueller-export/EXAKTEN-PKI-NAMEN-AUS-ERGEBNIS-EINTRAGEN
```

Der Helper überschreibt nichts, prüft Paar und CA, erzeugt ein Verzeichnis mit Modus 0700 und schreibt `server.key` mit Modus 0600. `server.crt` und `server.key` nur über den dokumentierten lokalen Administrationsweg des Geräts hochladen. Nur neu starten, wenn die Gerätedokumentation dies verlangt; danach lesenden TLS-Check ausführen. Export nach erfolgreicher Prüfung sicher löschen. `server.key` niemals in Node-RED-Messages, Debug-Nodes, Flows, Logs, Screenshots, Support-Bundles, Cloudspeicher oder öffentliche Repositories übernehmen.

`force` nur für eine bewusst geplante vollständige Neuausstellung:

```json
{"action":"tls-deploy","allowAll":true,"deploymentMode":"force","dryRun":false,"confirm":true,"failFast":false}
```

Die Verarbeitung bleibt sequenziell. Maintenance-Fortschritt und HTTPS-Labels der Kacheln beobachten. Dashboard-Zähler sind anklickbare Filter; jede Diagnosezeile zeigt Geräteidentität, Generation, Firmware, Inventory-IP, erzeugten DNS-Namen, aufgelöste Adressen, exakten Reason-Code, Erklärung und nächste Aktion. Nicht unterstützte, fehlgeschlagene, vorbereitete, DNS-blockierte und nicht verarbeitete Geräte bleiben ausdrücklich sichtbar und müssen einzeln geprüft werden.

## Recovery und häufige Probleme

### Broker-Socket nicht verfügbar

```bash
systemctl restart shelly-pki-broker
namei -l /run/shelly-pki/broker.sock
stat -c '%A %U:%G %n' /run/shelly-pki /run/shelly-pki/broker.sock
getent group shelly-pki-client
docker compose exec node-red id
```

### DNS-Gate fehlgeschlagen

Inventory-IP mit `getent hosts <zertifikatsname>` vergleichen. DNS oder Inventory-Adresse korrigieren; das Gate nicht umgehen.

### HTTPS fehlgeschlagen, HTTP funktioniert

Enhanced Security ausgeschaltet lassen, gespeicherten Fehler prüfen, SANs und Zertifikat/Key-Paar verifizieren und erst nach verstandener Ursache gezielt dieses eine Gerät erneut deployen.

### Falsches Zertifikat muss entfernt werden

Das Entfernen von Serverzertifikat/-key kann destruktiv und gerätespezifisch sein. Factory-Material kann wiederhergestellt werden oder das Gerät auf HTTP-only zurückfallen. Dokumentiertes Geräte-Recovery-Verfahren verwenden und am Canary testen; dies ist bewusst keine automatische Flottenaktion.

## Abschlusscheckliste

- [ ] Node-RED arbeitet normal ohne Zugriff auf den privaten CA-Key.
- [ ] Broker-Health ist vollständig grün.
- [ ] DNS löst auf die Inventory-IP auf.
- [ ] Beide Zertifikats-RPCs werden angeboten.
- [ ] Lesender Canary-Plan ist korrekt.
- [ ] Frisches Backup und physischer Recovery-Zugriff sind vorhanden.
- [ ] Ein Canary-Deployment ist unabhängig verifiziert.
- [ ] Neustartbeständigkeit ist geprüft.
- [ ] Lesender Flotten-Recheck wurde vor `missing-only` geprüft.
- [ ] Backup von CA-Datenbank/Key und Ablaufüberwachung sind dokumentiert.

Weitere technische und Recovery-Details stehen in der älteren Betriebsreferenz [`EASY-RSA-TLS-AUTOMATION.de.md`](EASY-RSA-TLS-AUTOMATION.de.md) und den [TLS-Abnahmetests](TLS-ABNAHMETESTS.de.md).
