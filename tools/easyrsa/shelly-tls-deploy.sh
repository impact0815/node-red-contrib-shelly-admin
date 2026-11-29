#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

usage() {
  cat <<'EOF'
Supervised one-device Shelly HTTPS certificate deployment.

Usage:
  shelly-tls-deploy.sh --host HOST --device-id ID --dns NAME \
    [--ip-san IP] [--password-file FILE] [--valid-days N] [--socket PATH] \
    [--apply --confirm ID]

Without --apply this is a dry-run and performs read-only preflight checks only.
The script does not enable Enhanced Security and does not install an mTLS client
CA bundle. Run first against an uncritical device with physical recovery access.
EOF
}

HOST=""; DEVICE_ID=""; DNS_NAME=""; IP_SAN=""; PASSWORD_FILE=""
VALID_DAYS=365; SOCKET=/run/shelly-pki/broker.sock; APPLY=0; CONFIRM=""
while (($#)); do
  case "$1" in
    --host) HOST=${2:?missing value}; shift 2 ;;
    --device-id) DEVICE_ID=${2:?missing value}; shift 2 ;;
    --dns) DNS_NAME=${2:?missing value}; shift 2 ;;
    --ip-san) IP_SAN=${2:?missing value}; shift 2 ;;
    --password-file) PASSWORD_FILE=${2:?missing value}; shift 2 ;;
    --valid-days) VALID_DAYS=${2:?missing value}; shift 2 ;;
    --socket) SOCKET=${2:?missing value}; shift 2 ;;
    --apply) APPLY=1; shift ;;
    --confirm) CONFIRM=${2:?missing value}; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
done

