"""Run after building with the same mock API and public base URL as CI."""
import http.client
import os
import socket
import statistics
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
shop = root/"apps/storefront"
children = []


def start(file, port, enabled=False):
    env = dict(os.environ, VITE_MEDUSA_BACKEND_URL="http://127.0.0.1:9100", PORT=str(port),
               NEWSIS_TELEMETRY=str(int(enabled)), NEWSIS_RELAY_IP="127.0.0.1")
    args = ["node",file] if port != 9100 else ["node","--input-type=module","-e",
        "import {startMockStore} from './tests/seo/mock-store.mjs'; await startMockStore(9100)"]
    p = subprocess.Popen(args, cwd=shop, env=env, stdout=subprocess.DEVNULL)
    children.append(p)
    for _ in range(100):
        if p.poll() is not None:
            raise RuntimeError("startup failed")
        try:
            socket.create_connection(("127.0.0.1",port),timeout=.5).close()
            return
        except OSError:
            time.sleep(.2)
    raise TimeoutError()


def bench(port):
    conn = http.client.HTTPConnection("127.0.0.1",port,timeout=10)
    timings = []
    for n in range(30):
        path = ["/commerce/store/products?limit=4","/lk/categories/hair","/lk/products/shaving-gel-earth"][n%3]
        t = time.perf_counter()
        conn.request("GET",path)
        response = conn.getresponse()
        response.read()
        assert response.status == 200, (path,response.status)
        timings.append((time.perf_counter()-t)*1000)
    conn.close()
    return timings


try:
    start("tests/seo/mock-store.mjs",9100)
    start("server.mjs",5190,True)
    start("server.mjs",5191)
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock, sync_playwright() as pw:
        sock.bind(("127.0.0.1",4319))
        sock.settimeout(2)
        browser = pw.chromium.launch(channel="chrome")
        page = browser.new_page()
        page.route("https://**/*",lambda r:r.abort())
        page.goto("http://127.0.0.1:5190/lk/categories/hair")
        page.wait_for_timeout(1500)
        page.evaluate("""window.dispatchEvent(new ErrorEvent('error',{message:'PRIVATE-CANARY'}))""")
        for _ in range(200):
            data = sock.recv(512)
            assert b"PRIVATE-CANARY" not in data
            if b'"exception"' in data:
                break
        else:
            raise AssertionError("no event")
        browser.close()
        print("Chrome exception redaction passed",flush=True)
    # No UDP listener or exporter during these requests.
    ports = [5191,5190]
    timings = {port:[] for port in ports}
    for port in ports:
        bench(port)
    for i in range(8):
        for port in ports[::1 if i%2 else -1]:
            timings[port].extend(bench(port))
    for port,t in timings.items():
        print(port,len(t),round(statistics.mean(t),3),round(statistics.median(t),3),round(sorted(t)[227],3),flush=True)
    subprocess.run([sys.executable,str(root/"scripts/verify-seo.py"),"http://127.0.0.1:5190"],check=True)
finally:
    for child in children:
        child.terminate()
        child.wait()
