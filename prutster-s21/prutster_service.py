#!/usr/bin/env python3
"""Prutster S21 HTTP API server + adaptive outbound bridge to kalenel.nl Worker DO."""
from __future__ import annotations

import base64
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
import json
import os
from pathlib import Path
import re
import socket
import sqlite3
import ssl
import threading
import time
from urllib.parse import parse_qs, urlsplit

from prutster_audio import extract_clip
from prutster_catalog import _BASE_HOME, DEFAULT_PRUTSTER_DB, DEFAULT_TRACKS_DIR, catalog_summary
from prutster_engine import DEFAULT_SESSIONS_DB, GameError, PrutsterEngine

BIND = os.environ.get("PRUTSTER_BIND", "::")
PORT = int(os.environ.get("PRUTSTER_PORT", "8799"))
BRIDGE_BASE = os.environ.get("PRUTSTER_BRIDGE_BASE", "https://kalenel.nl").rstrip("/")
SECRET_PATH = Path(os.environ.get(
    "PRUTSTER_SECRET_PATH",
    str(_BASE_HOME / ".prutster" / "worker-secret"),
))
WORKER_THREADS = int(os.environ.get("PRUTSTER_BRIDGE_WORKERS", "4"))
LOCAL_UPSTREAM = f"http://127.0.0.1:{PORT}"
_SECRET_RE = re.compile(r"^[0-9a-f]{64}$")
_AUDIO_TICKET_RE = re.compile(r"^/api/audio/([A-Za-z0-9_-]{24,48})$")
_ALLOWED_ORIGINS = frozenset(("https://kalenel.nl", "https://www.kalenel.nl"))

ENGINE: PrutsterEngine | None = None


def load_worker_secret() -> str | None:
    if not SECRET_PATH.is_file():
        return None
    mode = SECRET_PATH.stat().st_mode & 0o077
    if mode and os.name != "nt":
        raise RuntimeError("Worker secret permissions must be 0600 or stricter.")
    val = SECRET_PATH.read_text(encoding="utf-8").strip()
    return val if _SECRET_RE.fullmatch(val) else None


class PrutsterHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "PrutsterS21/1.0"

    def log_message(self, *args):
        pass  # Never log session tokens, tickets, or mystery track info.

    def _permitted_peer(self) -> bool:
        try:
            peer = ipaddress.ip_address(self.client_address[0].split("%", 1)[0])
            if isinstance(peer, ipaddress.IPv6Address) and peer.ipv4_mapped:
                peer = peer.ipv4_mapped
            if peer.is_loopback or peer.is_private or peer.is_link_local:
                return True
            local = ipaddress.ip_address(self.connection.getsockname()[0])
            return peer.version == 6 and local.version == 6 and (int(peer) >> 64) == (int(local) >> 64)
        except (ValueError, TypeError, OSError):
            return False

    def _send_headers(self, content_type: str, length: int, extra: dict | None = None) -> None:
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        origin = self.headers.get("Origin", "")
        if origin in _ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        if extra:
            for k, v in extra.items():
                self.send_header(k, str(v))
        self.end_headers()

    def _send_json(self, code: int, obj: dict) -> None:
        raw = json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self._send_headers("application/json; charset=utf-8", len(raw))
        if self.command != "HEAD":
            self.wfile.write(raw)

    def _read_json_body(self) -> dict:
        n = int(self.headers.get("Content-Length", "0"))
        if not 0 < n <= 8192:
            raise GameError("Invalid request body size.")
        obj = json.loads(self.rfile.read(n))
        if not isinstance(obj, dict):
            raise GameError("Invalid JSON request.")
        return obj

    def _bearer_token(self) -> str:
        auth = self.headers.get("Authorization", "")
        return auth[7:].strip() if auth.startswith("Bearer ") else ""

    def do_HEAD(self) -> None:
        self.do_GET()

    def do_GET(self) -> None:
        if not self._permitted_peer():
            return self._send_json(403, {"error": "Local or authenticated bridge only."})
        parsed = urlsplit(self.path)
        path = parsed.path

        if path == "/api/health":
            summary = catalog_summary(ENGINE.catalog_db, tracks_dir=ENGINE.tracks_dir)
            return self._send_json(200, {
                "service": "prutster-s21",
                "bingoProtocol": 2,
                "online": True,
                "ready": summary["tracksWithYear"] >= 16,
                **summary,
            })

        if path == "/api/state":
            try:
                return self._send_json(200, ENGINE.get_state(self._bearer_token()))
            except GameError as err:
                return self._send_json(401, {"error": str(err)})

        m = _AUDIO_TICKET_RE.fullmatch(path)
        if m:
            ticket = m.group(1)
            qs = parse_qs(parsed.query)
            try:
                part = int((qs.get("part") or ["1"])[0])
            except ValueError:
                part = 1
            resolved = ENGINE.resolve_audio(ticket, part=part)
            if not resolved:
                return self._send_json(404, {"error": "Mystery audio ticket expired."})
            track, cue_ms, duration_s = resolved
            try:
                clip = extract_clip(track["sha256"], cue_ms, duration_s, ENGINE.tracks_dir)
            except (ValueError, OSError) as err:
                return self._send_json(503, {"error": str(err)[:140]})

            total = len(clip)
            rng = self.headers.get("Range", "")
            if rng:
                rm = re.fullmatch(r"bytes=(\d+)-(\d*)", rng.strip())
                if not rm:
                    return self._send_json(416, {"error": "Invalid byte range."})
                start = int(rm.group(1))
                end = int(rm.group(2)) if rm.group(2) else total - 1
                if start >= total or end < start:
                    return self._send_json(416, {"error": "Range out of bounds."})
                end = min(end, total - 1)
                slice_bytes = clip[start : end + 1]
                self.send_response(206)
                self._send_headers(
                    "audio/mpeg",
                    len(slice_bytes),
                    {
                        "Accept-Ranges": "bytes",
                        "Content-Range": f"bytes {start}-{end}/{total}",
                    },
                )
                if self.command != "HEAD":
                    self.wfile.write(slice_bytes)
                return

            self.send_response(200)
            self._send_headers("audio/mpeg", total, {"Accept-Ranges": "bytes"})
            if self.command != "HEAD":
                self.wfile.write(clip)
            return

        self._send_json(404, {"error": "Not found."})

    def do_POST(self) -> None:
        if not self._permitted_peer():
            return self._send_json(403, {"error": "Local or authenticated bridge only."})
        path = urlsplit(self.path).path
        try:
            data = self._read_json_body()
            if path == "/api/session":
                return self._send_json(200, ENGINE.create_session(data))
            if path == "/api/action":
                return self._send_json(200, ENGINE.apply_action(self._bearer_token(), data))
            return self._send_json(404, {"error": "Not found."})
        except GameError as err:
            code = 401 if "expired" in str(err).lower() or "token" in str(err).lower() else 400
            return self._send_json(code, {"error": str(err)[:180]})
        except (ValueError, TypeError, KeyError) as err:
            return self._send_json(400, {"error": str(err)[:180]})
        except (OSError, sqlite3.Error) as err:
            return self._send_json(503, {"error": f"S21 storage error: {type(err).__name__}"})


