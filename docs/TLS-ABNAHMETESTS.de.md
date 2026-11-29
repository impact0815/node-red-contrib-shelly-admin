# System- und Abnahmetestplan

Zweck: reproduzierbar prüfen, ob der 0.7.0-Stand mit P0/P1/P2 und integrierter Easy-RSA-/TLS-Automation im eigenen System funktioniert.

## 1. Testaufbau

### Geräte

Mindestens:

- 1 unkritischer Gen2+-Shelly als Canary;
- 1 weiterer Shelly für sequentielle/Peer-/Drift-Tests;
- wenn vorhanden je ein Gerät mit und ohne Authentifizierung;
- kein sicherheitskritischer Aktor (Heizung, Tor, Pumpe, Hauptstrom) im ersten Durchlauf.

Für jedes Gerät festhalten:

| Feld | Wert |
|---|---|
| Geräte-ID / Modell | |
| IP / DNS | |
| Generation / Firmware | |
| Authentifizierung | |
| Geräteklasse | Test |
| Physischer Recovery-Zugang | ja/nein |
| Backup erstellt | Datum/Hash |

### Separate Node-RED-Testinstanz

Produktivdaten nicht direkt verwenden. Empfohlen:

```bash
cp -a /pfad/zur/node-red-data /pfad/zur/node-red-data-test
```

Oder eine frische Volume mit nur den benötigten Testflows. Ports und Containername ändern, damit Produktion parallel weiterläuft. Vor jedem Testlauf:

```bash
docker compose config >/tmp/compose.test.resolved.yml
docker compose pull
docker compose up -d
docker compose ps
docker compose logs --since 10m node-red
```

### Abnahmeevidenz

Pro Testfall speichern:

- Start-/Endzeit;
- Geräte-ID;
- Operation-/Plan-ID;
- erwartetes und tatsächliches Ergebnis;
- relevante, secret-redacted Logs;
- vor/nach Firmware-/Konfigurationsrevision;
- Backup-Checksumme oder Zertifikatsfingerprint;
- PASS/FAIL und Abweichung.

Keine Kennwörter, Backup-Keys oder Private Keys in Screenshots/Logs.

## 2. Stufe A – Paket und Erstnutzererlebnis

### A1. Automatisierte Checks

Im Projekt:

```bash
npm ci
npm test
npm run test:coverage
npm pack --dry-run
```

**PASS:** alle Tests grün; keine unerwarteten Dateien/Secrets im Pack-Inhalt; Node.js-/Node-RED-Versionen erfüllen die dokumentierten Mindeststände.

### A2. Frische Installation

1. leere Node-RED-Testinstanz starten;
2. erzeugtes `.tgz` lokal installieren;
3. Node-RED neu starten;
4. Palette und Editor öffnen;
5. Minimalflow exakt nach README anlegen.

**PASS:** keine manuellen, undokumentierten Schritte; Nodes erscheinen; Konfiguration speichert; Runtime startet ohne Stacktrace.

### A3. Upgrade/Persistenz

1. Kopie eines bisherigen `/data`-/Context-Stands verwenden;
2. auf 0.7.0 aktualisieren;
3. Inventar/Policies/History vergleichen;
4. Node-RED zweimal neu starten.

**PASS:** Migration ist idempotent; keine Geräte oder Richtlinien gehen verloren; Operationen verbleiben nicht dauerhaft `running`.

## 3. Stufe B – Discovery, Inventar und Transport (P0)

### B1. Discovery und dauerhafte Identität

1. Discovery ausführen;
2. Geräteanzahl und IDs dokumentieren;
3. ein Testgerät ausschalten;
4. Discovery erneut ausführen;
5. Gerät wieder einschalten und erneut scannen.

**PASS:** „gespeichert“ und „diesmal gefunden“ bleiben unterscheidbar; Offline wird nicht zu Löschung; wiederkehrendes Gerät erhält dieselbe Identität.

### B2. Mixed Credentials

Mit zwei Testgeräten bzw. nacheinander testen:

