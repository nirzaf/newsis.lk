"""Run on a disposable seeded sales-test.local with commerce and retail setup installed."""

from unittest.mock import patch

import frappe
from frappe.desk.search import search_link, search_widget
from frappe.tests.classes.context_managers import set_user

from newsis_sidebar import (
    commerce,
    retail,
    retail_dashboard,
    retail_finance,
    retail_reports,
)


def check_search(buyer, order):
    """Privileged users find website profiles only in the dedicated search."""
    shop = frappe.db.get_value("Customer", {"customer_name": "Training Shop 1"})
    assert shop
    # The Selling board excludes retail even for a combined sales/accounts
    # user. This must not change the accounting or Website Retail queries.
    with patch.object(retail, "restricted", return_value=False):
        with patch.dict(frappe.form_dict, cmd="insights.api.view.get_chart_data",
                        dashboard="selling", chart="selling-top-customers"):
            assert not frappe.get_list("Sales Order", filters={"name": order})
            method = frappe.form_dict.pop("cmd")
            request = frappe._dict(path="/api/v2/method/" + method)
            with patch.object(frappe.local, "request", request, create=True):
                assert not frappe.get_list("Sales Order", filters={"name": order})
            frappe.form_dict.cmd = method
            frappe.form_dict.dashboard = "accounts"
            frappe.form_dict.chart = "accounts-revenue"
            assert frappe.get_list("Sales Order", filters={"name": order})
            frappe.form_dict.chart = "selling-booked"
            frappe.form_dict.pop("dashboard")
            assert not frappe.get_list("Sales Order", filters={"name": order})
    linked = frappe.get_all(
        "Dynamic Link",
        filters={
            "link_doctype": "Customer",
            "link_name": buyer.name,
            "parenttype": ["in", ["Address", "Contact"]],
        },
        fields=["parenttype", "parent"],
    )
    assert {link.parenttype for link in linked} == {"Address", "Contact"}
    with patch.dict(frappe.form_dict, cmd="frappe.desk.search.search_link"):
        for query in (None, "erpnext.controllers.queries.party_query"):
            assert not search_link("Customer", buyer.name, query=query)
            assert shop in {
                r["value"] for r in search_link("Customer", shop, query=query)
            }
        frappe.form_dict.cmd = "frappe.desk.search.search_widget"
        assert not search_widget("Customer", buyer.name)
        frappe.form_dict.cmd = "frappe.desk.reportview.get"
        assert frappe.get_list(
            "Customer", filters={"name": ["in", [buyer.name, shop]]}, pluck="name"
        ) == [shop]
        for link in linked:
            assert not frappe.get_list(link.parenttype, filters={"name": link.parent})
        assert frappe.get_list("Sales Order", filters={"name": order})
    # Keep the real filtering and hook resolution. Full-text indexes only see
    # committed rows, while this fixture must roll back every new voucher.
    search = frappe.get_attr(
        frappe.override_whitelisted_method("frappe.utils.global_search.search")
    )
    trade = frappe._dict(doctype="Customer", name=shop)
    unrelated = frappe._dict(doctype="Item", name="N045")
    matches = [
        frappe._dict(doctype="Customer", name=buyer.name),
        *(frappe._dict(doctype=link.parenttype, name=link.parent) for link in linked),
        trade,
        frappe._dict(doctype="Sales Order", name=order),
        unrelated,
    ]
    with patch("frappe.utils.global_search.search", return_value=matches):
        assert search("integration") == [trade, unrelated]
    assert frappe.has_permission("Customer", doc=buyer.name)
    assert frappe.get_list("Customer", filters={"name": buyer.name}, pluck="name")
    result = retail_dashboard.get_dashboard(
        view="customers", search=buyer.customer_name
    )
    assert result["count"] == 1


def legacy_fixture(customer, order):
    """Represent an order linked before the shared-party cutover."""
    buyer = frappe.get_doc(
        doctype="Customer",
        customer_name=customer["first_name"],
        customer_type="Individual",
        customer_group=retail.GROUP,
        territory="Sri Lanka",
        email_id=customer["email"],
    )
    buyer.flags.newsis_verified_retail = True
    buyer.insert()
    frappe.get_doc(
        doctype="Address",
        address_type="Shipping",
        address_title=buyer.name,
        address_line1="Training",
        city="Kandy",
        country="Sri Lanka",
        links=[dict(link_doctype="Customer", link_name=buyer.name)],
    ).insert()
    so = commerce.new_sale(order, buyer)
    commerce.record(
        "order-" + order["id"],
        "Order",
        order["id"],
        order["status"],
        order["id"],
        so,
        order["total"],
        dict(
            lines={"li": so.items[0].name},
            city="Kandy",
            district="Kandy",
            display_id=order["display_id"],
            fulfillment_status=order["fulfillment_status"],
            payment_status=order["payment_status"],
        ),
    )
    return buyer, so


