#!/usr/bin/env python3
"""Minimal Easy-RSA broker for Shelly HTTPS server certificates.

Security boundary:
- listens on a Unix-domain socket only;
- validates all user-controlled values;
- serializes Easy-RSA operations because its index is not concurrency-safe;
- never logs or persists the returned device private key outside the Easy-RSA PKI;
- exposes no generic command execution primitive.

The caller must still protect the returned private key in memory and must never log it.
"""

from __future__ import annotations

import fcntl
import hashlib
import http.server
import ipaddress
import json
import logging
import os
import re
import shutil
import socket
import socketserver
import stat
import struct
import subprocess
import sys
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

LOG = logging.getLogger("shelly-pki-broker")
NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$")
DNS_LABEL_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$")
MAX_SANS = 16


def getenv_int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)), 10)
    except ValueError as exc:
        raise RuntimeError(f"{name} must be an integer") from exc


def getenv_csv(name: str) -> list[str]:
    return [item.strip() for item in os.getenv(name, "").split(",") if item.strip()]


class Config:
    def __init__(self) -> None:
        self.easyrsa_bin = Path(os.getenv("EASYRSA_BIN", "/usr/share/easy-rsa/easyrsa"))
        self.pki = Path(os.getenv("EASYRSA_PKI", "/var/lib/easy-rsa/pki"))
        self.socket = Path(os.getenv("SHELLY_PKI_SOCKET", "/run/shelly-pki/broker.sock"))
        self.socket_mode = int(os.getenv("SHELLY_PKI_SOCKET_MODE", "0660"), 8)
        self.socket_gid = getenv_int("SHELLY_PKI_SOCKET_GID", os.getgid())
        self.default_days = getenv_int("SHELLY_PKI_DEFAULT_DAYS", 365)
        self.max_days = getenv_int("SHELLY_PKI_MAX_DAYS", 825)
        self.max_request_bytes = getenv_int("SHELLY_PKI_MAX_REQUEST_BYTES", 65536)
        self.allowed_uids = {int(value, 10) for value in getenv_csv("SHELLY_PKI_ALLOWED_UIDS")}
        self.allowed_dns_suffixes = tuple(
            valid_dns_name(value).lstrip(".") for value in getenv_csv("SHELLY_PKI_ALLOWED_DNS_SUFFIXES")
        )
        self.allowed_ip_networks = tuple(
            ipaddress.ip_network(value, strict=False) for value in getenv_csv("SHELLY_PKI_ALLOWED_IP_NETWORKS")
        )
        self.passin = os.getenv("EASYRSA_PASSIN", "").strip()
        self.lock_file = self.pki / ".shelly-pki-broker.lock"

    @property
    def ca_cert(self) -> Path:
        return self.pki / "ca.crt"


def valid_dns_name(value: str) -> str:
    value = value.strip().rstrip(".").lower()
    if not value or len(value) > 253 or ".." in value:
        raise ValueError(f"invalid DNS SAN: {value!r}")
    if not all(DNS_LABEL_RE.fullmatch(label) for label in value.split(".")):
        raise ValueError(f"invalid DNS SAN: {value!r}")
    return value


CFG = Config()


def validated_request(payload: Any) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise ValueError("JSON body must be an object")

    allowed = {"request_id", "pki_name", "dns_sans", "ip_sans", "valid_days"}
    unknown = set(payload) - allowed
    if unknown:
        raise ValueError(f"unknown fields: {', '.join(sorted(unknown))}")

    request_id = str(payload.get("request_id", "")).strip()
    pki_name = str(payload.get("pki_name", "")).strip()
    if not NAME_RE.fullmatch(request_id):
        raise ValueError("request_id must match [A-Za-z0-9][A-Za-z0-9_.-]{0,79}")
    if not NAME_RE.fullmatch(pki_name):
        raise ValueError("pki_name must match [A-Za-z0-9][A-Za-z0-9_.-]{0,79}")

    dns_raw = payload.get("dns_sans", [])
    ip_raw = payload.get("ip_sans", [])
    if not isinstance(dns_raw, list) or not isinstance(ip_raw, list):
        raise ValueError("dns_sans and ip_sans must be arrays")
    dns_sans = list(dict.fromkeys(valid_dns_name(str(item)) for item in dns_raw))
    ip_sans = list(dict.fromkeys(str(ipaddress.ip_address(str(item).strip())) for item in ip_raw))
    if not dns_sans and not ip_sans:
        raise ValueError("at least one DNS or IP SAN is required")
    if len(dns_sans) + len(ip_sans) > MAX_SANS:
        raise ValueError(f"at most {MAX_SANS} SAN entries are allowed")
    if CFG.allowed_dns_suffixes and any(
        not any(name == suffix or name.endswith("." + suffix) for suffix in CFG.allowed_dns_suffixes)
        for name in dns_sans
    ):
        raise ValueError("one or more DNS SANs are outside SHELLY_PKI_ALLOWED_DNS_SUFFIXES")
    if CFG.allowed_ip_networks and any(
        not any(ipaddress.ip_address(value) in network for network in CFG.allowed_ip_networks)
        for value in ip_sans
    ):
        raise ValueError("one or more IP SANs are outside SHELLY_PKI_ALLOWED_IP_NETWORKS")

    try:
        valid_days = int(payload.get("valid_days", CFG.default_days))
    except (TypeError, ValueError) as exc:
        raise ValueError("valid_days must be an integer") from exc
    if valid_days < 7 or valid_days > CFG.max_days:
        raise ValueError(f"valid_days must be between 7 and {CFG.max_days}")

    return {
        "request_id": request_id,
        "pki_name": pki_name,
        "dns_sans": dns_sans,
        "ip_sans": ip_sans,
        "valid_days": valid_days,
    }


