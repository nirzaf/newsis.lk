"""Disposable NEWSIS fixture only. From the bench sites directory, use env/bin/python."""

from unittest.mock import patch
from uuid import uuid4

import frappe
from frappe.tests.classes.context_managers import set_user

from newsis_sidebar import stock_approval as gate
from newsis_sidebar import stock_notice as notice


def denied(call, *args):
    try:
        call(*args)
    except frappe.PermissionError:
        frappe.clear_messages()
        return
    raise AssertionError("Expected denial")


def make_user(role):
    return (
        frappe.get_doc(
            doctype="User",
            email=f"stock-{uuid4().hex}@example.com",
            enabled=1,
            first_name="Inventory fixture",
            roles=[{"role": role}, {"role": "Stock Manager"}],
            send_welcome_email=0,
        )
        .insert()
        .name
    )


def check():
    if (
        frappe.local.site != "sales-test.local"
        or not frappe.are_emails_muted()
        or not frappe.conf.field_sales_pilot
        or frappe.conf.newsis_erp_admin_user
        or not {"newsis_sidebar", "newsis_field_sales"}.issubset(frappe.get_installed_apps())
    ):
        raise RuntimeError("Use only the isolated NEWSIS pilot fixture with mail muted.")
    from frappe.desk.form.meta import get_code_files_via_hooks
    from newsis_field_sales.stock import transfer

    for dt in ("Stock Entry", "Stock Reconciliation"):
        assert any(
            p.endswith("stock-approval.js") for p in get_code_files_via_hooks("doctype_js", dt)
        )
        assert (
            "newsis_sidebar.stock_approval.after_adjustment"
            in frappe.get_doc_hooks()[dt]["on_submit"]
        )
    for dt in ("Sales Invoice", "Delivery Note", "Purchase Receipt"):
        assert not any(
            "stock_approval" in str(v) for v in frappe.get_doc_hooks().get(dt, {}).values()
        )

    settings = frappe.get_single("Field Sales Settings")
    company = frappe.get_doc("Company", settings.company)
    assert company.name == "NEWSIS Training"
    sku, warehouse = "T001", settings.vehicle_one
    key = (sku, warehouse)
    stock = frappe.db.get_value(
        "Bin",
        dict(item_code=sku, warehouse=warehouse),
        ["actual_qty", "valuation_rate"],
        as_dict=True,
    )
    assert stock and stock.actual_qty > 4
    start = stock.actual_qty
    admin = make_user("System Manager")
    actor = make_user("System Manager")
    reader = (
        frappe.get_doc(
            doctype="User",
            email=f"desk-{uuid4().hex}@example.com",
            enabled=1,
            first_name="Desk fixture",
            roles=[{"role": "System Manager"}],
            send_welcome_email=0,
        )
        .insert()
        .name
    )
    frappe.conf.newsis_erp_admin_user = admin

    def count(rows=None):
        return frappe.get_doc(
            doctype="Stock Reconciliation",
            purpose="Stock Reconciliation",
            company=company.name,
            expense_account=company.stock_adjustment_account,
            cost_center=company.cost_center,
            items=rows
            or [
                dict(
                    item_code=sku,
                    warehouse=warehouse,
                    qty=start + 3,
                    valuation_rate=stock.valuation_rate,
                )
            ],
        ).insert()

    def move():
        return frappe.get_doc(
            doctype="Stock Entry",
            stock_entry_type="Material Transfer",
            company=company.name,
            items=[
                dict(item_code=sku, qty=2, s_warehouse=warehouse, t_warehouse=settings.finished)
            ],
        ).insert()

    def current():
        return notice.balances([key])[key]

    def load(doc):
        return frappe.get_doc(doc.doctype, doc.name)

    def approve(doc, action):
        args = (doc.doctype, doc.name, action)
        response = gate.request_code(*args)
        assert response["required"] and email.call_args.args[0] == admin
        secret = email.call_args.args[-1]
        denied(gate.verify_code, *args, "wrong")
        assert gate.verify_code(*args, secret)["approved"]
        denied(gate.verify_code, *args, secret)
        return response["reference"]

    with (
        set_user(actor),
        patch.object(notice, "send_code") as email,
        patch.object(notice, "queue_receipt", wraps=notice.queue_receipt) as receipt,
    ):
        for make, delta in ((count, 3), (move, -2)):
            doc = make()
            assert current() == start
            email.reset_mock()
            with set_user(reader):
                denied(gate.request_code, doc.doctype, doc.name, "submit")
            assert not email.called
            denied(load(doc).submit)
            assert email.call_count == 1 and current() == start
            ref = approve(doc, "submit")
            assert email.call_count == 1
            # Exercise Desk's draft JSON round trip including its date and numeric types.
            form = frappe.get_doc(frappe.parse_json(frappe.as_json(load(doc).as_dict())))
            form.submit()
            assert current() == start + delta
            assert receipt.call_args.args[1] == admin
            html = receipt.call_args.args[-1]
            assert ref in html and actor in html and sku in html and warehouse in html
            assert f"<td>{int(start)}</td><td>{int(start + delta)}</td>" in html
            assert "Asia/Colombo" in html
            if delta < 0:
                assert settings.finished in html
            denied(load(doc).cancel)
            assert current() == start + delta
            approve(doc, "cancel")
            load(doc).cancel()
            assert current() == start and load(doc).docstatus == 2
            mails = frappe.get_all(
                "Email Queue",
                filters={"reference_doctype": doc.doctype, "reference_name": doc.name},
                pluck="name",
            )
            assert len(mails) == 2
            for mail in mails:
                queued = frappe.get_doc("Email Queue", mail)
                assert [r.recipient for r in queued.recipients] == [admin]
            print(doc.doctype, "submit, cancellation, actual bins and email queue passed")

        doc = move()
        approve(doc, "submit")
        changed = load(doc)
        changed.items[0].qty += 1
        denied(changed.submit)
        assert current() == start
        with set_user(admin):
            direct = count()
            assert not gate.request_code(direct.doctype, direct.name, "submit")["required"]
            email.reset_mock()
            direct.submit()
            assert current() == start + 3 and not email.called
            assert "Direct administrator action" in receipt.call_args.args[-1]
        denied(load(doc).submit)
        assert current() == start + 3 and load(doc).docstatus == 0
        with set_user(admin):
            load(direct).cancel()
        print("Administrator exemption, changed payload and stale balance blocked as expected")

        # The code is spent even when ERP posting or the mandatory audit queue fails.
        fail = move()
        approve(fail, "submit")
        frappe.db.savepoint("no_audit")
        with patch.object(frappe, "sendmail", return_value=None):
            try:
                load(fail).submit()
            except frappe.ValidationError as exc:
                assert "audit email" in str(exc)
                frappe.clear_messages()
                frappe.db.rollback(save_point="no_audit")
            else:
                raise AssertionError("Posted despite a missing audit receipt")
        assert load(fail).docstatus == 0 and current() == start
        denied(load(fail).submit)
        assert not frappe.db.count("Email Queue", {"reference_name": fail.name})
        print("Failed audit enqueue rolled back voucher and stock with no reusable grant")

        transfer_id = str(uuid4())
        email.reset_mock()
        movement = transfer(actor, transfer_id, warehouse, "Unload", {sku: 1})
        assert not email.called and current() == start - 1
        assert transfer(actor, transfer_id, warehouse, "Unload", {sku: 1}) == movement
        assert not frappe.flags.get("newsis_vehicle_transfer") and current() == start - 1
        denied(load(doc).submit)
        print("Internal vehicle allocation, replay and subsequent manual guard passed")

        check_large_count(count, approve, load, warehouse)