class DualStackServer(ThreadingHTTPServer):
    address_family = socket.AF_INET6
    daemon_threads = True

    def server_bind(self):
        self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        super().server_bind()


class _KeepAliveClient:
    """Thread-local persistent HTTP/1.1 or HTTPS connection with transparent reconnect."""

    def __init__(self, scheme: str, host: str, port: int, timeout: float = 25.0):
        self.scheme = scheme
        self.host = host
        self.port = port
        self.timeout = timeout
        self._conn: http.client.HTTPConnection | None = None
        self._ssl_ctx = ssl.create_default_context() if scheme == "https" else None

    def _connect(self) -> http.client.HTTPConnection:
        if self._conn is None:
            if self.scheme == "https":
                self._conn = http.client.HTTPSConnection(
                    self.host, self.port, timeout=self.timeout, context=self._ssl_ctx
                )
            else:
                self._conn = http.client.HTTPConnection(
                    self.host, self.port, timeout=self.timeout
                )
        return self._conn

    def close(self) -> None:
        if self._conn is not None:
            try:
                self._conn.close()
            except OSError:
                pass
            self._conn = None

    def request(
        self,
        method: str,
        path: str,
        body: bytes | None = None,
        headers: dict[str, str] | None = None,
        timeout: float | None = None,
    ) -> tuple[int, dict[str, str], bytes]:
        req_headers = {"Connection": "keep-alive", **(headers or {})}
        for attempt in range(2):
            conn = self._connect()
            try:
                conn.request(method, path, body=body, headers=req_headers)
                if conn.sock is not None and timeout is not None:
                    conn.sock.settimeout(timeout)
                resp = conn.getresponse()
                raw = resp.read()
                out_headers = {k.lower(): v for k, v in resp.getheaders()}
                if resp.will_close:
                    self.close()
                return resp.status, out_headers, raw
            except (http.client.HTTPException, OSError, TimeoutError):
                self.close()
                if attempt == 1:
                    raise
        raise RuntimeError("Unreachable keep-alive retry")


