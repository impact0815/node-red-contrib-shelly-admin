# Easy-RSA und automatische Shelly-HTTPS-Zertifikate

Diese Betriebsdokumentation beschreibt die sichere Vorbereitung auf einem Raspberry-Pi-Docker-Host. Sie trennt die CA von Node-RED, zeigt die Compose-Änderung und ermöglicht einen überwachten Einzelgeräte-Test.

> **Wichtig:** Version 0.7.0 integriert Planung und bestätigtes, sequentielles Deployment in die bestehende Maintenance-Node. Die Automatik bleibt standardmäßig deaktiviert. Der CLI-Helfer bleibt als unabhängiger Canary- und Recovery-Test erhalten.

## 1. Voraussetzungen

- Raspberry Pi OS/Debian-kompatibler Host mit systemd;
- Docker Engine und Docker Compose v2;
- Node-RED als nicht privilegierter Container;
- Easy-RSA 3 und OpenSSL auf dem Host;
- vorhandene Easy-RSA-PKI mit `ca.crt` und `private/ca.key`;
- `curl`, `jq`, `openssl` und Python 3 für die Hilfsskripte;
- internes DNS oder DHCP-Reservierungen für stabile Shelly-Namen/Adressen;
- mindestens ein unkritisches, physisch erreichbares Testgerät;
- aktuelles Backup der Node-RED-`/data`-Volume und ein Gerätekonfigurations-Backup.

Prüfen:

```bash
docker compose version
python3 --version
openssl version
sudo test -x /usr/share/easy-rsa/easyrsa
sudo test -f /var/lib/easy-rsa/pki/ca.crt
sudo test -f /var/lib/easy-rsa/pki/private/ca.key
```

Pfade bei Bedarf an die bestehende Easy-RSA-Installation anpassen.

## 2. Warum kein PKI-Mount in Node-RED?

Ein Mount wie

```yaml
- /var/lib/easy-rsa/pki:/pki
```

würde jedem kompromittierten Node-RED-Node Zugriff auf die CA und alle privaten Schlüssel geben. Ebenso abzulehnen sind `/var/run/docker.sock`, `privileged: true` oder ein generischer Host-Command-Daemon.

Der vorgesehene Broker akzeptiert nur einen kleinen JSON-Vertrag über einen Unix-Socket und führt ausschließlich fest implementierte Easy-RSA-Operationen aus. Socket-Rechte und eine eigene Gruppe bilden die Zugriffskontrolle.

## 3. PKI vor der Automatisierung prüfen

### 3.1 Empfohlenes CA-Modell

Eine dedizierte Online-Issuing-CA für Shelly-Geräte begrenzt den Schaden bei einer Host-Kompromittierung. Die Root-CA bleibt offline. Die öffentliche CA wird in die Trust Stores der verwaltenden Clients aufgenommen.

Wenn die bestehende CA direkt als Root genutzt wird, diese Entscheidung dokumentieren und mindestens sicherstellen:

```bash
sudo stat -c '%A %U:%G %n' \
  /var/lib/easy-rsa/pki \
  /var/lib/easy-rsa/pki/private/ca.key \
  /var/lib/easy-rsa/pki/ca.crt
openssl x509 -in /var/lib/easy-rsa/pki/ca.crt -noout \
  -subject -issuer -serial -dates -fingerprint -sha256
```

Ein unbeaufsichtigter Dienst kann eine interaktiv passwortgeschützte CA nicht sicher ohne zusätzliche Secret-Verwaltung verwenden. Das CA-Passwort gehört nicht in Node-RED oder Compose. Für systemd kann optional `LoadCredential=` mit `EASYRSA_PASSIN=file:...` ergänzt werden.

### 3.2 Zertifikatsparameter

Shelly-Dokumentation empfiehlt für Embedded-Geräte ECC P-256. Private Keys müssen für den Geräteserver als unverschlüsseltes PEM vorliegen. Der Broker verwendet deshalb:

- `EASYRSA_ALGO=ec`
- `EASYRSA_CURVE=prime256v1`
- Server-Profil
- SAN aus DNS und optional IP
- 365 Tage Default