def check_shared(order):
    from newsis_field_sales import customer_sms as sms, order_sms

    initial = {
        dt: frappe.db.count(dt)
        for dt in ("Customer", "Address", "Contact", "Sales Order")
    }
    trade = frappe.db.get_value(
        "Customer", {"customer_name": "Training Shop 1"}, ["name", "modified"]
    )
    baseline = retail_reports.performance()
    for _ in range(2):
        assert commerce.provision_website_party() == "NEWSIS Website Retail"
    config = dict(
        enabled=True,
        token="fixture-only",
        company=frappe.db.get_value("Company", {"abbr": "NCH"}),
    )
    with (
        patch.dict(frappe.conf, newsis_sms=config),
        patch.object(sms.requests, "post") as post,
        patch.object(frappe.db, "commit"),
    ):
        documents = []
        for n, customer_id in enumerate(("cus_integration", "cus_second", None)):
            phone = f"077000000{n}"
            source = dict(
                order,
                id=f"order_shared_{n}",
                customer_id=customer_id,
                display_id=800 + n,
                email=f"private{n}@example.invalid",
                payment_collections=[],
                billing_address={"address_1": "Private billing"},
                shipping_address=dict(
                    order["shipping_address"],
                    first_name=f"PrivateBuyer{n}",
                    phone=phone,
                    address_1="Private shipping",
                ),
            )
            for _ in range(2):
                commerce.sync_order(source, [])
            link = commerce.lookup("order-" + source["id"])
            doc = frappe.get_doc("Sales Order", link.target)
            assert (
                doc.customer == commerce.WEB_PARTY
                and doc.po_no == source["id"]
                and doc.docstatus == 1
            )
            assert not (
                doc.customer_address or doc.shipping_address_name or doc.contact_person
            )
            assert not commerce.lookup("customer-" + str(customer_id))
            assert retail_dashboard.get_dashboard(search=doc.name)["count"] == 1
            row = frappe.get_doc(sms.TABLE, {"reference": doc.name})
            assert row.state == "Pending" and row.mobile.startswith("web:")
            for value in (
                "Private",
                source["email"],
                "Kandy",
                phone,
                sms.mobile(phone),
            ):
                assert value not in link.as_json() + doc.as_json() + row.as_json()
            documents.append(doc)
        assert len({doc.name for doc in documents}) == 3
        sms.dispatch()
        post.assert_not_called()
        doc = documents[0]
        post.return_value.status_code = 200
        post.return_value.json.return_value = {"status": "error"}
        for _ in range(2):
            sms.dispatch_web_order(doc, "0770000000")
        assert (
            post.call_count == 1
            and post.call_args.kwargs["json"]["recipient"] == "94770000000"
        )
        args = dict(
            order_id=doc.po_no,
            display_id="800",
            actor="user_actor",
            phone="0770000000",
            total="200",
            status="pending",
            revision=None,
            can_send=True,
        )
        assert (
            order_sms._confirmation(**dict(args, phone="0770000001"))["block"]
            == "recipient"
        )
        state = order_sms._confirmation(**args)
        assert state["state"] == "Failed" and state["revision"]
        order_sms._confirmation(**dict(args, revision=state["revision"]))
        post.return_value.json.return_value = {
            "status": "success",
            "data": {"uid": "fixture1"},
        }
        sms.dispatch_web_order(doc, args["phone"])
        sms.dispatch_web_order(doc, args["phone"])
        assert post.call_count == 2
        row = frappe.get_doc(sms.TABLE, {"reference": doc.name})
        assert row.state == "Accepted" and "770000000" not in row.as_json()
        report = dict(uid="fixture1", status="Delivered", to="0770000000")
        assert sms.delivery_result(report, "fixture1", row.mobile, doc.name) == {
            "state": "Delivered"
        }
        assert not sms.delivery_result(
            report, "fixture1", row.mobile, documents[1].name
        )
        sms.dispatch_web_order(documents[1], args["phone"])
        assert (
            post.call_count == 2
            and frappe.db.get_value(
                sms.TABLE, {"reference": documents[1].name}, "state"
            )
            == "Review"
        )
    assert frappe.db.count("Sales Order") == initial["Sales Order"] + 3
    assert frappe.db.count("Customer") == initial["Customer"] + 1
    for dt in ("Contact", "Address"):
        assert frappe.db.count(dt) == initial[dt]
    assert frappe.db.get_value("Customer", trade[0], "modified") == trade[1]
    result = retail_reports.performance()
    assert result["orders"] == baseline["orders"] + 3
    for key in ("customers", "new_customers", "repeat_customers"):
        assert result[key] == baseline[key]
    assert not retail_dashboard.get_dashboard(
        view="customers", search=commerce.WEB_PARTY
    )["count"]


