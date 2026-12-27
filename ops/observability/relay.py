"""Private UDP intake. Rebuild each signal from closed vocabularies before export."""
import gzip
import http.client
import http.server
from collections import deque
import json
import math
import os
import queue
import random
import re
import secrets
import socket
import threading
import time
from pathlib import Path

from opentelemetry.proto.collector.logs.v1.logs_service_pb2 import ExportLogsServiceRequest
from opentelemetry.proto.collector.metrics.v1.metrics_service_pb2 import ExportMetricsServiceRequest
from opentelemetry.proto.collector.trace.v1.trace_service_pb2 import ExportTraceServiceRequest

SERVICES = set("storefront medusa admin sync-orders sync-bridge checkout-stock erpnext field-sales infrastructure".split())
OPS = set("""ssr proxy product category cart checkout search order auth payment refund cancel return
inventory subscriber catalog customer price reconciliation queue_depth queue_age retry duplicate
stock_conflict sync erp_api commerce_api api invoice print pending exception rejection hydration
lcp inp cls image network cache_hit cache_miss cpu memory disk availability certificate postgres
redis worker container restart deployment dashboard ingestion payment_gateway last_sync slow_query
server_rate api_p95""".split())
CONTEXT = re.compile(r"00-([0-9a-f]{32})-([0-9a-f]{16})-0[01]")
SIGNALS = {"logs": ExportLogsServiceRequest, "metrics": ExportMetricsServiceRequest,
           "traces": ExportTraceServiceRequest}
inbox = queue.Queue(2048)


def parse(raw):
    service, op, status, duration, value, ctx, parent = json.loads(raw.decode("ascii"))
    if service not in SERVICES or op not in OPS or type(status) is not int or not 100 <= status <= 599:
        raise ValueError()
    for n in (duration, value):
        if type(n) not in (float, int) or not math.isfinite(n) or not 0 <= n <= 1e10:
            raise ValueError()
    match = CONTEXT.fullmatch(ctx)
    if ctx and (not match or not all(int(x, 16) for x in match.groups())):
        raise ValueError()
    if parent and (not match or not re.fullmatch("[0-9a-f]{16}", parent) or not int(parent, 16)):
        raise ValueError()
    trace, span = match.groups() if match else (secrets.token_hex(16), secrets.token_hex(8))
    return service, op, status, duration, value, trace, span, parent, time.time_ns()


def attrs(target, values):
    for key, v in values.items():
        a = target.attributes.add(key=key).value
        if isinstance(v, str):
            a.string_value = v
        elif isinstance(v, int):
            a.int_value = v
        else:
            a.double_value = v


def encode(batch, resources, sample):
    bodies = {k: cls() for k, cls in SIGNALS.items()}
    scopes = {}

    def scope(kind, service):
        key = (kind, service)
        if key not in scopes:
            suffix = "spans" if kind == "traces" else kind
            resource = getattr(bodies[kind], "resource_" + suffix).add()
            attrs(resource.resource, {**resources, "service.name": "newsis-" + service})
            obj = getattr(resource, "scope_" + suffix).add()
            obj.scope.name = "newsis"
            scopes[key] = obj
        return scopes[key]

    gauges = {}
    for service, op, code, duration, value, trace, span, parent, now in batch:
        failed = code >= 400
        data = {"http.route": op, "http.response.status_code": code, "duration_ms": duration,
                "operation": op, "reading": value, "correlation_id": trace,
                "outcome": "error" if failed else "ok"}
        if failed:
            data["error.type"] = op if code >= 500 else "client"
        ids = dict(trace_id=bytes.fromhex(trace), span_id=bytes.fromhex(span))
        rec = scope("logs", service).log_records.add(time_unix_nano=now, **ids,
            severity_number=17 if failed else 9, severity_text="ERROR" if failed else "INFO")
        rec.body.string_value = op
        attrs(rec, {**data, "signal": "event"})
        for name, number in (("newsis.duration_ms", duration), ("newsis.reading", value)):
            if (service, name) not in gauges:
                gauges[service, name] = scope("metrics", service).metrics.add(name=name).gauge
            point = gauges[service, name].data_points.add(time_unix_nano=now, as_double=number)
            attrs(point, {"operation": op, "outcome": data["outcome"]})
        if failed or int(trace[:8], 16) < sample * 2**32 or op == "deployment":
            s = scope("traces", service).spans.add(**ids, name=op, kind=1,
                parent_span_id=bytes.fromhex(parent), start_time_unix_nano=now-int(duration*1e6),
                end_time_unix_nano=now)
            s.status.code = 2 if failed else 1
            attrs(s, data)
    return {k: gzip.compress(v.SerializeToString(), compresslevel=3) for k, v in bodies.items() if v.ByteSize()}


