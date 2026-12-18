"""Pingrove heartbeat sender for Python 3.10+. Uses only the standard library."""

import http.client
import json
import os
from collections.abc import Iterable
from urllib.parse import urlsplit


def heartbeat(service_id: str, calls: Iterable[str] = ()) -> None:
    """Send the complete set of direct dependencies once, with a 3 second socket timeout."""
    token = os.getenv("PINGROVE_TOKEN")
    if not token:
        raise ValueError("PINGROVE_TOKEN is required")
    if isinstance(calls, str):
        raise TypeError("pass a sequence of service IDs")
    target = urlsplit(os.getenv("PINGROVE_URL") or "http://127.0.0.1:7464")
    if target.scheme not in ("http", "https") or not target.hostname:
        raise ValueError("expected an HTTP(S) PINGROVE_URL")
    transport = http.client.HTTPSConnection if target.scheme == "https" else http.client.HTTPConnection
    conn = transport(target.hostname, target.port, timeout=3)
    data = {
        key: os.getenv("PINGROVE_" + key.upper(), "")
        for key in ("name", "desc", "provider", "path", "listen")
    }
    try:
        conn.request(
            "POST",
            target.path.rstrip("/") + "/api/v1/heartbeat",
            json.dumps(dict(data, id=service_id, calls=list(calls))),
            {"Authorization": "Bearer " + token, "Content-Type": "application/json"},
        )
        response = conn.getresponse()
        if response.status != 204:
            raise RuntimeError(f"pingrove: HTTP {response.status}")
    finally:
        conn.close()
