# Optional: use your own CA for Shelly HTTPS

[Deutsch](OPTIONAL-CUSTOM-CA.de.md) · **English (default)**

> **Optional advanced setup.** Shelly Admin works over HTTP without a private CA. Complete the ordinary installation and read-only inventory/monitoring checks first. Do not enable certificate automation while learning the basic flows.

This guide shows a beginner-safe path for connecting the 1.0.5 TLS workflow to an Easy-RSA CA on a Linux/Docker host. It deliberately keeps the CA private key outside the Node-RED container.

## What this setup does

1. Easy-RSA and the CA remain on the host.
2. A small allow-listed broker runs as a dedicated system user.
3. Node-RED receives access only to a Unix socket and the public CA certificate.
4. A confirmed Maintenance action asks the broker for one device certificate.
5. When upload RPCs exist, Shelly Admin uploads the certificate/key, reboots only when required, and verifies CA, SAN, fingerprint, and device identity over HTTPS.
6. For Gen2+ without upload RPCs, Shelly Admin can prepare the pair on the PKI host without changing the device; an administrator performs a deliberate host-local export and manual upload.

It does **not** automatically enable Enhanced Security or mTLS. HTTP remains available as a recovery path during the pilot.

## Before you begin

Use a non-critical Shelly that is physically reachable. Record its IP address, technical device ID, configured device name, firmware, and reset/recovery procedure.

You need:

- Debian/Raspberry Pi OS or a compatible Linux host;
- Docker Engine and Docker Compose v2 when Node-RED runs in Docker;
- Easy-RSA 3, OpenSSL, Python 3, `curl`, and `jq`;
- stable DNS or a DHCP reservation;
- a current backup of Node-RED `/data` and, when supported, a native device backup;
- for automatic upload, firmware 2.0.0 or later **and** both advertised RPC methods:
  - `Shelly.PutHTTPServerCert`
  - `Shelly.PutHTTPServerKey`

Install common prerequisites:

```bash
sudo apt update
sudo apt install -y easy-rsa openssl python3 curl jq
```

Check them:

```bash
docker compose version
python3 --version
openssl version
sudo test -x /usr/share/easy-rsa/easyrsa
```

## Security model: choose the CA deliberately

### Recommended for production

Use a dedicated Shelly issuing CA. Keep the root CA offline and let only the issuing CA sign device certificates. Protect and back up both the CA database and private key. If the issuing key is encrypted, integrate a host-side secret mechanism such as systemd `LoadCredential=`; never place its password in Node-RED, a flow, or Compose YAML.

### Acceptable only for a supervised lab/pilot

A separate online Easy-RSA CA dedicated to these devices is simpler, but compromise of that host compromises the CA. Do not reuse an OpenVPN, organization-wide, or unrelated production PKI.

The supplied installer changes ownership and permissions of the selected PKI directory. Always use a dedicated directory unless you have reviewed the ownership/ACL impact.

## 1. Prepare a dedicated Easy-RSA PKI

If you already have a dedicated PKI with `pki/ca.crt` and `pki/private/ca.key`, skip to step 2.

The following creates a **new, separate pilot CA**. Run it interactively and store the passphrase securely:

```bash
sudo install -d -m 0700 /var/lib/shelly-easy-rsa
sudo cp -a /usr/share/easy-rsa/. /var/lib/shelly-easy-rsa/
cd /var/lib/shelly-easy-rsa
sudo ./easyrsa init-pki
sudo ./easyrsa build-ca
```

Confirm the files and inspect the public certificate:

```bash
sudo test -f /var/lib/shelly-easy-rsa/pki/ca.crt
sudo test -f /var/lib/shelly-easy-rsa/pki/private/ca.key
sudo openssl x509 \
  -in /var/lib/shelly-easy-rsa/pki/ca.crt \
  -noout -subject -issuer -serial -dates -fingerprint -sha256
```

> An encrypted CA key cannot be used unattended until a host-side passphrase mechanism is configured. Do not remove the passphrase merely to make automation easier. The broker supports host-side Easy-RSA environment configuration; the secret still belongs outside Node-RED.

## 2. Install the host broker

From the extracted project directory:

```bash
cd node-red-contrib-shelly-admin/tools/easyrsa
sudo ./install-host-service.sh \
  --pki /var/lib/shelly-easy-rsa/pki \
  --easyrsa /var/lib/shelly-easy-rsa/easyrsa
```

The installer creates dedicated users/groups, installs the broker under `/opt/shelly-pki-broker`, writes `/etc/shelly-pki/broker.env`, exposes the public CA at `/etc/shelly-pki/ca.crt`, and prints the numeric client group ID.

For defense in depth, `/etc/shelly-pki/broker.env` can set comma-separated `SHELLY_PKI_ALLOWED_UIDS`, `SHELLY_PKI_ALLOWED_DNS_SUFFIXES`, and `SHELLY_PKI_ALLOWED_IP_NETWORKS`. UID checks use Linux `SO_PEERCRED` and fail closed when configured but unavailable. Confirm the host-visible UID for every authorized container/user namespace before enabling it. SAN restrictions reject out-of-scope issuance before Easy-RSA runs.