def config(env):
    stage = env["NEWSIS_ENV"]
    if stage not in {"development", "staging", "training", "production"}:
        raise ValueError("Invalid environment")
    if (env["OTEL_EXPORTER_OTLP_ENDPOINT"] != "https://otel.newsis.lk"
            or env["OTEL_EXPORTER_OTLP_PROTOCOL"] != "http/protobuf"):
        raise ValueError("Invalid OTLP destination")
    headers = dict(part.split("=", 1) for part in env["OTEL_EXPORTER_OTLP_HEADERS"].split(","))
    if (set(headers) != {"x-loglane-token", "x-loglane-dataset"}
            or headers["x-loglane-dataset"] != "newsis-" + stage
            or not re.fullmatch(r"lli_[a-zA-Z0-9_-]{16,256}", headers["x-loglane-token"])):
        raise ValueError("Invalid ingestion credentials or dataset")
    meta = dict(pair.split("=", 1) for pair in env["OTEL_RESOURCE_ATTRIBUTES"].split(","))
    if (set(meta) != {"service.version", "git.commit.sha"}
            or not re.fullmatch("[0-9a-f]{40}", meta["git.commit.sha"])
            or not re.fullmatch(r"[a-zA-Z0-9_.-]{1,64}", meta["service.version"])):
        raise ValueError("Invalid release")
    meta["deployment.environment.name"] = stage
    sample = float(env.get("NEWSIS_SAMPLE", ".1"))
    if not 0 <= sample <= 1:
        raise ValueError("Invalid sample rate")
    return headers, meta, sample


def export(kind, payload, headers, connect=http.client.HTTPSConnection):
    for attempt in range(3):
        try:
            conn = connect("otel.newsis.lk", timeout=3)
            try:
                conn.request("POST", "/v1/"+kind, payload, {**headers,
                    "Content-Type": "application/x-protobuf", "Content-Encoding": "gzip"})
                status = conn.getresponse().status
                if 200 <= status < 300:
                    return True
                if status < 500 and status not in (408, 429):
                    break
            finally:
                conn.close()
        except (OSError, http.client.HTTPException):
            pass
        if attempt < 2:
            time.sleep(.25 * 2**attempt + random.random()*.1)
    print("OTLP batch dropped", kind, flush=True)
    return False


class FieldInput(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length","0"))
            if (self.path != "/_field-signal" or not 0 < size <= 96
                    or self.headers.get("Origin") != "https://sales.newsis.lk"):
                raise ValueError()
            op, failed, value = json.loads(self.rfile.read(size))
            if (op not in ("sync","pending","print","exception","invoice","payment","return")
                    or type(failed) is not bool or type(value) is not int or not 0 <= value <= 100000):
                raise ValueError()
            packet = ["field-sales",op,500 if failed else 200,0,value,"",""]
            inbox.put_nowait(parse(json.dumps(packet).encode()))
            self.send_response(204)
        except (ValueError, TypeError, queue.Full, RecursionError):
            self.send_response(400)
        self.end_headers()


class Window:
    def __init__(self, now):
        self.start = now
        self.last = None
        self.requests = deque(maxlen=50000)

    def update(self, batch, now, report=True):
        for service, op, code, duration, *_ in batch:
            if service == "medusa" and op not in ("subscriber","payment_gateway"):
                self.requests.append((now, duration, code))
            if service == "sync-orders" and op == "sync" and code == 200:
                self.last = now
        while self.requests and now-self.requests[0][0] > 300:
            self.requests.popleft()
        if not report:
            return
        def reading(service, op, value):
            batch.append(parse(json.dumps([service,op,200,0,value,"",""]).encode()))
        if self.last is not None:
            reading("sync-orders","last_sync",now-self.last)
        if now-self.start >= 300 and len(self.requests) >= 100:
            n = len(self.requests)
            reading("medusa","server_rate",100*sum(x[2] >= 500 for x in self.requests)/n)
            reading("medusa","api_p95",sorted(x[1] for x in self.requests)[math.ceil(n*.95)-1])


def release_meta(resources, path=Path("/control/release")):
    if resources.get("deployment.environment.name") == "production":
        try:
            sha, version = path.read_text("ascii").split()
            if re.fullmatch("[a-f0-9]{40}", sha) and re.fullmatch(r"production-[0-9]{1,20}-[0-9]{1,10}", version):
                return {**resources, "git.commit.sha": sha, "service.version": version}
        except (OSError, ValueError):
            pass
    return resources


def drain(headers, resources, sample):
    window = Window(time.monotonic())
    next_tick = time.monotonic()+60
    while True:
        batch = []
        deadline = time.monotonic() + 1
        while len(batch) < 128:
            try:
                batch.append(inbox.get(timeout=max(0, deadline-time.monotonic())))
            except queue.Empty:
                break
        now = time.monotonic()
        window.update(batch, now, now >= next_tick)
        if now >= next_tick:
            next_tick = now+60
        for k, data in encode(batch, release_meta(resources), sample).items():
            if not Path("/control/disabled").exists():
                export(k, data, headers)


def run():
    if os.getenv("NEWSIS_TELEMETRY") != "1":
        raise SystemExit("Telemetry disabled")
    try:
        settings = config(os.environ)
    except (KeyError, ValueError):
        raise SystemExit("Check relay configuration") from None
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.bind(("0.0.0.0", 4319))
    if os.getenv("NEWSIS_FIELD_INPUT") == "1" and os.environ["NEWSIS_ENV"] == "production":
        class Server(http.server.HTTPServer):
            def get_request(self):
                conn, addr = super().get_request()
                conn.settimeout(2)
                return conn, addr
        server = Server(("172.30.109.2",4320),FieldInput)
        threading.Thread(target=server.serve_forever,daemon=True).start()
    thread = threading.Thread(target=drain, args=settings, daemon=True)
    thread.start()
    while thread.is_alive():
        raw = sock.recv(513)
        if len(raw) <= 512:
            try:
                inbox.put_nowait(parse(raw))
            except (TypeError, ValueError, OverflowError, RecursionError, queue.Full):
                pass


if __name__ == "__main__":
    run()