def check():
    assert (
        frappe.local.site == "sales-test.local"
        and frappe.conf.mute_emails
        and frappe.conf.field_sales_pilot
    )
    assert frappe.session.user == "Administrator"
    before = {
        dt: frappe.db.count(dt)
        for dt in (*retail.DOCUMENTS, "Stock Ledger Entry", "GL Entry")
    }
    customer = dict(
        id="cus_integration",
        email="retail-test@example.com",
        first_name="Retail integration",
    )
    order = dict(
        id="order_integration",
        display_id=923,
        customer_id=customer["id"],
        currency_code="lkr",
        status="pending",
        payment_status="authorized",
        fulfillment_status="not_fulfilled",
        email=customer["email"],
        shipping_address=dict(
            first_name="Retail",
            city="Kandy",
            country_code="lk",
            address_1="Training",
            metadata=dict(district="Kandy"),
        ),
        shipping_total=0,
        items=[
            dict(id="li", variant_sku="N045", quantity=2, total=200, unit_price=100)
        ],
        total=200,
        fulfillments=[],
        payment_collections=[
            dict(
                payments=[
                    dict(
                        id="pay_integration",
                        amount=200,
                        currency_code="lkr",
                        provider_id="pp_system_default",
                        captures=[],
                    )
                ]
            )
        ],
    )
    try:
        buyer, original = legacy_fixture(customer, order)
        snapshot = frappe.db.get_value(
            "Sales Order", original.name, ["customer", "modified", "grand_total"]
        )
        buyer_modified = frappe.db.get_value("Customer", buyer.name, "modified")
        for _ in range(2):
            commerce.payment_events(order)
            commerce.sync_order(order, [])
            commerce.reconcile_finance(order, True, True, False)
        assert buyer.customer_group == retail.GROUP
        assert frappe.db.count("Customer") == before["Customer"] + 1
        assert frappe.db.count("Sales Order") == before["Sales Order"] + 1
        so = commerce.lookup("order-" + order["id"]).target
        assert frappe.db.get_value("Sales Order", so, retail.CHANNEL) == "Website"
        check_search(buyer, so)
        assert not retail_reports.wholesale("Customers", "Retail integration")["rows"]
        assert not retail_reports.wholesale("Orders", so)["rows"]
        page = retail_dashboard.get_dashboard(
            search=so, district="Kandy", product="N045"
        )
        assert page["count"] == 1 and page["metrics"]["collected"] == 0
        for action, ref, amount, method in [
            ("Collect", "COD-TEST", "200", "COD"),
            ("Fee", "FEE-TEST", "15", ""),
            ("Courier settlement", "SET-TEST", "185", ""),
        ]:
            for _ in range(2):
                retail_finance.record(
                    order["id"], action, ref, amount=amount, method=method
                )
        balance = retail_finance.summary([order["id"]])[order["id"]]
        assert (
            balance["status"] == "Settled"
            and balance["collected"] == 200
            and balance["courier_due"] == 0
        )
        for dt, count in before.items():
            if dt not in ("Customer", "Sales Order"):
                assert frappe.db.count(dt) == count
        check_shared(order)
        assert original.name == so and original.customer == buyer.name
        assert (
            frappe.db.get_value(
                "Sales Order", so, ["customer", "modified", "grand_total"]
            )
            == snapshot
        )
        assert frappe.db.get_value("Customer", buyer.name, "modified") == buyer_modified
        with set_user("route1@example.com"):
            try:
                commerce.provision_website_party()
            except frappe.PermissionError:
                pass
            else:
                raise AssertionError("Non-admin provisioned retail customer")
            if frappe.has_permission("Customer", doc=buyer.name):
                raise AssertionError("Website customer visible to a field salesperson")
            for call in (
                retail_dashboard.get_dashboard,
                retail.policy,
                retail_reports.performance,
                lambda: retail_finance.details(order["id"]),
            ):
                try:
                    call()
                except frappe.PermissionError:
                    continue
                raise AssertionError("Field user accessed restricted website data")
    finally:
        frappe.db.rollback()
    print("Retail boundary, replay, COD, permissions and voucher preservation passed")