Der unverschlüsselte Geräteschlüssel ist hochsensibel. Er darf nicht in Debug-Nodes, `msg`, Context, Persistenz oder Support-Bundles verbleiben.

## 4. Host-Broker installieren

Im Bundle-Verzeichnis:

```bash
cd tools/easyrsa
sudo ./install-host-service.sh \
  --pki /var/lib/easy-rsa/pki \
  --easyrsa /usr/share/easy-rsa/easyrsa
```

Der Installer:

1. erzeugt `shelly-pki`, `shelly-pki-client` und einen Systembenutzer;
2. installiert den Broker unter `/opt/shelly-pki-broker`;
3. schreibt `/etc/shelly-pki/broker.env`;
4. kopiert nur das öffentliche CA-Zertifikat nach `/etc/shelly-pki/ca.crt`;
5. schützt die PKI mit Besitzer `shelly-pki` und Modus 0700/0600;
6. aktiviert `shelly-pki-broker.service`;
7. gibt die numerische Client-GID aus.

### Achtung bei gemeinsam genutzter PKI

Der Installer übernimmt den Besitz des angegebenen PKI-Verzeichnisses. Wenn OpenVPN oder ein anderer Dienst dieselbe Easy-RSA-PKI benutzt, **nicht ungeprüft ausführen**. Stattdessen eine separate Shelly-Issuing-PKI anlegen oder die Besitz-/ACL-Regeln manuell abstimmen.

Status und Journal:

```bash
systemctl status shelly-pki-broker --no-pager
journalctl -u shelly-pki-broker --since today
sudo -u shelly-pki curl --unix-socket /run/shelly-pki/broker.sock \
  http://localhost/v1/health | jq
getent group shelly-pki-client
```

Erwartet:

```json
{
  "status": "ok",
  "checks": {
    "easyrsa_executable": true,
    "openssl_available": true,
    "pki_directory": true,
    "ca_certificate": true,
    "ca_private_key": true
  }
}
```

## 5. Docker Compose ändern

Die Datei `examples/docker-compose.easyrsa.yml` ist ein Override. In `.env` die vom Installer ausgegebene GID eintragen:

```dotenv
SHELLY_PKI_CLIENT_GID=1234
```

Vor dem Start die zusammengeführte Konfiguration prüfen:

```bash
docker compose \
  -f docker-compose.yml \
  -f examples/docker-compose.easyrsa.yml \
  config > /tmp/compose.resolved.yml
less /tmp/compose.resolved.yml
```

Besonders prüfen:

- Service-Name stimmt (`node-red` oder anpassen);
- kein PKI-/CA-Key-Mount;
- `/run/shelly-pki` ist read-only eingebunden;
- `/etc/shelly-pki/ca.crt` ist read-only;
- `group_add` enthält die numerische GID;
- bestehende `/data`-, Netzwerk-, Port- und Restart-Einstellungen bleiben erhalten.

Dann:

```bash
docker compose \
  -f docker-compose.yml \
  -f examples/docker-compose.easyrsa.yml \
  up -d
```

Im Container nur die vorgesehenen Objekte prüfen:

```bash
docker compose exec node-red sh -lc '
  id
  test -S /run/shelly-pki/broker.sock
  test -r /etc/shelly-pki/ca.crt
  test ! -e /var/lib/easy-rsa/pki/private/ca.key
'
```

Wenn `curl` im Container vorhanden ist:

```bash
docker compose exec node-red sh -lc '
  curl --unix-socket /run/shelly-pki/broker.sock http://localhost/v1/health
'
```

Fehlende Socket-Berechtigung bedeutet meist: falsche GID, der Container wurde nach GID-Änderung nicht neu erstellt, oder das Runtime-Verzeichnis hat nicht die erwartete Gruppe.

## 6. DNS und SAN vorbereiten

Empfohlen:

1. DHCP-Reservierung pro Shelly;
2. lokaler DNS-A/AAAA-Eintrag, z. B. `shelly-1og-flur.schulte.local`;
3. Zertifikat primär für diesen DNS-Namen;
4. IP-SAN nur bei stabiler Adresse.

