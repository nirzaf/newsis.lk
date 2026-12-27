"""Run in a separate CI job after a verified release. No business requests."""
import os
import time
import http.client
from relay import config, parse, encode, export
import json

sha = os.environ["GITHUB_SHA"]
version = "production-"+os.environ["GITHUB_RUN_ID"]+"-"+os.environ["GITHUB_RUN_ATTEMPT"]
meta = f"service.version={version},git.commit.sha={sha}"
env = dict(NEWSIS_ENV="production",OTEL_EXPORTER_OTLP_ENDPOINT="https://otel.newsis.lk",
           OTEL_EXPORTER_OTLP_PROTOCOL="http/protobuf",OTEL_RESOURCE_ATTRIBUTES=meta,
           OTEL_EXPORTER_OTLP_HEADERS=os.environ["NEWSIS_HEADERS"])
headers, resources, _ = config(env)
batch = []
for op, host, path in [("availability","newsis.lk","/lk"),("commerce_api","api.newsis.lk","/health")]:
    conn = http.client.HTTPSConnection(host,timeout=5)
    start = time.monotonic()
    try:
        conn.request("GET",path)
        code = conn.getresponse().status
    except (OSError,http.client.HTTPException):
        code = 503
    finally:
        conn.close()
    print(op,code)
    batch.append(parse(json.dumps(["infrastructure",op,code,(time.monotonic()-start)*1000,0,"",""]).encode()))
bad = any(x[2] != 200 for x in batch)
batch.append(parse(json.dumps(["infrastructure","deployment",500 if bad else 200,0,0,"",""]).encode()))
results = [export(kind,payload,headers) for kind,payload in encode(batch,resources,1).items()]
if bad or not all(results):
    raise SystemExit("Check availability or ingestion")