def _execute_local_job(job: dict, local_client: _KeepAliveClient) -> tuple[int, str, dict[str, str], bytes]:
    """Forward a bridged job cleanly to S21's local HTTP server over keep-alive."""
    method = str(job.get("method") or "GET").upper()
    path = str(job.get("path") or "/api/health")
    headers = dict(job.get("headers") or {})
    body_b64 = job.get("bodyBase64")
    body = base64.b64decode(body_b64) if body_b64 else None
    if body is not None and "Content-Type" not in headers:
        headers["Content-Type"] = "application/json"

    try:
        status, resp_headers, raw = local_client.request(method, path, body=body, headers=headers, timeout=14.0)
        out_headers = {}
        for key, canonical in (("content-range", "Content-Range"), ("accept-ranges", "Accept-Ranges")):
            if resp_headers.get(key):
                out_headers[canonical] = resp_headers[key]
        ctype = resp_headers.get("content-type", "application/json; charset=utf-8")
        return status, ctype, out_headers, raw
    except Exception as err:
        raw = json.dumps({"error": f"S21 upstream error: {type(err).__name__}"}).encode("utf-8")
        return 502, "application/json; charset=utf-8", {}, raw


def _bridge_worker_loop(worker_idx: int, secret: str) -> None:
    """Adaptive long-poll keep-alive bridge client running inside S21 Termux."""
    parsed = urlsplit(BRIDGE_BASE)
    scheme = (parsed.scheme or "https").lower()
    host = parsed.hostname or "kalenel.nl"
    port = parsed.port or (443 if scheme == "https" else 80)
    prefix = parsed.path.rstrip("/")
    poll_path = f"{prefix}/_prutster/worker/poll"
    reply_path = f"{prefix}/_prutster/worker/reply"

    bridge_client = _KeepAliveClient(scheme, host, port, timeout=25.0)
    local_client = _KeepAliveClient("http", "127.0.0.1", PORT, timeout=14.0)
    errors = 0
    print(f"Prutster bridge worker #{worker_idx} connected to {BRIDGE_BASE}", flush=True)

    while True:
        try:
            status, headers, raw = bridge_client.request(
                "GET",
                poll_path,
                headers={
                    "X-Prutster-Worker-Secret": secret,
                    "X-Prutster-Worker-Id": f"s21-w{worker_idx}",
                    "Accept": "application/json",
                    "User-Agent": "PrutsterS21Bridge/1.0",
                },
                timeout=25.0,
            )
            if status >= 400:
                raise http.client.HTTPException(f"HTTP {status}")
            mode = (headers.get("x-prutster-mode") or "idle").lower()
            if status == 204:
                errors = 0
                time.sleep(4.0 if mode == "idle" else 0.05)
                continue
            job = json.loads(raw)

            job_id = str(job.get("id") or "")
            if not job_id:
                time.sleep(0.2)
                continue

            started = time.monotonic()
            j_status, content_type, extra_headers, raw_body = _execute_local_job(job, local_client)
            reply_headers = {
                "X-Prutster-Worker-Secret": secret,
                "X-Prutster-Job-Id": job_id,
                "X-Prutster-Status": str(j_status),
                "X-Prutster-Content-Type": content_type,
                "Content-Type": content_type,
                "User-Agent": "PrutsterS21Bridge/1.0",
            }
            if "Accept-Ranges" in extra_headers:
                reply_headers["X-Prutster-Accept-Ranges"] = extra_headers["Accept-Ranges"]
            if "Content-Range" in extra_headers:
                reply_headers["X-Prutster-Content-Range"] = extra_headers["Content-Range"]

            r_status, _, _ = bridge_client.request(
                "POST", reply_path, body=raw_body, headers=reply_headers, timeout=15.0
            )
            if r_status >= 400:
                raise http.client.HTTPException(f"Reply HTTP {r_status}")

            elapsed_ms = round((time.monotonic() - started) * 1000)
            print(f"Prutster w{worker_idx} handled status={j_status} bytes={len(raw_body)} ms={elapsed_ms}", flush=True)
            errors = 0
        except Exception as err:
            bridge_client.close()
            errors += 1
            if errors <= 3 or errors % 15 == 0:
                print(f"Prutster bridge retry ({type(err).__name__}: {err})", flush=True)
            time.sleep(min(20.0, 2.0 + errors * 2.0))


def serve() -> None:
    global ENGINE
    ENGINE = PrutsterEngine(
        sessions_db=DEFAULT_SESSIONS_DB,
        catalog_db=DEFAULT_PRUTSTER_DB,
        tracks_dir=DEFAULT_TRACKS_DIR,
    )
    server = DualStackServer((BIND, PORT), PrutsterHandler)
    secret = load_worker_secret()
    if secret:
        for i in range(max(1, WORKER_THREADS)):
            t = threading.Thread(
                target=_bridge_worker_loop, args=(i + 1, secret),
                name=f"PrutsterBridge{i+1}", daemon=True,
            )
            t.start()
    else:
        print("Prutster bridge secret not found; running local HTTP server only.", flush=True)

    print(f"Prutster S21 listening on port {server.server_port}", flush=True)
    try:
        server.serve_forever()
    finally:
        server.server_close()
        ENGINE.close()


if __name__ == "__main__":
    serve()
