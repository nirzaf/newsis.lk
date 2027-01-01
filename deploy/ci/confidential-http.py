"""Actual HTTP acceptance against the private, synthetic ERPNext site."""

import concurrent.futures
from uuid import uuid4
import re
import time
import requests

BASE = "http://127.0.0.1:8123"
API = "/api/method/newsis_field_sales.confidential."
SECRET = (
    "Local-only-example-2027!"  # generated synthetic user, private Docker network only
)


def session(actor):
    s = requests.Session()
    s.headers.update({"Host": "sales-test.local", "Accept": "application/json"})
    result = s.post(
        BASE + "/api/method/login", json={"usr": actor, "pwd": SECRET}, timeout=15
    )
    assert result.ok, result.status_code
    return s


def csrf(s):
    page = s.get(BASE + "/confidential-sales", timeout=10)
    assert (
        page.status_code == 200
        and "NEWSIS · Customer Sales &amp; Receivables" in page.text
    )
    token = re.search(r'const csrf = "([^"]+)"', page.text)
    assert token is not None
    s.headers["X-Frappe-CSRF-Token"] = token.group(1)


def get(s, method, params=None):
    r = s.get(BASE + API + method, params=params, timeout=20)
    assert r.ok, (method, r.status_code, r.text[:200])
    assert "no-store" in r.headers["Cache-Control"]
    return r.json()["message"]


def post(s, method, data, allowed=True):
    r = s.post(BASE + API + method, json=data, timeout=30)
    for attempt in range(3):
        if r.status_code != 409:
            break
        assert r.json().get("retry") is True
        time.sleep(0.25 * (attempt + 1))
        r = s.post(BASE + API + method, json=data, timeout=30)
    if not allowed:
        assert r.status_code in (403, 417), (method, r.status_code, r.text[:200])
        assert set(r.json()) == {"error"}
        return
    assert r.ok, (method, r.status_code, r.text[:200])
    return r.json()["message"]


ordinary = session("manager@example.com")
assert (
    ordinary.get(BASE + "/api/method/frappe.auth.get_logged_user", timeout=10).json()[
        "message"
    ]
    == "manager@example.com"
)
actor = "private-sales@example.com"
s = session(actor)
csrf(s)
assert [x["id"] for x in get(s, "workspace")["customers"]] == ["Training Shop 1"]
other = session("private-sales-other@example.com")
csrf(other)
drift = session("private-sales-drift@example.com")
assert drift.get(BASE + API + "workspace", timeout=10).status_code == 403
assert drift.get(BASE + "/api/resource/BOM", timeout=10).status_code == 403
guest = requests.get(
    BASE + API + "workspace", headers={"Host": "sales-test.local"}, timeout=10
)
assert guest.status_code in (401, 403)
for path in (
    "/api/resource/Item",
    "/api/v2/document/Item",
    "/api/method/frappe.realtime.get_user_info",
    "/api/method/insights.api.queries.get_query",
    "/insights",
    "/api/method/frappe.client.get_list",
    "/api/method/frappe.desk.query_report.run",
    "/api/method/frappe.desk.query_report.export_query",
    "/api/method/frappe.core.doctype.prepared_report.prepared_report.download_attachment",
    "/api/method/frappe.utils.print_format.download_pdf",
    "/api/method/frappe.client.get",
    "/api/method/frappe.desk.form.load.getdoc",
    "/private/files/synthetic-costs.csv",
    API + "workspace?cmd=frappe.client.get_list",
):
    r = s.get(BASE + path, allow_redirects=False, timeout=15)
    assert r.status_code == 403, (path, r.status_code)
    assert set(r.json()) == {"error"}, path
for path in ("/desk", "/newsis"):
    r = s.get(BASE + path, allow_redirects=False, timeout=15)
    assert r.status_code == 303 and r.headers["Location"] == "/confidential-sales"
row = get(s, "receivables", {"customer_id": "Training Shop 1"})
assert (
    s.get(
        BASE + API + "receivables",
        params={"customer_id": "Training Shop 2"},
        timeout=10,
    ).status_code
    == 403
)
id = str(uuid4())
draft = post(
    s,
    "save_draft",
    dict(
        request_id=id,
        kind="Invoice",
        revision=0,
        payload=dict(customer="Training Shop 1", lines=[dict(sku="N045", qty=1)]),
    ),
)
assert draft["view"]["amount"] == 45000
post(s, "submit_draft", dict(request_id=id, revision=2), False)
assert (
    other.get(
        BASE + API + "open_request", params={"request_id": id}, timeout=10
    ).status_code
    == 403
)
second = session(actor)
csrf(second)
# The actual same-ID concurrent submissions exercise the database lock, not a mock.
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
    fs = [
        ex.submit(post, client, "submit_draft", dict(request_id=id, revision=1))
        for client in (s, second)
    ]
    a, b = [f.result() for f in fs]
assert a == b and a["submitted"]
assert a == get(s, "printable", {"request_id": id})
receipt_id = str(uuid4())
ref = "QA-" + str(uuid4())
receipt = post(
    s,
    "save_draft",
    dict(
        request_id=receipt_id,
        kind="Receipt",
        revision=0,
        payload=dict(
            customer="Training Shop 1",
            mode="Cash",
            reference=ref,
            allocations=[dict(invoice=a["voucher"], amount=10000)],
        ),
    ),
)
p = post(s, "submit_draft", dict(request_id=receipt_id, revision=receipt["revision"]))
assert p == post(
    s, "submit_draft", dict(request_id=receipt_id, revision=receipt["revision"])
)
assert "valuation_rate" not in str(p) and "incoming_rate" not in str(p)
r = post(
    s,
    "prepare_receivables",
    {"customer_id": "Training Shop 1", "request_id": str(uuid4())},
)
assert (
    next(x["outstanding"] for x in r["view"]["rows"] if x["invoice"] == a["voucher"])
    == 35000
)
assert get(s, "printable", {"request_id": r["id"]}) == r
assert (
    other.get(
        BASE + API + "printable", params={"request_id": r["id"]}, timeout=10
    ).status_code
    == 403
)
# Two distinct receipt drafts compete for the same remaining balance.
requests_to_submit = []
for client in (s, second):
    rid = str(uuid4())
    d = post(
        client,
        "save_draft",
        dict(
            request_id=rid,
            kind="Receipt",
            revision=0,
            payload=dict(
                customer="Training Shop 1",
                mode="Cash",
                reference="QA-RACE-" + rid,
                allocations=[dict(invoice=a["voucher"], amount=25000)],
            ),
        ),
    )
    requests_to_submit.append((client, dict(request_id=rid, revision=d["revision"])))


def race(entry):
    client, data = entry
    for _ in range(4):
        response = client.post(BASE + API + "submit_draft", json=data, timeout=30)
        if response.status_code != 409:
            return response.status_code
        time.sleep(0.25)
    return 409


with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
    statuses = list(ex.map(race, requests_to_submit))
assert sorted(statuses) == [200, 417], statuses
assert (
    next(
        x["outstanding"]
        for x in get(s, "receivables", {"customer_id": "Training Shop 1"})
        if x["invoice"] == a["voucher"]
    )
    == 10000
)
assert get(s, "workspace")["customers"][0]["id"] == "Training Shop 1"
print(
    "HTTP acceptance passed: actual login/CSRF, role boundary, cross-user denial, direct APIs, stale draft, concurrent invoice replay, native receipt and prepared report."
)