[[ -n "$HOST" && -n "$DEVICE_ID" && -n "$DNS_NAME" ]] || { usage >&2; exit 2; }
[[ "$DEVICE_ID" =~ ^[A-Za-z0-9_.:-]+$ ]] || { echo "Unsafe device ID" >&2; exit 2; }
[[ "$DNS_NAME" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Unsafe DNS name" >&2; exit 2; }
[[ "$VALID_DAYS" =~ ^[0-9]+$ ]] || { echo "valid-days must be numeric" >&2; exit 2; }
for command in curl jq openssl split mktemp; do
  command -v "$command" >/dev/null || { echo "Missing command: $command" >&2; exit 1; }
done
[[ -S "$SOCKET" ]] || { echo "Broker socket not found: $SOCKET" >&2; exit 1; }

TMP_BASE=${XDG_RUNTIME_DIR:-/dev/shm}
[[ -d "$TMP_BASE" && -w "$TMP_BASE" ]] || TMP_BASE=/tmp
TMP_DIR=$(mktemp -d "$TMP_BASE/shelly-tls.XXXXXX")
cleanup() {
  if command -v shred >/dev/null; then
    find "$TMP_DIR" -type f -exec shred -u {} + 2>/dev/null || true
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT HUP INT TERM

AUTH=()
if [[ -n "$PASSWORD_FILE" ]]; then
  [[ -f "$PASSWORD_FILE" ]] || { echo "Password file not found" >&2; exit 1; }
  IFS= read -r SHELLY_PASSWORD <"$PASSWORD_FILE"
  ESCAPED_PASSWORD=${SHELLY_PASSWORD//\\/\\\\}
  ESCAPED_PASSWORD=${ESCAPED_PASSWORD//\"/\\\"}
  printf 'digest\nuser = "admin:%s"\n' "$ESCAPED_PASSWORD" >"$TMP_DIR/curl-auth.conf"
  unset SHELLY_PASSWORD ESCAPED_PASSWORD
  AUTH=(--config "$TMP_DIR/curl-auth.conf")
fi

rpc() {
  local method=$1 body=${2:-{}}
  curl --fail --silent --show-error --connect-timeout 5 --max-time 20 \
    "${AUTH[@]}" -H 'Content-Type: application/json' \
    --data-binary "$body" "http://${HOST}/rpc/${method}"
}

HEALTH=$(curl --fail --silent --show-error --unix-socket "$SOCKET" \
  http://localhost/v1/health)
jq -e '.status == "ok"' <<<"$HEALTH" >/dev/null || {
  echo "PKI broker is not healthy: $(jq -c . <<<"$HEALTH")" >&2; exit 1;
}
INFO=$(rpc Shelly.GetDeviceInfo '{}')
ACTUAL_ID=$(jq -r '.id // .device_id // empty' <<<"$INFO")
[[ -n "$ACTUAL_ID" ]] || { echo "Could not read device identity" >&2; exit 1; }
if [[ "${ACTUAL_ID,,}" != "${DEVICE_ID,,}" ]]; then
  echo "Identity mismatch: expected $DEVICE_ID, reached $ACTUAL_ID" >&2
  exit 1
fi
METHODS=$(rpc Shelly.ListMethods '{}')
for required in Shelly.PutHTTPServerCert Shelly.PutHTTPServerKey; do
  jq -e --arg m "$required" '(.methods // .result.methods // []) | index($m) != null' \
    <<<"$METHODS" >/dev/null || { echo "Unsupported RPC method: $required" >&2; exit 1; }
done

cat <<EOF
Preflight OK
  device:      $ACTUAL_ID
  target:      $HOST
  DNS SAN:     $DNS_NAME
  IP SAN:      ${IP_SAN:-<none>}
  valid days:  $VALID_DAYS
  broker:      healthy
  deployment:  $([[ $APPLY -eq 1 ]] && echo APPLY || echo DRY-RUN)
EOF

if [[ $APPLY -eq 0 ]]; then
  echo "No certificate was issued and no device setting was changed."
  exit 0
fi
[[ "$CONFIRM" == "$DEVICE_ID" ]] || {
  echo "Refusing apply: --confirm must exactly equal --device-id" >&2; exit 2;
}

NOW=$(date -u +%Y%m%dT%H%M%SZ)
PKI_NAME=$(tr '[:upper:]:' '[:lower:]-' <<<"shelly-${DEVICE_ID}-${NOW}" | tr -cd 'a-z0-9_.-')
REQUEST_ID=$(tr '[:upper:]:' '[:lower:]-' <<<"deploy-${DEVICE_ID}-${NOW}" | tr -cd 'a-z0-9_.-')
DNS_JSON=$(jq -cn --arg v "$DNS_NAME" '[$v]')
if [[ -n "$IP_SAN" ]]; then IP_JSON=$(jq -cn --arg v "$IP_SAN" '[$v]'); else IP_JSON='[]'; fi
REQUEST=$(jq -cn \
  --arg request_id "$REQUEST_ID" --arg pki_name "$PKI_NAME" \
  --argjson dns_sans "$DNS_JSON" --argjson ip_sans "$IP_JSON" \
  --argjson valid_days "$VALID_DAYS" \
  '{request_id:$request_id,pki_name:$pki_name,dns_sans:$dns_sans,ip_sans:$ip_sans,valid_days:$valid_days}')

curl --fail --silent --show-error --unix-socket "$SOCKET" \
  -H 'Content-Type: application/json' --data-binary "$REQUEST" \
  http://localhost/v1/certificates >"$TMP_DIR/issued.json"
jq -e '.certificate_pem and .private_key_pem and .ca_certificate_pem' \
  "$TMP_DIR/issued.json" >/dev/null
jq -r '.certificate_pem' "$TMP_DIR/issued.json" >"$TMP_DIR/server.crt"
jq -r '.private_key_pem' "$TMP_DIR/issued.json" >"$TMP_DIR/server.key"
jq -r '.ca_certificate_pem' "$TMP_DIR/issued.json" >"$TMP_DIR/ca.crt"

CERT_PUB=$(openssl x509 -in "$TMP_DIR/server.crt" -pubkey -noout | openssl sha256)
KEY_PUB=$(openssl pkey -in "$TMP_DIR/server.key" -pubout | openssl sha256)
[[ "$CERT_PUB" == "$KEY_PUB" ]] || { echo "Issued key mismatch" >&2; exit 1; }

upload_pem() {
  local method=$1 file=$2 first=true part response
  split -b 3000 -d -a 3 "$file" "$TMP_DIR/chunk."
  for part in "$TMP_DIR"/chunk.*; do
    DATA=$(jq -Rs . <"$part")
    response=$(rpc "$method" "{\"data\":${DATA},\"append\":$([[ $first == true ]] && echo false || echo true)}")
    first=false
  done
  rm -f "$TMP_DIR"/chunk.*
  printf '%s' "$response"
}

upload_pem Shelly.PutHTTPServerCert "$TMP_DIR/server.crt" >"$TMP_DIR/cert-response.json"
upload_pem Shelly.PutHTTPServerKey "$TMP_DIR/server.key" >"$TMP_DIR/key-response.json"
jq -e '.restart_required == true' "$TMP_DIR/key-response.json" >/dev/null || {
  echo "Device did not accept a matching cert/key pair; do not reboot." >&2; exit 1;
}

FINGERPRINT=$(jq -r '.sha256_fingerprint' "$TMP_DIR/issued.json")
echo "Uploaded matching certificate and key; fingerprint: $FINGERPRINT"
echo "Rebooting $ACTUAL_ID ..."
rpc Shelly.Reboot '{}' >/dev/null || true

DEADLINE=$((SECONDS + 120)); VERIFIED=0
while ((SECONDS < DEADLINE)); do
  if curl --fail --silent --show-error --connect-timeout 3 --max-time 5 \
      --cacert "$TMP_DIR/ca.crt" "${AUTH[@]}" \
      "https://${HOST}/rpc/Shelly.GetDeviceInfo" >"$TMP_DIR/https-info.json" 2>/dev/null; then
    HTTPS_ID=$(jq -r '.id // .device_id // empty' "$TMP_DIR/https-info.json")
    if [[ "${HTTPS_ID,,}" == "${DEVICE_ID,,}" ]]; then VERIFIED=1; break; fi
  fi
  sleep 3
done

if [[ $VERIFIED -ne 1 ]]; then
  echo "HTTPS validation failed. Enhanced Security was not enabled." >&2
  echo "Check HTTP recovery, device logs, SAN selection and broker CA trust." >&2
  exit 1
fi

echo "SUCCESS: HTTPS chain and device identity verified for $DEVICE_ID."
echo "Do not enable Enhanced Security fleet-wide until this result is recorded and HTTP recovery is understood."
