import gzip
import http.client
import http.server
import json
import pathlib
import threading
import unittest
from unittest.mock import patch

import relay

ROOT = pathlib.Path(__file__).resolve().parent
ENV = dict(line.split("=",1) for line in (ROOT/"relay.env.example").read_text().splitlines())
ENV["OTEL_EXPORTER_OTLP_HEADERS"] = "x-loglane-token=lli_"+"x"*32+",x-loglane-dataset=newsis-staging"


def event(op="checkout", status=200, value=0, context="", parent=""):
    return relay.parse(json.dumps(["storefront", op, status, 4, value, context, parent]).encode())


class Tests(unittest.TestCase):
    def test_release_meta(self):
        base = {"deployment.environment.name": "production"}
        with patch.object(pathlib.Path, "read_text", return_value="a"*40+" production-12-1"):
            self.assertEqual(relay.release_meta(base)["git.commit.sha"], "a"*40)
            self.assertEqual(relay.release_meta({}), {})
        with patch.object(pathlib.Path, "read_text", return_value="a"*40+" PRIVATE-CANARY"):
            self.assertEqual(relay.release_meta(base), base)

    def test_window(self):
        window = relay.Window(0)
        batch = [("medusa","api",200,30)]*95 + [("medusa","api",500,2000)]*5
        window.update(batch,301)
        self.assertEqual([x[4] for x in batch[-2:]], [5,30])
        batch = []
        window.update(batch,602)
        self.assertEqual(batch,[])

    def test_privacy(self):
        for v in ("?token=SECRET", "GPS=1", "test@example.invalid", "cookie", [], -1, True, float("nan")):
            for kw in ({"op":v},{"value":v},{"context":v}):
                with self.assertRaises((ValueError, TypeError)):
                    event(**kw)
        for override in ({"NEWSIS_ENV":"training"}, {"OTEL_EXPORTER_OTLP_ENDPOINT":"https://example.com"},
                         {"OTEL_EXPORTER_OTLP_HEADERS":"Authorization=secret"}):
            with self.assertRaises(ValueError):
                relay.config({**ENV, **override})

    def test_correlation(self):
        trace = "00-"+"1"*32+"-"
        events = [event(context=trace+"2"*16+"-01"), event("api",500,0,trace+"3"*16+"-01","2"*16)]
        batch = relay.encode(events, {}, 1)
        spans = relay.SIGNALS["traces"].FromString(gzip.decompress(batch["traces"])).resource_spans[0].scope_spans[0].spans
        self.assertEqual(spans[1].parent_span_id, spans[0].span_id)
        self.assertEqual(spans[0].trace_id, spans[1].trace_id)
        batch = relay.encode(events, {}, 0)
        spans = relay.SIGNALS["traces"].FromString(gzip.decompress(batch["traces"])).resource_spans[0].scope_spans[0].spans
        self.assertEqual([s.name for s in spans], ["api"])

    def test_http(self):
        received = {}
        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                kind = self.path.split("/")[-1]
                raw = gzip.decompress(self.rfile.read(int(self.headers["Content-Length"])))
                received[kind] = relay.SIGNALS[kind].FromString(raw)
                self.send_response(200)
                self.end_headers()
        headers, meta, _ = relay.config(ENV)
        with http.server.HTTPServer(("127.0.0.1",0), Handler) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            def connect(host,timeout):
                self.assertEqual(host,"otel.newsis.lk")
                return http.client.HTTPConnection(*server.server_address,timeout=timeout)
            for k,v in relay.encode([event("exception",500),event("deployment")],meta,1).items():
                self.assertTrue(relay.export(k,v,headers,connect))
            server.shutdown()
        self.assertEqual(set(received),set(relay.SIGNALS))
        for packet in received.values():
            self.assertNotIn(b"lli_",packet.SerializeToString())

    def test_failure(self):
        with patch("relay.time.sleep") as delay:
            def offline(*args, **kwargs):
                raise OSError()
            self.assertFalse(relay.export("logs",b"",{},offline))
            self.assertEqual(delay.call_count,2)

if __name__ == "__main__":
    unittest.main()
