"""Run inside the NEWSIS disposable, mail-muted sales-test bench only."""

import http.client
import json
import os
import secrets
import tempfile
import threading
from pathlib import Path

import frappe
from frappe.app import application
from werkzeug.serving import WSGIRequestHandler, make_server

from newsis_mcp.erp import ERP
from newsis_mcp.policy import APPLY, PRICE, STATUS, STOCK
from newsis_mcp.service import Service
from newsis_mcp.store import Journal
from ops.provision import ROLES, create_user

SITE = "sales-test.local"


class Quiet(WSGIRequestHandler):
    def log(self, *args):
        pass


class TestDesk(ERP):
    """Synthetic Desk identity. Only the test fixture can post a decision."""

    def comment(self, receipt, choice):
        doc = {
            "reference_doctype": "ToDo",
            "reference_name": receipt["review_todo"],
            "content": '<div class="ql-editor read-mode"><p>'
            + choice
            + " "
            + receipt["request_id"]
            + "</p></div>",
            "comment_email": self.actor,
            "comment_by": "Test Reviewer",
        }
        conn = http.client.HTTPConnection("127.0.0.1", self._port, timeout=8)
        try:
            conn.request(
                "POST",
                "/api/method/frappe.desk.form.utils.add_comment",
                json.dumps(doc).encode(),
                self._headers,
            )
            result = conn.getresponse()
            assert result.status == 200, result.status
            assert json.loads(result.read())["message"]["owner"] == self.actor
        finally:
            conn.close()


def exercise(service, reviewer):
    def call(tool, **args):
        response = service.handle(tool, args)
        assert response["ok"], (tool, response.get("error"))
        return response["data"]

    print("Authenticated", len(call("connection_status")["tools"]), "tools", flush=True)
    sku = "N045"
    assert call("list_products", sku=sku)[0]["item_code"] == sku
    count = call("stock_balances", sku=sku, warehouse="LORRY 1 DAG - NCH")[0]["actual_qty"]
    assert count > 0 and call("list_warehouses")
    call("find_customers", prefix="Train")
    current = call("retail_prices", sku=sku)[0]["price_cents"]
    change = {
        "sku": sku,
        "expected_cents": current,
        "new_cents": current + 1,
        "reason": "Isolated integration check",
    }
    # A System Manager without either pricing role cannot propose a price.
    review_service = Service(reviewer, service.log)
    assert review_service.handle(PRICE, change).get("error") == "role_denied"
    proposal = call(PRICE, **change)
    assert proposal["state"] == "pending", proposal["state"]
    assert call(PRICE, **change)["request_id"] == proposal["request_id"]
    ref = {"request_id": proposal["request_id"]}
    assert service.handle(APPLY, ref).get("error") == "awaiting_independent_approval"
    assert review_service.handle(STATUS, ref).get("error") == "unknown_request"
    service.erp.comment(proposal, "APPROVE")
    assert service.handle(APPLY, ref).get("error") == "awaiting_independent_approval"
    reviewer.comment(proposal, "REJECT")
    assert call(APPLY, **ref)["state"] == "rejected"
    assert call("retail_prices", sku=sku)[0]["price_cents"] == current
    print("Denied unapproved apply and honored rejection", flush=True)
    for delta in [1, 0]:
        before = call("retail_prices", sku=sku)[0]["price_cents"]
        proposal = call(
            PRICE, **(change | {"expected_cents": before, "new_cents": current + delta})
        )
        ref = {"request_id": proposal["request_id"]}
        reviewer.comment(proposal, "APPROVE")
        assert call(STATUS, **ref)["state"] == "approved"
        applied = call(APPLY, **ref)
        assert applied["state"] == "applied", applied["state"]
        assert call(APPLY, **ref) == applied
        assert call("retail_prices", sku=sku)[0]["price_cents"] == current + delta
    print("Approved price, replay, restore verified", flush=True)
    stock = call(
        STOCK,
        sku=sku,
        warehouse="LORRY 1 DAG - NCH",
        expected_qty=int(count),
        counted_qty=int(count) + 1,
        reason="Isolated synthetic count",
    )
    reviewer.comment(stock, "APPROVE")
    ref = {"request_id": stock["request_id"]}
    applied = call(APPLY, **ref)
    assert applied["state"] == "applied", applied["state"]
    assert call(APPLY, **ref) == applied
    draft = service.erp.get("Stock Reconciliation", applied["document"])
    assert draft["docstatus"] == 0 and draft["items"][0]["qty"] == int(count) + 1
    assert call("stock_balances", sku=sku, warehouse="LORRY 1 DAG - NCH")[0]["actual_qty"] == count
    assert any(event["outcome"] == "approved" for event in call("audit_history", limit=50))
    print("Approved stock draft, replay, unchanged stock, audit verified", flush=True)


def main():
    if not (Path(SITE) / "site_config.json").exists():
        raise RuntimeError("Run in the disposable bench sites directory")
    frappe.init(site=SITE)
    frappe.connect()
    if not (
        frappe.local.site == SITE
        and frappe.conf.field_sales_pilot
        and frappe.conf.mute_emails
        and frappe.get_list("Company", pluck="name") == ["NEWSIS Training"]
    ):
        raise RuntimeError("Disposable training only")
    suffix = secrets.token_hex(5)
    actor = f"mcp-{suffix}@example.com"
    reviewer = f"review-{suffix}@example.com"
    identity = {"actor": actor, "approver": reviewer, **create_user(actor, ROLES)}
    other = {"actor": reviewer, "approver": actor, **create_user(reviewer, {"System Manager"})}
    # Expose synthetic accounts to the independent HTTP server connection.
    frappe.db.commit()  # nosemgrep: frappe-manual-commit
    server = make_server("127.0.0.1", 0, application, request_handler=Quiet)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        options = {"port": server.server_port, "site": SITE, "host": SITE}
        with tempfile.TemporaryDirectory() as temp:
            journal = Journal(Path(temp) / "test.db")
            exercise(Service(TestDesk(identity, **options), journal), TestDesk(other, **options))
            assert identity["api_key"] not in json.dumps(journal.recent(1000))
    finally:
        server.shutdown()
        server.server_close()
        thread.join()
        for name in [actor, reviewer]:
            user = frappe.get_doc("User", name)
            user.enabled = 0
            user.save()
        # Standalone fixture teardown must disable both disposable accounts.
        frappe.db.commit()  # nosemgrep: frappe-manual-commit
        frappe.destroy()


if __name__ == "__main__":
    os.umask(0o077)
    main()
