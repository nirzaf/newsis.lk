"""Real Node and Python signal producers with a loopback UDP socket and no external services."""
import importlib.util
import os
import socket
import subprocess
from pathlib import Path
from unittest.mock import patch

import relay

root = Path(__file__).resolve().parents[2]
env = {"NEWSIS_TELEMETRY":"1","NEWSIS_RELAY_IP":"127.0.0.1"}
with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as listener, patch.dict(os.environ,env):
    listener.bind(("127.0.0.1",4319))
    listener.settimeout(3)
    spec = importlib.util.spec_from_file_location("erp",root/"newsis_sidebar/newsis_sidebar/observability.py")
    erp = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(erp)
    subprocess.run(["node","--input-type=module","-e", """
        import * as shop from './apps/storefront/telemetry.ts'
        import * as api from './apps/backend/src/lib/telemetry.ts'
        import * as bridge from './qts-sync/telemetry.ts'
        const a = shop.begin('00-'+'0'.repeat(32)+'-'+'1'.repeat(16)+'-01')
        shop.emit('storefront',shop.route('/commerce/store/carts/PRIVATE-CANARY?password=PRIVATE-CANARY','proxy'),200,0,a)
        const b = api.begin(a.context)
        api.emit('medusa','checkout',503,0,b)
        api.requestTrace.run(b.context,()=>api.emit('medusa','inventory',503))
        bridge.emit('sync-bridge','erp_api',200,0,bridge.begin(b.context))
        await new Promise(resolve=>setTimeout(resolve,100))
    """],cwd=root,check=True)
    def receive():
        raw = listener.recv(512)
        assert b"PRIVATE-CANARY" not in raw
        return relay.parse(raw)
    rows = {row[1]: row for row in (receive() for _ in range(4))}
    bridge = rows["erp_api"]
    erp.emit("erpnext","api",200,erp.begin("00-"+bridge[5]+"-"+bridge[6]+"-01"))
    rows["erp"] = receive()
    assert len({x[5] for x in rows.values()}) == 1
    assert not rows["cart"][7] and int(rows["cart"][5],16)
    for child,parent in [("checkout","cart"),("inventory","checkout"),("erp_api","checkout"),("erp","erp_api")]:
        assert rows[child][7] == rows[parent][6]
    print("Loopback propagation and canary removal passed")