def check_large_count(count, approve, load, warehouse):
    """Use the native save-before-queue path. Run the captured worker action locally."""
    from frappe.utils import CallbackManager

    with set_user("Administrator"):
        rows = []
        for _ in range(101):
            name = "STOCK-TEST-" + uuid4().hex[:12]
            frappe.get_doc(
                doctype="Item",
                item_code=name,
                item_name=name,
                item_group="Products",
                stock_uom="Pcs",
                is_stock_item=1,
            ).insert()
            rows.append(dict(item_code=name, warehouse=warehouse, qty=1, valuation_rate=10))
    doc = count(rows)
    for action in ("submit", "cancel"):
        doc = load(doc)
        approve(doc, action)
        with patch.object(doc, "queue_action") as enqueue:
            getattr(doc, action)()
            assert enqueue.call_args.args[0] == action
        job = frappe._dict(
            method="frappe.model.document.execute_action", after_job=CallbackManager()
        )
        with patch.object(frappe.local, "job", job, create=True):
            getattr(load(doc), "_" + action)()
        assert load(doc).docstatus == ({"submit": 1, "cancel": 2}[action])
    print("101-line reconciliation save and deferred worker, including cancellation, passed")


if __name__ == "__main__":
    frappe.init(site="sales-test.local")
    frappe.connect()
    try:
        check()
    finally:
        frappe.db.rollback()
        frappe.destroy()
