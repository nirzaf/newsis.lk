"""Best-effort signals. Never read bodies, URLs, exception messages or database values."""
import ipaddress
import json
import os
import re
import secrets
import socket
import time
from contextvars import ContextVar

current = ContextVar("newsis_span", default=None)
try:
    address = str(ipaddress.IPv4Address(os.getenv("NEWSIS_RELAY_IP", "")))
    enabled = os.getenv("NEWSIS_TELEMETRY") == "1"
except ValueError:
    enabled = False


def begin(header=""):
    if not enabled:
        return
    try:
        match = re.fullmatch(r"00-([a-f0-9]{32})-([a-f0-9]{16})-0[01]", header or "")
        if match and all(int(x, 16) for x in match.groups()):
            trace, parent = match.groups()
        else:
            trace, parent = secrets.token_hex(16), ""
        return time.monotonic(), f"00-{trace}-{secrets.token_hex(8)}-01", parent
    except Exception:
        return None


def emit(service, op, status, span=None, value=0):
    if not enabled:
        return
    try:
        start, context, parent = span or begin()
        data = [service, op, status, (time.monotonic()-start)*1000, value, context, parent]
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.setblocking(False)
            sock.sendto(json.dumps(data).encode(), (address, 4319))
    except Exception:
        pass


def before_request(*args, **kwargs):
    if enabled:
        try:
            import frappe
            current.set(begin(frappe.request.headers.get("traceparent")))
        except Exception:
            current.set(None)


def after_request(request=None, response=None, **kwargs):
    if enabled:
        try:
            if request.path.startswith("/api/") or response.status_code >= 400:
                op = "auth" if response.status_code in (401, 403) else "api"
                emit("erpnext", op, response.status_code, current.get())
        except Exception:
            pass
        finally:
            current.set(None)