- ohne Authentifizierung;
- korrektes Gerätekennwort;
- absichtlich falsches Kennwort;
- Kennwort wechseln und Credential-Referenz aktualisieren.

**PASS:** Fehler ist gerätespezifisch; kein Kennwort in Log/Context; andere Geräte laufen weiter; Korrektur benötigt keinen Inventar-Neuaufbau.

### B3. HTTP/HTTPS und Zertifikatsfehler

- HTTP-Zugriff;
- vertrauenswürdiges HTTPS;
- unbekannte CA;
- SAN-Mismatch;
- Timeout/Connection refused.

**PASS:** Fehlerklassen sind unterscheidbar; kein automatischer Fallback von „vertrauenswürdiges HTTPS erforderlich“ auf unsicheres HTTP ohne explizite Policy.

### B4. 401/429/Retry

Mit Mock/Proxy oder kontrollierter Testumgebung:

- stale Digest nonce;
- einzelne 429-Antwort mit `Retry-After`;
- wiederholte 429;
- Verbindungsabbruch.

**PASS:** pro Gerät serialisierte Requests; begrenztes Backoff; keine Retry-Schleife; andere Geräte werden nicht blockiert; terminaler Fehler enthält keine Credentials.

### B5. Persistenzqueue

Mehrere schnelle Inventar-/Policy-/Observation-Änderungen auslösen und Node-RED direkt danach neu starten.

**PASS:** valide JSON-/State-Struktur; letzte bestätigte Mutation vorhanden; keine teilweise Datei; keine Zeitreise durch verspätete Writes.

## 4. Stufe C – Backup und Restore-Plan (P1)

### C1. Capability-Klassifikation

Geräte mit und ohne native Backup-Unterstützung prüfen.

**PASS:** `supported`, `unsupported` und `temporarily unavailable` werden getrennt; unsupported erzeugt keinen endlosen Fehlerzyklus.

### C2. Dry-Run

Backup-Aktion mit `dryRun=true` für die Testklasse.

**PASS:** Plan zeigt Geräte, Reboot, Wartungsfenster, Speicherort und Ausschlussgründe; kein Gerät rebootet; keine Archivdatei entsteht.

### C3. Verschlüsseltes Einzelbackup

1. genau ein Canary-Gerät;
2. verschlüsselte Sicherung;
3. Reboot/Reachability beobachten;
4. Manifest, Hash und Key-Speicher prüfen.

**PASS:** Archiv vorhanden und nicht leer; SHA-256 stimmt; Encryption Key getrennt vom Archiv; direkte Identität nach Reboot bestätigt; kein Key in Node-RED-Context/Log.

### C4. Abbruch und Wiederanlauf

Während Download oder Reachability-Wartephase Node-RED kontrolliert neu starten.

**PASS:** Operation wird reconciled; keine halbe Datei gilt als gültiges Backup; temporäre Datei wird bereinigt oder eindeutig als unvollständig markiert.

### C5. Retention und Freshness

Mit kurzer Test-Retention/synthetischen Zeitstempeln mehrere Sicherungen erzeugen.

**PASS:** Mindestanzahl und letzte erfolgreiche Sicherung bleiben erhalten; Freshness wechselt nachvollziehbar; Löschungen werden auditiert.

### C6. Restore-Vorschau

Backup desselben Geräts und absichtlich inkompatibles Ziel wählen.

**PASS:** Quelle/Ziel, Modell, Firmware, Timestamp, Encryption-Key-Verfügbarkeit, Netzwerk-/Auth-Risiko, Energiezähler-Risiko und Reboot werden angezeigt; Vorschau verändert kein Gerät.

Einen echten Restore nur in eigener, späterer Wartungsübung mit physischem Recovery durchführen.

## 5. Stufe D – Konfigurationssnapshot und Drift (P2)

### D1. Kanonisierung

Zwei inhaltlich identische Konfigurationen mit anderer JSON-Reihenfolge erfassen.

**PASS:** kein Drift; Secrets sind redigiert oder gehasht.

### D2. Ungeplante Änderung