Ab Version 0.7.2 wird der Standardname aus dem im Inventar gespeicherten Gerätenamen gebildet: trimmen, Unicode-Diakritika in ASCII überführen, Kleinbuchstaben verwenden, alle Nicht-Alphanumerika zu einzelnen Bindestrichen zusammenfassen und DNS-sicher auf höchstens 63 Zeichen begrenzen. Beispiel: `Shelly-1OG-Flur` wird zu `shelly-1og-flur`. Die technische Shelly-ID bleibt unverändert für Inventar, Auswahl und Identitätsprüfung.

Leere oder nicht in ein ASCII-DNS-Label überführbare Namen sowie Kollisionen nach der Normalisierung verwenden stabil `shelly-<technische-device-id>`. Bei überlangen Labels wird ein deterministischer SHA-256-Kurzsuffix angefügt. Der TLS-Plan weist Quelle und Fallback-Grund aus.

Vor Ausstellung:

```bash
getent hosts shelly-1og-flur.schulte.local
ping -c 1 shelly-1og-flur.schulte.local
```

Der exakt verwendete Zugriffsname muss im SAN stehen. Moderne TLS-Clients akzeptieren einen bloßen CN nicht als Ersatz. `tls-plan` löst den erzeugten DNS-SAN selbst auf und ist nur geeignet, wenn mindestens eine Adresse aufgelöst wird und die aktuelle Inventory-IP darunter ist. `tls-deploy` wiederholt dieses Gate unmittelbar vor der Ausstellung und blockiert bei `dns-unresolved` oder `dns-inventory-ip-mismatch` vor Broker-Aufruf und Upload.

## 7. Gerätevoraussetzungen prüfen

Der Helfer prüft `Shelly.ListMethods`. Manuell:

```bash
curl --digest -u admin \
  -H 'Content-Type: application/json' -d '{}' \
  http://192.168.1.42/rpc/Shelly.ListMethods | jq '.methods'
```

Gesucht:

```text
Shelly.PutHTTPServerCert
Shelly.PutHTTPServerKey
```

Bei Kennwortschutz das Kennwort nicht in Shell-History schreiben. Eine Datei mit Modus 0600 verwenden:

```bash
install -m 0600 /dev/null ~/.config/shelly-test.password
read -rsp 'Shelly password: ' PW; echo
printf '%s\n' "$PW" > ~/.config/shelly-test.password
unset PW
```

## 8. Node-RED konfigurieren

In der bestehenden Shelly-Admin-Config-Node (keine neue Config Node anlegen) unter **Easy-RSA / HTTPS-Zertifikate**:

- Easy-RSA-Zertifikatsautomation aktivieren;
- Socket: `/run/shelly-pki/broker.sock`;
- öffentliche CA: `/etc/shelly-pki/ca.crt`;
- DNS-Suffix: `home.arpa` oder die eigene interne Zone;
- IP-SAN nur bei stabiler Adresse;
- 365 Tage Gültigkeit / Erneuerungsfenster 30 Tage;
- frisches Backup vor Deployment erzwingen.

Die bestehende Config-Node-ID und alle Discovery-/Maintenance-/Monitor-Referenzen bleiben unverändert. Anschließend deployen und im Dashboard zuerst **TLS-Plan prüfen**. Ein echtes Deployment verlangt Wartungsfreigabe und einen zweiten Klick.

## 9. Canary zuerst als Dry-Run

```bash
tools/easyrsa/shelly-tls-deploy.sh \
  --host 192.168.1.42 \
  --device-id shellyplus1pm-aabbccddeeff \
  --dns shelly-kitchen-aabbcc.home.arpa \
  --ip-san 192.168.1.42 \
  --password-file ~/.config/shelly-test.password
```

Der Dry-Run:

- prüft Broker-Health;
- liest und vergleicht die Geräte-ID;
- prüft die beiden RPC-Methoden;
- zeigt den Plan;
- stellt **kein** Zertifikat aus;
- verändert das Gerät **nicht**.

