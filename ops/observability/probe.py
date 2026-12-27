"""Independent host check. No Docker socket, credentials, response bodies or redirects."""
import concurrent.futures
import http.client
import json
import os
import shutil
import socket
import ssl
import time
from pathlib import Path

HOSTS = {"availability": ("newsis.lk", "/lk"), "commerce_api": ("api.newsis.lk", "/health"),
         "erp_api": ("erp.newsis.lk", "/api/method/ping"), "api": ("sales.newsis.lk", "/")}
if os.getenv("NEWSIS_CHECK_LOGLANE") == "1":
    HOSTS["dashboard"] = ("logs.newsis.lk", "/")


def check(item):
    op, (host, path) = item
    start = time.monotonic()
    conn = http.client.HTTPSConnection(host, timeout=5)
    days = None
    try:
        conn.connect()
        days = max(0, int((ssl.cert_time_to_seconds(conn.sock.getpeercert()["notAfter"])-time.time())/86400))
        conn.request("GET", path, headers={"User-Agent": "NewsisHealth/1"})
        code = conn.getresponse().status
    except (OSError, http.client.HTTPException, KeyError):
        code = 503
    finally:
        conn.close()
    return op, code, round((time.monotonic()-start)*1000, 2), days


def cpu():
    fields = list(map(int, Path("/proc/stat").read_text().splitlines()[0].split()[1:9]))
    return sum(fields), fields[3] + fields[4]


def report(op, code, elapsed, value):
    packet = ["infrastructure", op, code, elapsed, value, "", ""]
    print(json.dumps(packet), flush=True)
    if os.getenv("NEWSIS_TELEMETRY") == "1":
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
                sock.setblocking(False)
                sock.sendto(json.dumps(packet).encode(), ("172.30.109.2",4319))
        except OSError:
            pass


def main():
    state = Path(os.getenv("STATE_DIRECTORY", "."))/"health.json"
    previous = json.loads(state.read_text()) if state.exists() else {}
    total, idle = cpu()
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        results = list(pool.map(check, HOSTS.items()))
    time.sleep(1)
    now, waiting = cpu()
    usage = shutil.disk_usage("/")
    mem = {line.split(":")[0]:int(line.split()[1]) for line in Path("/proc/meminfo").read_text().splitlines()}
    for name, fraction in (("disk",usage.used/usage.total),("memory",1-mem["MemAvailable"]/mem["MemTotal"]),
                           ("cpu",1-(waiting-idle)/max(1,now-total))):
        report(name,200,0,round(100*fraction,2))
    for op, code, ms, days in results:
        old = previous.get(op,0)
        count = old+1 if code >= 400 else 0
        previous[op] = count
        if count == 2:
            print("CRITICAL",op)
        if count == 0 and old >= 2:
            print("RECOVERED",op)
        report(op,code,ms,count)
        if days is not None:
            report("certificate",500 if days < 14 else 200,0,days)
    state.with_suffix(".tmp").write_text(json.dumps(previous))
    state.with_suffix(".tmp").replace(state)


if __name__ == "__main__":
    main()