> **Private-key bootstrap:** a device without working verified HTTPS may receive its new device private key over HTTP during the first certificate deployment. Run this only on an isolated trusted network, inspect `keyTransport` in the result, and rotate the certificate if transport exposure is suspected. HTTPS certificate or verification failures never trigger an automatic downgrade.

Save that group ID for the Compose step.

Verify the service:

```bash
systemctl status shelly-pki-broker --no-pager
journalctl -u shelly-pki-broker --since today --no-pager
sudo -u shelly-pki curl \
  --unix-socket /run/shelly-pki/broker.sock \
  http://localhost/v1/health | jq
```

Every health check should be `true`. If the CA key is encrypted and the broker cannot open it, configure the host-side credential first; do not copy the password into Node-RED.

## 3. Give the Node-RED container minimal access

Copy the example override next to your existing Compose file or reference it directly. Put the numeric group ID from the installer into `.env`:

```dotenv
SHELLY_PKI_CLIENT_GID=1234
```

Review the merged configuration before starting it:

```bash
docker compose \
  -f docker-compose.yml \
  -f node-red-contrib-shelly-admin/examples/docker-compose.easyrsa.yml \
  config > /tmp/compose.resolved.yml
less /tmp/compose.resolved.yml
```

Verify all of the following:

- the service name matches your Node-RED service;
- `/run/shelly-pki` is read-only;
- `/etc/shelly-pki/ca.crt` is read-only;
- `group_add` contains the numeric client GID;
- the PKI directory and CA private key are **not** mounted;
- `/var/run/docker.sock` is **not** mounted;
- existing `/data`, ports, network, and restart settings remain unchanged.

Start/recreate Node-RED:

```bash
docker compose \
  -f docker-compose.yml \
  -f node-red-contrib-shelly-admin/examples/docker-compose.easyrsa.yml \
  up -d
```

Check access from inside the container:

```bash
docker compose exec node-red sh -lc '
  id
  test -S /run/shelly-pki/broker.sock
  test -r /etc/shelly-pki/ca.crt
  test ! -e /var/lib/shelly-easy-rsa/pki/private/ca.key
'
```

If the socket is not accessible, compare the container groups with `getent group shelly-pki-client`, correct the GID, and recreate the container.

## 4. Prepare DNS and the device

Create a stable local DNS name. Example:

```text
shelly-kitchen.home.arpa -> 192.0.2.42
```

Verify it **from the Node-RED host/container environment**:

```bash
getent hosts shelly-kitchen.home.arpa
```

The resolved address must include the current inventory IP. Shelly Admin repeats this DNS gate immediately before issuance and fails closed when it does not match.

Check the device methods without putting the password in shell history:

```bash
curl --digest --user admin \
  -H 'Content-Type: application/json' \
  -d '{}' \
  http://192.0.2.42/rpc/Shelly.ListMethods |
  jq '.methods | map(select(test("Shelly.PutHTTPServer(Cert|Key)")))'
```

Both methods must appear for **automatic upload**. If they do not, update to a supported stable firmware and check again, or use 1.0.2 certificate preparation followed by a supervised manual upload if the device's own local UI supports it. Generation alone is not proof of automatic-upload capability. Gen1 remains excluded from preparation.

## 5. Configure the existing Shelly Admin config node

Do **not** create a replacement config node. Open the existing one and set the optional Easy-RSA/HTTPS fields:

- enable certificate automation;
- broker socket: `/run/shelly-pki/broker.sock`;
- public CA: `/etc/shelly-pki/ca.crt`;
- DNS suffix: your internal zone, for example `home.arpa`;
- include an IP SAN only for stable/reserved addresses;
- validity: 365 days;
- renewal window: 30 days;
- require a fresh backup before deployment.

Deploy the flow. Existing node IDs and Discovery/Monitor/Maintenance references must remain unchanged.

## 6. Run a read-only Canary plan

In [`examples/08-dashboard-safe-change-tls.json`](../examples/08-dashboard-safe-change-tls.json), choose one non-critical device and run **TLS plan/check** first. Equivalent message:

```json
{
  "action": "tls-plan",
  "devices": ["REPLACE-WITH-EXACT-DEVICE-ID"],
  "dryRun": true,
  "confirm": false,
  "failFast": true
}
```

Review:

- exact device ID and inventory IP;
- generation and firmware;
- both required RPC methods;
- generated DNS and IP SANs;
- DNS-to-inventory-IP gate;
- broker health; and
- backup freshness requirement.

A plan must not issue or upload a certificate.

## 7. Deploy to one Canary

Only after the plan is correct, the backup is current, HTTP recovery works, and a maintenance window is open:

```json
{
  "action": "tls-deploy",
  "devices": ["REPLACE-WITH-EXACT-DEVICE-ID"],
  "deploymentMode": "selected",
  "dryRun": false,
  "confirm": true,
  "failFast": true
}
```