Vor `--apply` zusätzlich:

- natives Gerätekonfigurations-Backup erstellen und prüfen;
- aktuellen HTTP-Zugriff testen;
- physischen Zugriff/Reset-Verfahren kennen;
- Wartungsfenster beginnen;
- genau ein unkritisches Gerät auswählen.

## 10. Überwachtes Canary-Deployment

```bash
tools/easyrsa/shelly-tls-deploy.sh \
  --host 192.168.1.42 \
  --device-id shellyplus1pm-aabbccddeeff \
  --dns shelly-kitchen-aabbcc.home.arpa \
  --ip-san 192.168.1.42 \
  --password-file ~/.config/shelly-test.password \
  --apply \
  --confirm shellyplus1pm-aabbccddeeff
```

Ablauf:

1. Identität und Capability erneut prüfen;
2. P-256-Zertifikat ausstellen;
3. cert/key lokal auf Übereinstimmung prüfen;
4. PEM in 3000-Byte-Chunks hochladen;
5. nur bei `restart_required=true` rebooten;
6. bis zu 120 Sekunden auf HTTPS warten;
7. CA-Kette und Geräte-ID über HTTPS verifizieren;
8. temporäre Schlüsseldateien löschen/überschreiben.

Der Helfer aktiviert Enhanced Security nicht. Das ist Absicht: Im Fehlerfall bleibt HTTP als Recovery-Pfad.

## 11. Erfolg unabhängig prüfen

### Zertifikat und SAN

```bash
openssl s_client \
  -connect 192.168.1.42:443 \
  -servername shelly-kitchen-aabbcc.home.arpa \
  -CAfile /etc/shelly-pki/ca.crt \
  -verify_return_error </dev/null 2>/dev/null |
openssl x509 -noout -subject -issuer -serial -dates -ext subjectAltName -fingerprint -sha256
```

### HTTPS-RPC mit CA-Prüfung

Bei DNS-Zugriff:

```bash
curl --cacert /etc/shelly-pki/ca.crt \
  --digest --user admin \
  https://shelly-kitchen-aabbcc.home.arpa/rpc/Shelly.GetDeviceInfo | jq
```

Bei IP-Zugriff muss diese IP als IP-SAN enthalten sein:

```bash
curl --cacert /etc/shelly-pki/ca.crt \
  --digest --user admin \
  https://192.168.1.42/rpc/Shelly.GetDeviceInfo | jq
```

Nicht mit `curl -k` als Erfolgstest arbeiten; damit würde die Vertrauensprüfung umgangen.

### Neustartbeständigkeit

Gerät kontrolliert erneut rebooten und die beiden Prüfungen wiederholen. Danach Node-RED neu starten und sicherstellen, dass Inventar und Operation nicht in einem Zwischenstatus hängen.

## 12. Recovery

### HTTPS fehlt, HTTP funktioniert

- Enhanced Security ausgeschaltet lassen;
- Geräte-Logs prüfen;
- SAN, PEM und cert/key-Match prüfen;
- neues passendes Paar über HTTP hochladen;
- erst danach erneut rebooten.

Shelly validiert cert/key beim Boot. Ein unvollständiges oder nicht passendes Paar soll den HTTPS-Listener überspringen; HTTP dient in der Pilotphase als Recovery-Pfad.

### Falsches Zertifikat entfernen

Das Entfernen von Serverzertifikat oder Serverkey kann Zertifikat, Key und CA-Bundle gemeinsam entfernen und je nach Gerät Factory-Zertifikate wiederherstellen oder auf HTTP-only zurückfallen. Diese Aktion ist deshalb **destruktiv** und muss separat bestätigt werden. Nicht automatisiert im Pilot-Skript enthalten.

### Socket nicht erreichbar

```bash
systemctl restart shelly-pki-broker
namei -l /run/shelly-pki/broker.sock
stat -c '%A %U:%G %n' /run/shelly-pki /run/shelly-pki/broker.sock
getent group shelly-pki-client
docker compose exec node-red id
```

