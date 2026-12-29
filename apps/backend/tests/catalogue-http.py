"""Use only the disposable local Medusa/Redis fixture described in centre.md."""
import base64
import json
import sys
import time
from pathlib import Path
from uuid import uuid4

import requests

base = "http://127.0.0.1:9000"
endpoint = base + "/admin/storefront/catalogue"
internal = base + "/admin/catalogue-worker"
fixture = json.loads(Path(sys.argv[1]).read_text())


def session(role=None):
    client = requests.Session()
    client.trust_env = False
    if role:
        login = client.post(base + "/auth/user/emailpass", allow_redirects=False,
                            json=dict(email=role+"@centre.invalid", password=fixture["password"]))
        assert login.status_code == 200
        client.headers["Authorization"] = "Bearer " + login.json()["token"]
    return client


def submit(actor, data, expected=202):
    response = actor.post(endpoint, json=data, allow_redirects=False)
    assert response.status_code == expected, response.status_code
    if expected == 202:
        assert response.json() == {"requestId": data["requestId"]}


admin = session("admin")
request_id = str(uuid4())
payload = dict(requestId=request_id)
submit(session(), payload, 401)
for role in ("outside", "viewer", "manager", "editor"):
    submit(session(role), payload, 403)
submit(admin, dict(payload, actor=fixture["admin"]), 400)
submit(admin, dict(payload, requestId="invalid"), 400)
assert admin.post(internal, json={"action": "claim"}).status_code == 403
assert admin.get(endpoint, params=payload).status_code == 404
assert admin.get(endpoint, params={"requestId": "invalid"}).status_code == 400
assert session("viewer").get(endpoint, params=payload).status_code == 403

keys = base + "/admin/api-keys"
created = admin.post(keys, json=dict(type="secret", title="ERPNext catalog sync")).json()["api_key"]
try:
    worker = session()
    worker.auth = (created["token"], "")
    action = {"action": "claim"}
    assert worker.post(internal, json=action).status_code == 403
    worker.headers["Host"] = "medusa-app-1:9000"
    assert worker.post(internal, json=action, headers={"X-Forwarded-Proto": "https"}).status_code == 403
    submit(worker, payload, 401)
    product = dict(title="Sample", handle="sample", description="", group="Test",
                   variants=[dict(size="25 ml", sku="T932", price="25.50")])
    submit(admin, dict(payload, product=product), 400)
    photo = base64.b64encode(Path(__file__).resolve().parents[1].joinpath("newsis.png").read_bytes()).decode()
    data = dict(payload, product=product, photo=photo)
    submit(admin, dict(data, product=dict(product, stock=100)), 400)
    submit(admin, data)
    submit(admin, data)
    submit(admin, dict(data, product=dict(product, title="Other")), 409)
    assert admin.get(endpoint, params=payload).json() == {"pending": True}
    first = worker.post(internal, json=action).json()["job"]
    assert first["task"]["actor"] == fixture["admin"] and first["task"]["photo"] == photo
    assert worker.post(internal, json=action).json()["job"] is None
    retry = dict(jobId=first["jobId"], lease=first["lease"], result=None)
    assert worker.post(internal, json=retry).ok
    assert admin.get(endpoint, params=payload).json() == {"pending": True}
    time.sleep(3.5)
    second = worker.post(internal, json=action).json()["job"]
    assert second["jobId"] == first["jobId"] and second["lease"] != first["lease"]
    assert second["task"]["photo"] == photo
    result = dict(code="NEWSIS-SAMPLE", handle="sample")
    assert not worker.post(internal, json=dict(retry, result=result)).ok
    assert worker.post(internal, json=dict(retry, lease=second["lease"], result=result)).ok
    submit(admin, data)
    assert worker.post(internal, json=action).json()["job"] is None
    receipt = admin.get(endpoint, params=payload)
    assert "no-store" in receipt.headers["Cache-Control"] and receipt.json() == result
    print("Catalogue permissions, payload validation, duplicate submission, retry, stale lease and receipt passed")
finally:
    assert admin.post(keys + "/" + created["id"] + "/revoke", json={}).ok