def easyrsa_env(req: dict[str, Any]) -> dict[str, str]:
    env = os.environ.copy()
    san_parts = [f"DNS:{value}" for value in req["dns_sans"]]
    san_parts.extend(f"IP:{value}" for value in req["ip_sans"])
    env.update(
        {
            "EASYRSA_BATCH": "1",
            "EASYRSA_PKI": str(CFG.pki),
            "EASYRSA_ALGO": "ec",
            "EASYRSA_CURVE": "prime256v1",
            "EASYRSA_CERT_EXPIRE": str(req["valid_days"]),
            "EASYRSA_EXTRA_EXTS": "subjectAltName = " + ",".join(san_parts),
        }
    )
    if CFG.passin:
        env["EASYRSA_PASSIN"] = CFG.passin
    return env


def run_command(args: list[str], *, env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    LOG.debug("running approved command: %s", " ".join(args[:3]))
    result = subprocess.run(
        args,
        cwd=str(CFG.easyrsa_bin.parent),
        env=env,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=120,
        check=False,
    )
    if result.returncode != 0:
        # Do not return raw command output: OpenSSL/Easy-RSA can include sensitive paths.
        LOG.error("approved command failed: rc=%s", result.returncode)
        raise RuntimeError(f"Easy-RSA/OpenSSL operation failed with exit code {result.returncode}")
    return result


def openssl_x509(cert: Path, *args: str) -> str:
    return run_command(["openssl", "x509", "-in", str(cert), "-noout", *args]).stdout.strip()


def assert_key_matches(cert: Path, key: Path) -> None:
    cert_pub = run_command(["openssl", "x509", "-in", str(cert), "-pubkey", "-noout"]).stdout
    key_pub = run_command(["openssl", "pkey", "-in", str(key), "-pubout"]).stdout
    if hashlib.sha256(cert_pub.encode()).digest() != hashlib.sha256(key_pub.encode()).digest():
        raise RuntimeError("generated certificate and private key do not match")


def issue_certificate(req: dict[str, Any]) -> dict[str, Any]:
    cert = CFG.pki / "issued" / f"{req['pki_name']}.crt"
    key = CFG.pki / "private" / f"{req['pki_name']}.key"
    if cert.exists() or key.exists():
        raise FileExistsError("pki_name already exists; use a new rotation-specific pki_name")

    CFG.pki.mkdir(parents=True, exist_ok=True)
    with CFG.lock_file.open("a+", encoding="utf-8") as lock:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        run_command(
            [str(CFG.easyrsa_bin), "--batch", "build-server-full", req["pki_name"], "nopass"],
            env=easyrsa_env(req),
        )

    if not cert.is_file() or not key.is_file():
        raise RuntimeError("Easy-RSA completed but expected certificate/key files are missing")
    assert_key_matches(cert, key)
    run_command(["openssl", "verify", "-CAfile", str(CFG.ca_cert), str(cert)])

    serial = openssl_x509(cert, "-serial").removeprefix("serial=")
    not_after = openssl_x509(cert, "-enddate").removeprefix("notAfter=")
    fingerprint = openssl_x509(cert, "-fingerprint", "-sha256").split("=", 1)[-1]

    LOG.info(
        "issued request_id=%s pki_name=%s dns_sans=%s ip_sans=%s days=%s serial=%s",
        req["request_id"], req["pki_name"], len(req["dns_sans"]),
        len(req["ip_sans"]), req["valid_days"], serial,
    )
    return {
        "request_id": req["request_id"],
        "pki_name": req["pki_name"],
        "algorithm": "EC",
        "curve": "prime256v1",
        "dns_sans": req["dns_sans"],
        "ip_sans": req["ip_sans"],
        "serial": serial,
        "sha256_fingerprint": fingerprint,
        "not_after": not_after,
        "certificate_pem": cert.read_text(encoding="ascii"),
        "private_key_pem": key.read_text(encoding="ascii"),
        "ca_certificate_pem": CFG.ca_cert.read_text(encoding="ascii"),
    }


def health() -> tuple[bool, dict[str, Any]]:
    checks = {
        "easyrsa_executable": CFG.easyrsa_bin.is_file() and os.access(CFG.easyrsa_bin, os.X_OK),
        "openssl_available": shutil.which("openssl") is not None,
        "pki_directory": CFG.pki.is_dir(),
        "ca_certificate": CFG.ca_cert.is_file(),
        "ca_private_key": (CFG.pki / "private" / "ca.key").is_file(),
    }
    return all(checks.values()), {"status": "ok" if all(checks.values()) else "degraded", "checks": checks}


class Handler(http.server.BaseHTTPRequestHandler):
    server_version = "ShellyPKIBroker/1.0"

    def log_message(self, fmt: str, *args: Any) -> None:
        LOG.info("client=%s " + fmt, "unix-socket", *args)

    def send_json(self, status_code: int, value: dict[str, Any]) -> None:
        encoded = json.dumps(value, separators=(",", ":")).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(encoded)

    def require_authorized_peer(self) -> bool:
        """Optionally bind broker access to explicit host UIDs, not only a group-writable socket."""
        if not CFG.allowed_uids:
            return True
        if not hasattr(socket, "SO_PEERCRED"):
            LOG.error("SHELLY_PKI_ALLOWED_UIDS is configured but SO_PEERCRED is unavailable")
            self.send_json(403, {"error": "peer credential verification is unavailable"})
            return False
        try:
            raw = self.connection.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, struct.calcsize("3i"))
            pid, uid, gid = struct.unpack("3i", raw)
        except OSError:
            LOG.exception("failed to read Unix peer credentials")
            self.send_json(403, {"error": "peer credential verification failed"})
            return False
        if uid not in CFG.allowed_uids:
            LOG.warning("rejected peer pid=%s uid=%s gid=%s", pid, uid, gid)
            self.send_json(403, {"error": "peer UID is not authorized"})
            return False
        return True

    def read_json(self) -> Any:
        try:
            length = int(self.headers.get("Content-Length", "0"), 10)
        except ValueError as exc:
            raise ValueError("invalid Content-Length") from exc
        if length < 1 or length > CFG.max_request_bytes:
            raise ValueError(f"request body must be 1..{CFG.max_request_bytes} bytes")
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_GET(self) -> None:  # noqa: N802
        if not self.require_authorized_peer():
            return
        path = urlparse(self.path).path
        if path == "/v1/health":
            ok, result = health()
            self.send_json(200 if ok else 503, result)
            return
        if path == "/v1/ca":
            if not CFG.ca_cert.is_file():
                self.send_json(503, {"error": "CA certificate is unavailable"})
                return
            self.send_json(200, {"ca_certificate_pem": CFG.ca_cert.read_text(encoding="ascii")})
            return
        self.send_json(404, {"error": "not found"})

    def do_POST(self) -> None:  # noqa: N802
        if not self.require_authorized_peer():
            return
        path = urlparse(self.path).path
        if path != "/v1/certificates":
            self.send_json(404, {"error": "not found"})
            return
        try:
            req = validated_request(self.read_json())
            result = issue_certificate(req)
            self.send_json(201, result)
        except json.JSONDecodeError:
            self.send_json(400, {"error": "invalid JSON"})
        except ValueError as exc:
            self.send_json(400, {"error": str(exc)})
        except FileExistsError as exc:
            self.send_json(409, {"error": str(exc)})
        except Exception:
            LOG.exception("certificate issuance failed")
            self.send_json(500, {"error": "certificate issuance failed; inspect broker journal"})


class ThreadedUnixServer(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True


def prepare_socket() -> None:
    CFG.socket.parent.mkdir(parents=True, exist_ok=True)
    if CFG.socket.exists() or CFG.socket.is_socket():
        mode = CFG.socket.lstat().st_mode
        if not stat.S_ISSOCK(mode):
            raise RuntimeError(f"refusing to replace non-socket path {CFG.socket}")
        CFG.socket.unlink()


def main() -> int:
    logging.basicConfig(
        level=getattr(logging, os.getenv("SHELLY_PKI_LOG_LEVEL", "INFO").upper(), logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    prepare_socket()
    server = ThreadedUnixServer(str(CFG.socket), Handler)
    os.chmod(CFG.socket, CFG.socket_mode)
    os.chown(CFG.socket, -1, CFG.socket_gid)
    LOG.info("listening on Unix socket %s", CFG.socket)
    try:
        server.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        try:
            CFG.socket.unlink()
        except FileNotFoundError:
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