Am Canary eine harmlose Einstellung manuell ändern, z. B. Gerätename oder LED-Option.

**PASS:** `ConfigurationDrift opened`; Diff nennt Pfad und redigierte alt/neu-Werte; keine Geheimnisse.

### D3. Update/Resolve-Lifecycle

Weitere Änderung vornehmen, dann Sollzustand wiederherstellen.

**PASS:** dieselbe Observation wird aktualisiert statt dupliziert und danach `resolved`.

### D4. Geplante Änderung

Änderung über bestätigten Change-Plan ausführen.

**PASS:** neues Baseline-Segment; kein falscher Drift-Alarm; Operation und Revision sind verknüpft.

### D5. Klassen-Sollzustand und Override

Allgemein → Geräteklasse → Device Override prüfen.

**PASS:** effektiver Wert und Herkunft je Feld sind sichtbar; nur abweichende Geräte werden geplant.

## 6. Stufe E – OTA-Reconciliation (P0)

Auf einem unkritischen Gerät mit verfügbarer Aktualisierung bzw. Mock:

1. Dry-Run;
2. bestätigte Aktualisierung;
3. Verbindung beim finalen Event unterbrechen;
4. Gerät zurückkehren lassen;
5. Node-RED optional neu starten.

**PASS:** tatsächliche installierte Version entscheidet; terminal `succeeded`, `failed-old-version`, `indeterminate` oder `timed-out`; niemals dauerhaft `in progress`.

## 7. Stufe F – Easy-RSA-Hostgrenze

### F1. Statische Prüfungen des Bundles

```bash
npm test
bash -n tools/easyrsa/install-host-service.sh
bash -n tools/easyrsa/shelly-tls-deploy.sh
python3 -m py_compile tools/easyrsa/shelly-pki-broker.py
```

Falls installiert:

```bash
shellcheck tools/easyrsa/*.sh
```

**PASS:** alle Checks grün.

### F2. Dateirechte

```bash
stat -c '%A %U:%G %n' \
  /var/lib/easy-rsa/pki \
  /var/lib/easy-rsa/pki/private/ca.key \
  /run/shelly-pki \
  /run/shelly-pki/broker.sock \
  /etc/shelly-pki/ca.crt
```

**PASS:** CA-Key nur für Broker-Benutzer; Socket 0660; Runtime-Verzeichnis gruppenlesbar/-betretbar; öffentliches CA-Zertifikat lesbar; keine Private Keys im Node-RED-Mount.

### F3. Negativer Zugriffstest

Als unberechtigter Host-Benutzer und aus einem Container ohne `group_add` den Socket öffnen.

**PASS:** Permission denied. Nach Hinzufügen der richtigen numerischen GID und Neuerstellung des Node-RED-Containers funktioniert nur der Broker-Health-Aufruf.

### F4. Broker-Inputvalidierung

Senden:

- ungültigen `pki_name` mit `/` oder Shellzeichen;
- mehr als 16 SANs;
- ungültige IP;
- 1 oder 5000 Tage;
- unbekanntes JSON-Feld;
- Body > Größenlimit.

**PASS:** 400 ohne Easy-RSA-Nebenwirkung; keine Datei im PKI; keine Command Injection; Journal enthält keine PEMs.

### F5. Parallelität

Zwei gültige Issue-Requests gleichzeitig in einer Test-PKI.

**PASS:** Easy-RSA-Index bleibt valide; beide erhalten eindeutige Serialnummern; Operationen sind per Lock serialisiert.

## 8. Stufe G – TLS-Canary

### G1. Dry-Run

`shelly-tls-deploy.sh` ohne `--apply` ausführen.

**PASS:** Identität und Methoden geprüft; keine neue Issued-Datei und kein Geräte-Reboot.

Für den Canary mit Inventory-Name `Shelly-1OG-Flur`, Device-ID `shelly1pmminig3-34b7dac7defc`, DNS-Suffix `schulte.local` und Inventory-IP `192.168.4.26` muss der Node-RED-TLS-Plan zusätzlich exakt ausgeben:

```text
DNS:shelly-1og-flur.schulte.local
IP:192.168.4.26
DNS-Gate: matched
```

Der technische Name `shelly-shelly1pmminig3-34b7dac7defc.schulte.local` ist für diesen benannten Canary kein PASS-Ergebnis.

### G2. Falsche Identität

Erwartete Device-ID absichtlich falsch angeben.

**PASS:** Abbruch vor Ausstellung/Upload.

### G3. Zertifikat ausstellen und deployen

Mit `--apply --confirm <exakte-id>` am unkritischen Canary.

**PASS:** P-256-Zertifikat; SAN korrekt; cert/key passen; Gerät rebootet einmal; HTTPS wird mit `--cacert` ohne `-k` erreicht; HTTPS-Geräte-ID stimmt.

### G4. Negativer Trust-Test

Mit falscher CA auf HTTPS zugreifen.

**PASS:** TLS-Verifikation scheitert. Mit richtiger CA gelingt sie.

### G5. SAN-Test

- DNS-Zugriff mit DNS-SAN;
- IP-Zugriff mit IP-SAN;
- absichtlich anderer Name.

**PASS:** nur passende Namen erfolgreich.

### G5a. DNS-Sicherheits-Gate

1. Den A/AAAA-Eintrag temporär entfernen: Plan muss mit `dns-unresolved` ungeeignet sein.
2. Den Namen temporär auf eine andere Adresse zeigen lassen: Plan muss mit `dns-inventory-ip-mismatch` ungeeignet sein.
3. `shelly-1og-flur.schulte.local` wieder auf `192.168.4.26` setzen: Plan muss `matched` melden.

**PASS:** In beiden Negativfällen werden Broker-Ausstellung und Geräte-Upload nicht gestartet. Erst der Match-Fall darf am einzelnen Canary fortgesetzt werden.

### G6. Reboot und Node-RED-Neustart

Gerät und danach Node-RED neu starten.

**PASS:** Zertifikat bleibt aktiv; Inventar zeigt Fingerprint/Ablauf; keine Operation bleibt `running`; CA-Trust bleibt geladen.

### G7. Failure before reboot

Mismatched Key in einer isolierten Testumgebung simulieren.

**PASS:** `restart_required` wird nicht als erfolgreich akzeptiert; kein automatischer Reboot; HTTP-Recovery bleibt.

### G8. Renewal

Mit synthetisch kurzem Ablauf oder Testzertifikat Rotation planen.

**PASS:** neuer `pki_name` und Fingerprint; altes Zertifikat bleibt bis zum kontrollierten Reboot nutzbar; nach Reboot neuer Fingerprint; Observation resolved.

## 9. Freigabegates

### Gate 1 – Entwicklerfreigabe

- A1 und F1 vollständig PASS;
- Code Review des Broker-Sicherheitsmodells;
- keine Secrets in Git/npm-Paket.

### Gate 2 – Testsystem

- A–F vollständig PASS;
- Backup/Recovery nachgewiesen;
- 24 Stunden stabiler Canary-Betrieb.

### Gate 3 – kleine Pilotgruppe

- 2–5 unkritische Geräte;
- `maxParallel=1`;
- Stop-on-first-failure;
- mindestens ein vollständiger Renewal-Test;
- 7 Tage ohne ungeklärte TLS-/Transportfehler.

### Gate 4 – Produktion

- Geräteklassenweise Freigabe;
- kritische Geräte zuletzt;
- dokumentiertes Break-glass;
- Monitoring für Ablauf, Trust, Reachability und gescheiterte Rotation;
- kein mTLS/Enhanced-Security-Zwang im selben Rollout.

## 10. Gesamterfolg

Der Stand gilt als erfolgreich, wenn alle relevanten Testfälle mit Evidenz PASS sind, kein Secret in Logs/Persistenz auftaucht, Reboots und Prozessneustarts reconciled werden, Backup/Restore-Plan und Drift erwartungsgemäß arbeiten und ein Canary sein Easy-RSA-Zertifikat über vertrauenswürdig verifiziertes HTTPS dauerhaft verwendet.