Expected sequence:

1. identity, capability, DNS, and backup gate;
2. one P-256 certificate issuance;
3. local certificate/key/CA/SAN validation;
4. ordered chunk upload;
5. reboot only after the complete pair is accepted;
6. HTTPS recovery wait; and
7. CA, DNS SAN, IP SAN, fingerprint, and device identity verification.

The device card should change to **HTTPS verified** only after the fresh recheck succeeds.

## 8. Verify independently

Certificate and SANs:

```bash
openssl s_client \
  -connect 192.0.2.42:443 \
  -servername shelly-kitchen.home.arpa \
  -CAfile /etc/shelly-pki/ca.crt \
  -verify_return_error </dev/null 2>/dev/null |
openssl x509 -noout -subject -issuer -serial -dates \
  -ext subjectAltName -fingerprint -sha256
```

HTTPS RPC with certificate verification:

```bash
curl --cacert /etc/shelly-pki/ca.crt \
  --digest --user admin \
  https://shelly-kitchen.home.arpa/rpc/Shelly.GetDeviceInfo | jq
```

Do not use `curl -k` as a success test; it disables trust and hostname verification.

## 9. Expand carefully to the fleet

Run the read-only fleet recheck first:

```json
{"action":"tls-plan","allowAll":true,"dryRun":true,"failFast":false}
```

Then prefer `missing-only`:

```json
{"action":"tls-deploy","allowAll":true,"deploymentMode":"missing-only","dryRun":false,"confirm":true,"failFast":false}
```

In 1.0.2 this action deploys automatically to devices that advertise both upload RPCs and prepares a certificate for manual upload on eligible Gen2+ devices that do not. It does not issue for Gen1 or any device failing the DNS gate.

To prepare certificates only, without upload, reboot, or device change:

```json
{"action":"tls-prepare","allowAll":true,"dryRun":false,"confirm":true,"failFast":false}
```

The result contains a PKI name and a safe host export command, but never a private key. On the PKI host, replace the output directory with a protected, new path:

```bash
sudo /usr/local/sbin/shelly-pki-export-manual \
  --pki-name 'COPY-EXACT-PKI-NAME-FROM-RESULT' \
  --output-dir /root/shelly-manual-export/COPY-EXACT-PKI-NAME-FROM-RESULT
```

The helper refuses overwrite, verifies the pair and CA, creates a mode-0700 directory, and writes `server.key` with mode 0600. Upload `server.crt` and `server.key` only through the device's documented local administration workflow. Reboot only when the device documentation requires it, then run the read-only TLS check. Securely delete the export after successful verification. Never place `server.key` in Node-RED messages, Debug nodes, flows, logs, screenshots, support bundles, cloud storage, or public repositories.

Use `force` only for a deliberate full reissue:

```json
{"action":"tls-deploy","allowAll":true,"deploymentMode":"force","dryRun":false,"confirm":true,"failFast":false}
```

All device work remains sequential. Watch the Maintenance progress output and the HTTPS labels on the cards. Dashboard counters are clickable filters; each diagnostic row exposes device identity, generation, firmware, inventory IP, generated DNS name, resolved addresses, exact reason code, explanation, and next action. Unsupported, failed, prepared, DNS-gated, and not-processed devices remain explicit and require separate review.

## Recovery and common problems

### Broker socket unavailable

```bash
systemctl restart shelly-pki-broker
namei -l /run/shelly-pki/broker.sock
stat -c '%A %U:%G %n' /run/shelly-pki /run/shelly-pki/broker.sock
getent group shelly-pki-client
docker compose exec node-red id
```

### DNS gate failed

Compare the inventory IP with `getent hosts <certificate-name>`. Correct DNS or the inventory address; do not bypass the gate.

### HTTPS failed but HTTP still works

Keep Enhanced Security off, inspect the recorded error, verify the SANs and certificate/key pair, and redeploy to that one device only after the cause is understood.

### Wrong certificate must be removed

Removing the server certificate/key can be destructive and device-specific. It may restore factory material or return the device to HTTP-only mode. Use the device's documented recovery procedure and test on the Canary; this is intentionally not an automatic fleet action.

## Completion checklist

- [ ] Node-RED works normally without CA private-key access.
- [ ] Broker health is green.
- [ ] DNS resolves to the inventory IP.
- [ ] Both certificate RPC methods are advertised.
- [ ] Read-only Canary plan is correct.
- [ ] Fresh backup and physical recovery are available.
- [ ] One Canary deployment is independently verified.
- [ ] Reboot persistence is verified.
- [ ] Read-only fleet recheck is reviewed before `missing-only`.
- [ ] CA database/key backups and renewal monitoring are documented.

For lower-level details and recovery background, see the legacy operations reference [`EASY-RSA-TLS-AUTOMATION.de.md`](EASY-RSA-TLS-AUTOMATION.de.md) and the [TLS acceptance tests](TLS-ABNAHMETESTS.de.md).
