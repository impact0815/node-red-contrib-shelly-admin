#!/usr/bin/env bash
set -Eeuo pipefail
umask 027

usage() {
  cat <<'EOF'
Usage: sudo ./install-host-service.sh [--pki DIR] [--easyrsa FILE]

Installs the local Unix-socket PKI broker. It does not initialize or modify the
CA. The specified Easy-RSA PKI must already contain ca.crt and private/ca.key.
EOF
}

PKI_DIR=/var/lib/easy-rsa/pki
EASYRSA_BIN=/usr/share/easy-rsa/easyrsa
while (($#)); do
  case "$1" in
    --pki) PKI_DIR=${2:?missing value}; shift 2 ;;
    --easyrsa) EASYRSA_BIN=${2:?missing value}; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
done

if [[ ${EUID} -ne 0 ]]; then
  echo "Run as root with sudo." >&2
  exit 1
fi
for command in python3 openssl getent install systemctl sha256sum; do
  command -v "$command" >/dev/null || { echo "Missing command: $command" >&2; exit 1; }
done
[[ "$PKI_DIR" =~ ^/[A-Za-z0-9_./-]+$ ]] || { echo "PKI path contains unsupported characters" >&2; exit 1; }
[[ "$EASYRSA_BIN" =~ ^/[A-Za-z0-9_./-]+$ ]] || { echo "Easy-RSA path contains unsupported characters" >&2; exit 1; }
[[ -x "$EASYRSA_BIN" ]] || { echo "Easy-RSA executable not found: $EASYRSA_BIN" >&2; exit 1; }
[[ -f "$PKI_DIR/ca.crt" ]] || { echo "Missing $PKI_DIR/ca.crt" >&2; exit 1; }
[[ -f "$PKI_DIR/private/ca.key" ]] || { echo "Missing $PKI_DIR/private/ca.key" >&2; exit 1; }
PKI_PARENT=$(dirname "$PKI_DIR")

getent group shelly-pki >/dev/null || groupadd --system shelly-pki
getent group shelly-pki-client >/dev/null || groupadd --system shelly-pki-client
id shelly-pki >/dev/null 2>&1 || useradd \
  --system --gid shelly-pki --groups shelly-pki-client \
  --home-dir /var/lib/easy-rsa --no-create-home --shell /usr/sbin/nologin shelly-pki
usermod -a -G shelly-pki-client shelly-pki
CLIENT_GID=$(getent group shelly-pki-client | cut -d: -f3)

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
install -d -o root -g root -m 0755 /opt/shelly-pki-broker
install -o root -g root -m 0755 "$SCRIPT_DIR/shelly-pki-broker.py" \
  /opt/shelly-pki-broker/shelly-pki-broker.py
install -o root -g root -m 0750 "$SCRIPT_DIR/shelly-pki-export-manual" \
  /usr/local/sbin/shelly-pki-export-manual
install -d -o root -g shelly-pki -m 0750 /etc/shelly-pki

cat >/etc/shelly-pki/broker.env <<EOF
EASYRSA_BIN=$EASYRSA_BIN
EASYRSA_PKI=$PKI_DIR
SHELLY_PKI_SOCKET=/run/shelly-pki/broker.sock
SHELLY_PKI_SOCKET_MODE=0660
SHELLY_PKI_SOCKET_GID=$CLIENT_GID
SHELLY_PKI_DEFAULT_DAYS=365
SHELLY_PKI_MAX_DAYS=825
SHELLY_PKI_MAX_REQUEST_BYTES=65536
SHELLY_PKI_LOG_LEVEL=INFO
# Optional defense in depth. Set comma-separated host UIDs after confirming the
# UID seen by SO_PEERCRED for every authorized Node-RED/container client.
SHELLY_PKI_ALLOWED_UIDS=
# Optional issuance scope. Example: home.arpa and 192.0.2.0/24.
SHELLY_PKI_ALLOWED_DNS_SUFFIXES=
SHELLY_PKI_ALLOWED_IP_NETWORKS=
EOF
chown root:shelly-pki /etc/shelly-pki/broker.env
chmod 0640 /etc/shelly-pki/broker.env
install -o root -g root -m 0644 "$PKI_DIR/ca.crt" /etc/shelly-pki/ca.crt

# The broker user must own the online issuing PKI. Review before accepting this
# change if the directory is shared with another Easy-RSA workflow.
chown -R shelly-pki:shelly-pki "$PKI_DIR"
find "$PKI_DIR" -type d -exec chmod 0700 {} +
find "$PKI_DIR" -type f -exec chmod 0600 {} +
chmod 0644 "$PKI_DIR/ca.crt"

sed "s|ReadWritePaths=/var/lib/easy-rsa /run/shelly-pki|ReadWritePaths=$PKI_PARENT /run/shelly-pki|" \
  "$SCRIPT_DIR/shelly-pki-broker.service" >/etc/systemd/system/shelly-pki-broker.service
chown root:root /etc/systemd/system/shelly-pki-broker.service
chmod 0644 /etc/systemd/system/shelly-pki-broker.service
systemctl daemon-reload
systemctl enable --now shelly-pki-broker.service
sleep 1
systemctl --no-pager --full status shelly-pki-broker.service || true

cat <<EOF

Installed.
Shared group GID: $CLIENT_GID
Add this to the Compose .env file:
  SHELLY_PKI_CLIENT_GID=$CLIENT_GID

Verify without exposing secrets:
  sudo -u shelly-pki curl --unix-socket /run/shelly-pki/broker.sock http://localhost/v1/health
  journalctl -u shelly-pki-broker --since today

Prepared certificates can be exported deliberately on this host with:
  sudo /usr/local/sbin/shelly-pki-export-manual --pki-name NAME --output-dir /secure/export/NAME

Then merge examples/docker-compose.easyrsa.yml and inspect:
  docker compose -f docker-compose.yml -f examples/docker-compose.easyrsa.yml config
EOF