### Easy-RSA meldet vorhandenen Namen

Jede Rotation verwendet einen neuen `pki_name` mit UTC-Zeitstempel. Nicht einfach vorhandene Dateien löschen; Easy-RSA-Index und Dateisystem müssen konsistent bleiben.

## 13. Betrieb

- tägliche Ablaufprüfung im Inventar;
- Warnung 30 Tage vor Ablauf;
- Rotation zunächst `maxParallel=1`;
- Stop-on-first-failure;
- PKI und Index verschlüsselt sichern;
- CA-Schlüssel getrennt vom Node-RED-Backup sichern;
- Ausgabe von `journalctl` auf Metadaten beschränken;
- keine PEM-Private-Keys in Support-Fälle aufnehmen;
- CRL-/Revocation-Prozess vor mTLS definieren;
- Root-/Issuing-CA-Ablauf in die Langzeitplanung aufnehmen.

## 14. Noch nicht automatisch ausführen

- `Shelly.PutHTTPServerCABundle` und mTLS-Zwang;
- Enhanced Security auf einer ganzen Geräteklasse;
- Zertifikatserneuerung ohne verifiziertes Backup und Recovery;
- parallele Reboots mehrerer kritischer Geräte;
- Zertifikate für Geräte ohne nachgewiesene Methoden;
- Zugriff über wechselnde IP-Adressen ohne passenden DNS-SAN.


## 0.8.0: sequenzieller Flotten-Rollout

Nach erfolgreicher Canary-Abnahme stehen zwei ausdrücklich getrennte Modi zur Verfügung:

```json
{"action":"tls-deploy","allowAll":true,"deploymentMode":"missing-only","dryRun":false,"confirm":true,"failFast":false}
```

`missing-only` prüft jedes Gerät neu und überspringt bereits über die konfigurierte CA verifiziertes HTTPS. Nur geeignete Geräte ohne verifiziertes HTTPS durchlaufen Backup-Gate, Ausstellung, Upload, Reboot und Verifikation.

```json
{"action":"tls-deploy","allowAll":true,"deploymentMode":"force","dryRun":false,"confirm":true,"failFast":false}
```

`force` stellt für jedes geeignete Gerät unabhängig vom bisherigen Zustand ein neues Zertifikat aus und deployt es erneut. Beide Modi bearbeiten höchstens ein Gerät gleichzeitig. Ohne `allowAll:true` oder ohne `confirm:true` wird keine Flottenmutation gestartet.

Nach jedem erfolgreichen Deployment führt der Runtime-Pfad zusätzlich einen lesenden TLS-Plan aus. `response.recheck` und `response.tlsStatus` enthalten den aktualisierten HTTPS-Zustand, CA-/SAN-/Fingerprint-/Identitätsprüfung und das Ablaufdatum. PEM-Inhalte und private Schlüssel werden weder persistiert noch an das Dashboard ausgegeben.

### Capability-Regeln und Fortsetzung ab 0.8.1

- Gen1 unterstützt keine TLS-Serverzertifikate.
- Gen2/Plus mit bekannter Firmware unter 2.0.0 gilt derzeit als nicht fähig.
- Gen2+ wird nur dann als unterstützt markiert, wenn das Gerät **beide** Methoden `Shelly.PutHTTPServerCert` und `Shelly.PutHTTPServerKey` tatsächlich meldet.
- `firmware-below-2.0.0` und `methods-not-advertised` liefern Firmware, Mindestversion, fehlende RPCs, Erklärung und nächste Aktion an UI und Message-API.
- `failFast:false` setzt einen Fehler wie `ERR_TLS_VERIFY_TIMEOUT` gerätebezogen fort; `failFast:true` beendet den Lauf und weist alle noch nicht gestarteten Geräte ausdrücklich als `not-processed` aus.
- Pro Gerät unterscheiden die Outcomes `already-secure`, `unsupported`, `dns-gate-failed`, `updated`, `deployment-failed`, `verification-failed` und `not-processed`.
- Es bleibt immer `maxSimultaneouslyUnavailable:1`.
