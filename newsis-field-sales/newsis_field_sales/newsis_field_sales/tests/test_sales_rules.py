"""Q30–56 exercise real sales, ledgers and decisions on the isolated training site."""

import hashlib
import json
from time import time
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_days, getdate, today

from newsis_field_sales import approvals, catalog, pilot, recovery, sales_approval
from newsis_field_sales.access import FieldConflict, cents, insert
from newsis_field_sales.api import v1
from newsis_field_sales.tests import test_route as route


class TestApprovedSales(IntegrationTestCase):
    def tearDown(self):
        route.TestRoute.tearDown(self)
        # A savepoint rollback restores Item, but not ERPNext's document cache.
        frappe.clear_document_cache("Item", self.sku)

    event = route.TestRoute.event
    send = route.TestRoute.send
    rejected = route.TestRoute.rejected
    sale = route.TestRoute.sale

    def setUp(self):
        route.TestRoute.setUp(self)
        self.send("checkin", dict(stock=self.stock, **route.evidence()))

    def decision(self, key, state="Approved", reason="Reviewed"):
        frappe.set_user(pilot.MANAGER_USER)
        try:
            result = approvals.decide_request(key, state, reason)
            self.assertEqual(approvals.decide_request(key, state, reason), result)
            self.assertEqual(result["state"], state)
            return result["result"]
        finally:
            frappe.set_user(pilot.REP_USER)

    def order(self, sale, **changes):
        payload = {key: sale[key] for key in ("customerId", "lines", "total")}
        payload.update(delivery=today(), special=False, reason="Review wholesale quote")
        return payload | changes

    def exposure(self):
        self.assertRaises(frappe.PermissionError, sales_approval.sales_exposure)
        frappe.set_user(pilot.MANAGER_USER)
        try:
            return sales_approval.sales_exposure()
        finally:
            frappe.set_user(pilot.REP_USER)

    def test_later_sale_and_approved_replay_each_post_once(self):
        held = self.event("sale", dict(self.sale(1), cash=self.rate))
        later = self.event("sale", dict(self.sale(2), cash=self.rate * 2))
        review = recovery.backup_pending(held, conflict=True)["review"]
        recovery.backup_pending(later)
        self.assertEqual(v1.push(held)["state"], "Pending")
        receipt = v1.push(later)
        self.assertEqual(v1.push(later), receipt)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], 48)
        self.assertEqual(v1.register(self.device)["approvedIds"], [])
        frappe.set_user(pilot.MANAGER_USER)
        approvals.decide_request(review, "Approved")
        frappe.set_user(pilot.REP_USER)
        self.assertEqual(v1.register(self.device)["approvedIds"], [held["id"]])
        released = v1.push(held)
        self.assertNotEqual(receipt["reference"], released["reference"])
        self.assertEqual(v1.push(held), released)
        self.assertEqual(v1.register(self.device)["approvedIds"], [])
        self.assertEqual(frappe.db.count("Sales Invoice"), 2)
        self.assertEqual(frappe.db.count("Payment Entry"), 2)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], 47)
        _, settlement = self.send("checkout", dict(cash=self.rate * 3, **route.evidence()))
        self.assertEqual(frappe.db.get_value("Field Sales Settlement", settlement, "difference"), 0)

    def test_signed_stock_and_replay(self):
        frappe.set_user("Administrator")
        product = frappe.get_doc("Item", self.sku)
        product.allow_negative_stock = 1
        product.save()
        frappe.clear_document_cache("Item", self.sku)
        frappe.set_user(pilot.REP_USER)
        self.send("sale", self.sale(40) | dict(cash=self.rate * 40))
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], 10)
        event = self.event("sale", self.sale(15) | dict(cash=self.rate * 15))
        recovery.backup_pending(event)
        blocked = v1.push(event)
        self.assertEqual(blocked["state"], "Pending")
        self.assertIn("Replenish", blocked["reason"])
        self.assertEqual(v1.push(event), blocked)
        self.assertEqual(frappe.db.count("Sales Invoice"), 1)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], 10)
        _, name = self.send("sale", self.sale(10) | dict(cash=self.rate * 10))
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], 0)
        self.assertEqual(frappe.db.count("Sales Invoice"), 2)
        self.assertEqual(frappe.db.count("Stock Ledger Entry", dict(voucher_no=name)), 1)
        self.assertFalse(frappe.get_cached_doc("Stock Settings").allow_negative_stock)

    def uncosted_sale(self):
        # A sellable item with no previous movement or cost on this vehicle.
        sku = "TRAIN-004"
        frappe.set_user("Administrator")
        item = frappe.get_doc("Item", sku)
        item.allow_negative_stock = 1
        item.save()
        frappe.clear_document_cache("Item", sku)
        self.addCleanup(frappe.clear_document_cache, "Item", sku)
        frappe.set_user(pilot.REP_USER)
        sale = self.sale(2)
        sale["lines"][0].update(sku=sku, price=32000)
        sale.update(total=64000, cash=64000)
        event = self.event("sale", sale)
        self.assertEqual(recovery.backup_pending(event)["state"], "Saved")
        grant = dict(
            fingerprint=recovery._body(event)[1],
            agent=pilot.REP_USER,
            warehouse=pilot.WAREHOUSE,
            company=pilot.COMPANY,
            sku=sku,
            expires=int(time()) + 3600,
        )
        return event, grant

    def test_saved_sale_zero_cost_exact_retry(self):
        event, grant = self.uncosted_sale()
        with patch.dict(frappe.conf, field_sales_zero_valuation=grant):
            result = v1.push(event)
            self.assertEqual(v1.push(event), result)
            self.assertEqual(result["state"], "Pending")
            self.assertIn("Replenish", result["reason"])
            self.assertTrue(frappe.db.exists(recovery.UPLOAD, event["id"]))
            self.assertEqual(frappe.db.count("Sales Invoice"), 0)
            self.assertEqual(frappe.db.count("Payment Entry"), 0)
            self.assertEqual(catalog.inventory(pilot.WAREHOUSE).get(grant["sku"], 0), 0)

    def test_real_cost_does_not_replace_vehicle_stock(self):
        event, grant = self.uncosted_sale()
        frappe.set_user("Administrator")
        item = frappe.get_doc("Item", grant["sku"])
        item.valuation_rate = 110
        item.save()
        frappe.set_user(pilot.REP_USER)
        with patch.dict(frappe.conf, field_sales_zero_valuation=grant):
            result = v1.push(event)
        self.assertEqual(result["state"], "Pending")
        self.assertIn("Replenish", result["reason"])
        self.assertEqual(frappe.db.count("Sales Invoice"), 0)
        self.assertEqual(frappe.db.count("Payment Entry"), 0)

    def test_missing_cost_requires_review_without_exact_grant(self):
        event, grant = self.uncosted_sale()
        event["payload"]["lines"][0]["allow_zero_valuation_rate"] = 1
        self.assertRaises(frappe.ValidationError, v1.push, event)
        del event["payload"]["lines"][0]["allow_zero_valuation_rate"]
        for invalid in (
            None,
            dict(grant, expires=int(time()) - 1),
            dict(grant, expires="never"),
            dict(grant, fingerprint="x"),
            dict(grant, sku=self.sku),
            dict(grant, agent=pilot.MANAGER_USER),
            dict(grant, warehouse="Other"),
            dict(grant, company="Other"),
        ):
            with patch.dict(frappe.conf, field_sales_zero_valuation=invalid):
                frappe.db.savepoint("uncosted")
                blocked = v1.push(event)
                self.assertEqual(blocked["state"], "Pending")
                self.assertIn("Replenish", blocked["reason"])
                self.assertEqual(v1.push(event), blocked)
                self.assertFalse(frappe.db.exists("Mobile Sync Transaction", event["id"]))
                self.assertEqual(frappe.db.count("Sales Invoice"), 0)
                self.assertEqual(frappe.db.count("Payment Entry"), 0)
                frappe.db.rollback(save_point="uncosted")

    def test_stock_block_rolls_back_and_policy_caps_are_authoritative(self):
        with patch.dict(
            frappe.conf,
            field_sales_mobile=dict(
                negativeStock=True,
                discountLimits={self.sku: 500},
                freeLimits={self.sku: 1},
            ),
        ):
            from erpnext.stock.stock_ledger import is_negative_stock_allowed

            frappe.clear_document_cache("Item", self.sku)
            self.assertFalse(is_negative_stock_allowed(item_code=self.sku))
            event = self.event("sale", self.sale(51))
            recovery.backup_pending(event)
            blocked = v1.push(event)
            self.assertEqual(blocked["state"], "Pending")
            self.assertIn("Replenish", blocked["reason"])
            self.assertEqual(v1.push(event), blocked)
            self.assertFalse(frappe.db.exists("Mobile Sync Transaction", event["id"]))
            self.assertEqual(frappe.db.count("Payment Entry"), 0)
            data = v1.bootstrap(self.device, "2")
            item = next(i for i in data["products"] if i["sku"] == self.sku)
            self.assertEqual(item["maxDiscountBps"], 500)
            self.assertEqual(item["freeLimit"], 1)
            sale = self.sale(2)
            sale["lines"][0]["freeIssue"] = True
            self.rejected(self.event("sale", sale | dict(cash=0, total=0)))
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], 50)
        self.assertEqual(frappe.db.count("Sales Invoice"), 0)

    def test_default_tax_is_posted_once_without_erp_autofill(self):
        frappe.set_user("Administrator")
        self.assertFalse(
            frappe.get_single_value(
                "Accounts Settings", "add_taxes_from_taxes_and_charges_template"
            )
        )
        account = insert(
            "Account",
            account_name="Training sales tax",
            account_type="Tax",
            parent_account="Duties and Taxes - NCH",
            company=pilot.COMPANY,
        )
        insert(
            "Sales Taxes and Charges Template",
            title="Training sales tax",
            company=pilot.COMPANY,
            is_default=1,
            taxes=[
                dict(
                    charge_type="On Net Total",
                    account_head=account.name,
                    description="Training 10 percent",
                    rate=10,
                )
            ],
        )
        frappe.set_user(pilot.REP_USER)
        self.assertEqual(catalog.sales_tax(pilot.COMPANY), 1000)
        sale = self.sale(2)
        sale["lines"][0].update(discountAmount=3, taxBps=1000)
        net = (self.rate - 3) * 2
        tax = (net + 5) // 10
        sale["total"] = sale["cash"] = net + tax
        _, order = self.send("order", self.order(sale))
        _, invoice = self.send("sale", sale)
        for dt, name in (("Sales Order", order), ("Sales Invoice", invoice)):
            doc = frappe.get_doc(dt, name)
            self.assertEqual(doc.docstatus, 1)
            self.assertEqual([row.account_head for row in doc.taxes], [account.name])
            self.assertEqual(cents(doc.total_taxes_and_charges), tax)
            self.assertEqual(cents(doc.grand_total), sale["total"])

    def test_online_without_individual_credit_limit(self):
        frappe.set_user("Administrator")
        buyer = frappe.get_doc("Customer", self.customer)
        buyer.set("credit_limits", [])
        buyer.save()
        frappe.set_user(pilot.REP_USER)
        sale = self.sale(2)
        self.send("order", self.order(sale))
        self.send("sale", sale)
        self.assertFalse(frappe.db.exists("Field Approval", dict(kind="overdue")))

    def test_online_exposure_and_term(self):
        frappe.set_user("Administrator")
        buyer = frappe.get_doc("Customer", self.customer)
        buyer.credit_limits[0].credit_limit = 100
        buyer.save()
        frappe.set_user(pilot.REP_USER)
        _, name = self.send("sale", self.sale(2))
        invoice = frappe.get_doc("Sales Invoice", name)
        self.assertEqual(invoice.docstatus, 1)
        self.assertEqual(getdate(invoice.due_date), getdate(add_days(today(), 30)))
        self.assertEqual(cents(invoice.outstanding_amount), self.rate)
        self.assertEqual(
            self.exposure()[0]["credit"],
            dict(
                outstanding=0,
                limit=10000,
                total=2 * self.rate,
                projected=self.rate,
                exposure=self.rate,
                excess=self.rate - 10000,
            ),
        )
        self.assertEqual(frappe.db.count("Payment Entry"), 1)

    def offline_event(self, kind, payload):
        event = self.event(kind, payload | dict(offline=True))
        event.update(
            offline=True, offlinePermit=v1.register(self.device)["offlinePermit"]
        )
        recovery.backup_pending(event)
        return event

    def test_shared_customer_serialises_competing_offline_credit(self):
        limit = catalog.credit(pilot.COMPANY, [self.customer])[self.customer]
        qty = limit // (2 * self.rate) + 1
        self.assertLessEqual(qty * self.rate, limit)
        self.assertLessEqual(2 * qty, self.stock[self.sku])
        with patch.dict(frappe.conf, field_sales_mobile=dict(offlineCreditLimit=limit)):
            # Both outbox entries saw the same headroom before either reached ERP.
            first, second = [
                self.offline_event("sale", self.sale(qty) | dict(cash=0))
                for _ in range(2)
            ]
            # A separate reader can still see the old balance but cannot acquire
            # this customer's posting lock until the first sale is settled.
            with self.primary_connection(), self.secondary_connection():
                frappe.set_user(pilot.REP_USER)
                self.assertEqual(
                    catalog.balances(pilot.COMPANY, [self.customer])[self.customer], 0
                )
                self.assertEqual(
                    frappe.db.get_value("Customer", self.customer), self.customer
                )
                with self.primary_connection():
                    receipt = v1.push(first)
                self.assertIsNone(
                    frappe.db.get_value(
                        "Customer", self.customer, for_update=True, skip_locked=True
                    )
                )
                self.assertEqual(
                    catalog.balances(pilot.COMPANY, [self.customer])[self.customer], 0
                )
            # Keep the fixture rollback-only. Replay the contender on the writer
            # connection and prove both credit reads bypass a stale snapshot.
            with patch.object(
                frappe.local.db, "get_values", wraps=frappe.db.get_values
            ) as reads:
                blocked = v1.push(second)
            locked = {
                call.args[0]
                for call in reads.call_args_list
                if call.args and call.kwargs.get("for_update")
            }
            self.assertTrue({"Customer Credit Limit", "Sales Invoice"} <= locked)
            self.assertEqual(blocked["state"], "Pending")
            self.assertIn("Offline credit exceeded", blocked["reason"])
            self.assertEqual(v1.push(first), receipt)
            self.assertEqual(v1.push(second), blocked)
            self.assertEqual(frappe.db.count("Sales Invoice"), 1)
            self.assertEqual(
                catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku] - qty
            )
            self.assertEqual(
                catalog.locked_credit(pilot.COMPANY, self.customer),
                (limit, qty * self.rate, False),
            )

    def test_offline_pre_order_rechecks_credit_and_preserves_legacy_upload(self):
        limit = catalog.credit(pilot.COMPANY, [self.customer])[self.customer]
        qty = limit // (2 * self.rate) + 1
        options = dict(offlineCreditLimit=limit, specialOrders=True)
        with patch.dict(frappe.conf, field_sales_mobile=options):
            legacy = self.offline_event("order", self.order(self.sale(1), special=True))
            self.rejected(legacy)
            backup = frappe.get_doc(recovery.UPLOAD, legacy["id"])
            self.assertEqual(backup.state, "Saved")
            self.assertTrue(backup.sealed_event)
            self.assertFalse(backup.review)
            self.assertFalse(frappe.db.exists("Field Approval", dict(kind="special_order")))
            event = self.offline_event("order", self.order(self.sale(qty)))
            receipt = v1.push(event)
            self.assertEqual(v1.push(event), receipt)
            self.assertEqual(frappe.db.count("Sales Order"), 1)
            self.assertEqual(frappe.db.count("Sales Invoice"), 0)
            self.assertEqual(frappe.db.count("Payment Entry"), 0)
            self.assertEqual(
                catalog.inventory(pilot.WAREHOUSE, physical=True)[self.sku], self.stock[self.sku]
            )
            self.assertEqual(
                catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku] - qty
            )
            self.send("sale", self.sale(qty) | dict(cash=0))
            blocked = v1.push(self.offline_event("order", self.order(self.sale(qty))))
            self.assertEqual(blocked["state"], "Pending")
            self.assertIn("Offline credit exceeded", blocked["reason"])
            self.assertEqual(frappe.db.count("Sales Order"), 1)

    def test_legacy_upload_conflict_cannot_authorise_submission(self):
        for state in ("Rejected", "Approved"):
            event = self.event("order", self.order(self.sale(1), special=True))
            recovery.backup_pending(event, conflict=True)
            pending = v1.push(event)
            self.assertEqual(pending["state"], "Pending")
            self.decision(pending["conflict"], state, "Review original")
            if state == "Rejected":
                self.assertEqual(v1.push(event), pending | dict(state="Rejected"))
            else:
                self.rejected(event)
            self.assertEqual(frappe.db.get_value(recovery.UPLOAD, event["id"], "state"), state)
            self.assertFalse(frappe.db.exists("Mobile Sync Transaction", event["id"]))
        self.assertFalse(frappe.db.count("Sales Order"))
        self.send("order", self.order(self.sale(1)))
        self.assertEqual(frappe.db.count("Sales Order"), 1)

    def test_dashboard_order_flag_is_optional_and_finance_scoped(self):
        from newsis_field_sales.install import ACCOUNTS, STOCK

        normal, _ = self.send("order", self.order(self.sale(1)))
        review, _ = self.send(
            "order",
            self.order(self.sale(1), review="cancel_order", lines=[], total=0, targetId=normal),
        )
        invoice, _ = self.send("sale", self.sale(1))
        with patch.dict(frappe.conf, field_sales_mobile=dict(submitOrders=False)):
            legacy, _ = self.send("order", self.order(self.sale(1)))
            unknown, _ = self.send("order", self.order(self.sale(1)))
        self.assertRaises(frappe.PermissionError, v1.dashboard)
        frappe.set_user("Administrator")
        for key, details in (
            (legacy, {"special": True}),
            (unknown, {}),
            (invoice, {"special": True}),
        ):
            frappe.db.set_value("Mobile Sync Transaction", key, "details", frappe.as_json(details))
        accounts, stock = [
            insert(
                "User",
                email=f"dashboard-{label}@example.com",
                first_name=label,
                enabled=1,
                send_welcome_email=0,
                roles=[dict(role=role)],
            ).name
            for label, role in (("Accounts", ACCOUNTS), ("Warehouse", STOCK))
        ]
        frappe.set_user(stock)
        self.assertEqual(v1.dashboard()["transactions"], [])
        for user in (accounts, pilot.MANAGER_USER):
            frappe.set_user(user)
            rows = {row["id"]: row for row in v1.dashboard()["transactions"]}
            self.assertIs(rows[normal]["special"], False)
            self.assertIs(rows[legacy]["special"], True)
            for key in (review, invoice, unknown):
                self.assertNotIn("special", rows[key])
            for row in rows.values():
                self.assertFalse({"details", "order_details"}.intersection(row))
        for raw in (
            '{"special": "false"}',
            '{"special": 1}',
            "[]",
            "invalid",
            '{"review":"discount","special":false}',
        ):
            self.assertEqual(v1._order_flag(raw), {})

    def test_invoice_coverage_does_not_change_order_terms(self):
        with patch.dict(frappe.conf, field_sales_mobile=dict(creditSales=False)):
            for cash in (0, self.rate - 1):
                self.rejected(self.event("sale", self.sale(1) | dict(cash=cash)), FieldConflict)
            self.rejected(self.event("order", self.order(self.sale(self.stock[self.sku] + 1))), FieldConflict)
            self.send("order", self.order(self.sale(1)))
            self.assertEqual(frappe.db.count("Sales Invoice"), 0)
            self.send("sale", self.sale(1))
            self.assertEqual(frappe.db.count("Sales Invoice"), 1)

    def test_overdue_cash_and_single_use_exception(self):
        frappe.set_user("Administrator")
        yesterday = add_days(today(), -1)
        pilot.submit(
            "Sales Invoice",
            customer=self.customer,
            company=pilot.COMPANY,
            posting_date=yesterday,
            due_date=yesterday,
            set_posting_time=1,
            currency="LKR",
            selling_price_list="RETAIL",
            items=[
                dict(
                    item_code=self.sku,
                    qty=1,
                    rate=self.rate / 100,
                    warehouse=pilot.WAREHOUSE,
                )
            ],
        )
        frappe.set_user(pilot.REP_USER)
        sale = self.sale(2)
        self.send("sale", sale)
        self.send("order", self.order(sale))
        self.send("sale", self.sale(1))
        key, ref = self.send("order", self.order(sale, review="overdue"))
        self.assertEqual(key, ref)
        self.assertRaises(
            frappe.PermissionError, approvals.decide_request, key, "Approved"
        )
        self.decision(key)
        self.rejected(self.event("sale", self.sale(3) | dict(creditApproval=key)))
        self.send("sale", self.sale(2) | dict(creditApproval=key))
        self.rejected(self.event("sale", self.sale(2) | dict(creditApproval=key)))
        customer = next(
            c
            for c in v1.bootstrap(self.device, "2")["customers"]
            if c["id"] == self.customer
        )
        self.assertTrue(customer["overdue"])
        self.assertTrue(customer["saleReviews"][0]["consumed"])

    def test_direct_rep_discounts_and_queued_legacy_quote(self):
        frappe.set_user("Administrator")
        settings = frappe.get_single("Field Sales Settings")
        settings.max_discount_bps = 0
        settings.save()
        frappe.set_user(pilot.REP_USER)
        data = v1.bootstrap(self.device, "2")
        self.assertEqual(next(i for i in data["products"] if i["sku"] == self.sku)["maxDiscountBps"], 10000)
        sale = self.sale(1)
        sale["lines"][0]["discountBps"] = 1000
        amount = self.rate - (self.rate * 1000 + 5000) // 10000
        sale.update(total=amount, cash=amount)
        # Replay an old offline request as a recoverable quote, never as a sale.
        key, ref = self.send("order", self.order(sale, review="discount"))
        self.assertEqual(key, ref)
        self.assertFalse(frappe.db.exists("Field Approval", key))
        self.assertEqual(frappe.db.count("Sales Invoice"), 0)
        self.assertEqual(frappe.db.count("Sales Order"), 0)
        shop = next(c for c in v1.bootstrap(self.device, "2")["customers"] if c["id"] == self.customer)
        self.assertIn(dict(id=key, kind="discount", status="Ready"), shop["saleReviews"])
        _, name = self.send("sale", sale)
        invoice = frappe.get_doc("Sales Invoice", name)
        self.assertEqual(invoice.docstatus, 1)
        self.assertEqual(cents(invoice.grand_total), amount)
        self.assertEqual(frappe.db.count("Sales Invoice"), 1)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], 49)
        order = self.sale(1)
        order["lines"][0]["discountAmount"] = 1250
        order.update(total=self.rate - 1250)
        _, name = self.send("order", self.order(order))
        self.assertEqual(cents(frappe.get_doc("Sales Order", name).grand_total), self.rate - 1250)
        self.assertEqual(frappe.db.count("Sales Order"), 1)
        self.assertFalse(frappe.db.exists("Field Approval", dict(kind="discount")))

    def test_website_parents_are_hidden_but_their_stock_items_stay(self):
        # The disposable site does not have the commerce app's Item custom field.
        meta = frappe.get_meta("Item")
        original_has = meta.has_field
        original_get = frappe.get_all

        def with_templates(doctype, *args, **kwargs):
            fields = kwargs.get("fields", [])
            if doctype != "Item" or "custom_qts_handle" not in fields:
                return original_get(doctype, *args, **kwargs)
            kwargs["fields"] = [key for key in fields if key != "custom_qts_handle"]
            items = original_get(doctype, *args, **kwargs)
            item = next(i for i in items if i.name == self.sku)
            item.variant_of = "WEB-PARENT"
            items.append(frappe._dict(dict(item), name="WEB-PARENT", has_variants=1, custom_qts_handle="handle"))
            items.append(frappe._dict(dict(item), name="ERP-PARENT", has_variants=1, custom_qts_handle=""))
            return items

        def has_field(key):
            return key == "custom_qts_handle" or original_has(key)

        with patch.object(meta, "has_field", has_field), patch.object(frappe, "get_all", with_templates):
            data = v1.bootstrap(self.device, "2")
            rows = {row["sku"]: row for row in data["products"]}
            self.assertNotIn("WEB-PARENT", rows)
            self.assertTrue(rows["ERP-PARENT"]["catalogOnly"])
            self.assertFalse(rows[self.sku]["catalogOnly"])
            self.assertEqual(rows[self.sku]["stock"], 50)
            self.send("sale", self.sale(1))
            self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], 49)

    def test_discount_exception_binds_exact_lines(self):
        with patch.dict(
            frappe.conf, field_sales_mobile=dict(discountLimits={self.sku: 100})
        ):
            sale = self.sale(1)
            sale["lines"][0]["discountAmount"] = self.rate // 10
            sale.update(cash=0, total=self.rate - self.rate // 10)
            self.rejected(self.event("sale", sale))
            key, ref = self.send("order", self.order(sale, review="discount"))
            self.assertEqual(key, ref)
            self.rejected(self.event("sale", sale | dict(discountApproval=key)))
            self.decision(key)
            self.send("sale", sale | dict(discountApproval=key))
            grant = frappe.get_doc("Mobile Sync Transaction", key)
            self.assertTrue(json.loads(grant.details)["consumedBy"])
            self.assertEqual(frappe.db.count("Sales Invoice"), 1)

    def test_legacy_reject_only_and_pre_order_fulfil_and_cancel(self):
        # Simulate a pre-upgrade draft and its existing approval without opening intake.
        with patch.dict(frappe.conf, field_sales_mobile=dict(submitOrders=False)):
            event = self.event("order", self.order(self.sale(2)))
            first = v1.push(event)["reference"]
        key = event["id"]
        event["payload"]["special"] = True
        canonical = json.dumps(event, sort_keys=True, separators=(",", ":"))
        tx = frappe.get_doc("Mobile Sync Transaction", key)
        sales_approval.audit(tx, special=True)
        tx.digest = hashlib.sha256(canonical.encode()).hexdigest()
        tx.save(ignore_permissions=True)
        insert(
            "Field Approval", request_id=key, kind="special_order", subject=first,
            reason="Historic draft", requester=pilot.REP_USER, state="Pending",
            data=frappe.as_json(dict(customer=self.customer)), history="[]",
        )
        self.assertEqual(v1.push(event), {"reference": first})
        self.assertRaises(frappe.ValidationError, self.decision, key)
        self.assertRaises(frappe.ValidationError, self.decision, key, "Rejected", "")
        self.decision(key, "Rejected", "Reduce quantity")
        frappe.set_user("Administrator")
        with self.assertRaisesRegex(frappe.ValidationError, "legacy draft"):
            frappe.get_doc("Sales Order", first).submit()
        frappe.set_user(pilot.REP_USER)
        self.rejected(self.event("order", self.order(self.sale(1), special=True, replaces=key)))
        second, number = self.send("order", self.order(self.sale(1)))
        self.assertEqual(frappe.db.get_value("Sales Order", first, "docstatus"), 0)
        self.assertEqual(frappe.db.get_value("Sales Order", number, "docstatus"), 1)
        self.assertEqual(frappe.db.count("Sales Order"), 2)
        result = v1.bootstrap(self.device, "2")
        vehicle = next(item for item in result["products"] if item["sku"] == self.sku)
        self.assertEqual(vehicle["stock"], 50)
        buyer = next(c for c in result["customers"] if c["id"] == self.customer)
        reviews = {r["id"]: r for r in buyer["saleReviews"]}
        self.assertEqual(reviews[key]["resolution"], "Reduce quantity")
        self.assertEqual(reviews[key]["kind"], "special_order")
        self.assertEqual(reviews[key]["docstatus"], 0)
        self.assertEqual(reviews[second]["docstatus"], 1)
        self.assertEqual(reviews[second]["orderDate"], today())
        self.assertEqual(reviews[second]["delivered"], 0)
        self.assertEqual(reviews[second]["billed"], 0)
        request, _ = self.send(
            "order",
            self.order(
                self.sale(1), review="cancel_order", lines=[], total=0, targetId=second
            ),
        )
        self.assertEqual(self.decision(request), number)
        self.assertEqual(frappe.db.get_value("Sales Order", number, "docstatus"), 2)
        customers = v1.bootstrap(self.device, "2")["customers"]
        buyer = next(c for c in customers if c["id"] == self.customer)
        cancelled = next(r for r in buyer["saleReviews"] if r["id"] == second)
        self.assertEqual(cancelled["docstatus"], 2)

    def test_nonstock_cancellation_poll_is_scoped_and_independent_of_vehicle_refresh(self):
        def check():
            return v1.bootstrap(self.device, "2", route=self.data["route"], invoiceChanges="1")

        _, live = self.send("sale", self.sale(1) | dict(cash=0))
        self.assertTrue(v1.register(self.device)["invoiceChanges"])
        self.assertEqual(check()["cancelled"], [])
        frappe.set_user("Administrator")
        original = frappe.get_doc("Sales Invoice", live)
        for customer in (self.customer, frappe.db.get_value(
            "Customer", {"customer_name": "Training Shop 3"}, "name"
        )):
            copied = frappe.copy_doc(original)
            copied.customer = customer
            copied.update_stock = 0
            copied.insert()
            copied.reload()
            copied.submit()
            copied.reload()
            copied.cancel()
            if customer == self.customer:
                cancelled = copied.name
        frappe.set_user(pilot.REP_USER)
        with patch.object(catalog, "inventory", side_effect=AssertionError("stock unavailable")):
            for _ in range(2):
                self.assertEqual(check(), dict(
                    route=self.data["route"], user=pilot.REP_USER, warehouse=pilot.WAREHOUSE,
                    cancelled=[dict(reference=cancelled, customerId=self.customer)],
                ))
        self.assertRaises(frappe.ValidationError, v1.bootstrap, self.device, "2",
                          route="Unassigned Route", invoiceChanges="1")
        self.assertRaises(frappe.PermissionError, v1.bootstrap, route.key(), "2", invoiceChanges="1")
        with patch.object(v1, "_can_post", return_value=False):
            self.assertRaises(frappe.PermissionError, v1.bootstrap, self.device, "2",
                              browse="1", invoiceChanges="1")
        self.assertEqual(catalog.balances(pilot.COMPANY, [self.customer])[self.customer], self.rate)

    def test_lost_receipt_and_late_backup_after_external_invoice_cancellation(self):
        event = self.event("sale", self.sale(1) | dict(cash=0))
        original = v1.push(event)
        frappe.set_user("Administrator")
        frappe.get_doc("Sales Invoice", original["reference"]).cancel()
        frappe.set_user(pilot.REP_USER)
        self.assertEqual(recovery.backup_pending(event, conflict=True)["state"], "Recorded")
        # Replay restores the receipt, never a new invoice. A separate cancellation
        # poll must still retire the local projection without touching stock.
        with patch.object(catalog, "inventory", side_effect=AssertionError("stock unavailable")):
            for _ in range(2):
                self.assertEqual(v1.push(event), original)
                changes = v1.bootstrap(self.device, "2", route=self.data["route"], invoiceChanges="1")
                self.assertIn(dict(reference=original["reference"], customerId=self.customer), changes["cancelled"])
        self.assertEqual(frappe.db.count("Sales Invoice"), 1)
        self.assertEqual(frappe.db.count("Payment Entry"), 0)
        self.assertEqual(catalog.balances(pilot.COMPANY, [self.customer])[self.customer], 0)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku])

    def test_invoice_cancellation_reverses_stock_once(self):
        event, invoice = self.send("sale", self.sale(1) | dict(cash=0))
        p = self.order(
            self.sale(1), review="cancel_invoice", targetId=event, lines=[], total=0
        )
        key, _ = self.send("order", p)
        self.rejected(self.event("order", p))
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], 49)
        self.assertEqual(self.decision(key), invoice)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], 50)
        self.assertEqual(frappe.db.get_value("Sales Invoice", invoice, "docstatus"), 2)
        self.assertEqual(v1.bootstrap(self.device, "2")["policy"]["returnStock"]["cancelledSales"], [event])

    def test_external_cash_cancellation_refresh_and_handover(self):
        event = self.event("sale", self.sale(2) | dict(cash=self.rate * 2))
        recovery.backup_pending(event)
        invoice = v1.push(event)["reference"]
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], 48)
        frappe.set_user("Administrator")
        payment = frappe.db.get_value(
            "Payment Entry Reference", dict(reference_name=invoice), "parent"
        )
        frappe.get_doc("Payment Entry", payment).cancel()
        frappe.set_user(pilot.REP_USER)
        self.assertEqual(v1.bootstrap(self.device, "2")["policy"]["returnStock"]["changes"], [])
        frappe.set_user("Administrator")
        frappe.get_doc("Sales Invoice", invoice).cancel()
        frappe.set_user(pilot.REP_USER)
        for _ in range(2):
            data = v1.bootstrap(self.device, "2")
            self.assertEqual(data["policy"]["returnStock"], dict(
                sessionId=self.session_id, changes=[dict(sku=self.sku, qty=2)],
                cancelledSales=[event["id"]],
                transferRevision=v1.register(self.device)["transferRevision"],
            ))
            self.assertEqual(next(p["stock"] for p in data["products"] if p["sku"] == self.sku), 50)
        self.assertEqual(v1.push(event)["reference"], invoice)
        self.assertEqual(frappe.db.count("Sales Invoice"), 1)
        _, settlement = self.send("checkout", dict(cash=0, **route.evidence()))
        self.assertEqual(frappe.db.get_value("Field Sales Settlement", settlement, "expected"), 0)

    def test_cancellation_waits_for_both_deposited_cheque_and_transfer(self):
        route.approve_training_bank()
        event, invoice = self.send("sale", self.sale(2) | dict(cash=0))
        key, _ = self.send(
            "order",
            self.order(
                self.sale(2), review="cancel_invoice", targetId=event, lines=[], total=0
            ),
        )
        receipt = dict(
            customerId=self.customer,
            amount=self.rate,
            bank="Training Bank",
            allocations=[dict(invoiceId=event, amount=self.rate)],
            photo=route.evidence()["photo"],
        )
        bank, _ = self.send("payment", receipt | dict(method="Bank"))
        with self.assertRaisesRegex(frappe.ValidationError, "Finance must resolve"):
            self.decision(key)
        cheque, _ = self.send(
            "payment",
            receipt
            | dict(
                method="Cheque",
                chequeDate=today(),
                chequeNo="HOLD-1",
                branch="Sample",
                backPhoto=route.evidence()["photo"],
            ),
        )
        frappe.set_user(pilot.MANAGER_USER)
        v1.verify_collection(bank, "Cancelled")
        v1.verify_collection(cheque, "Pending deposit")
        v1.verify_collection(cheque, "Deposited")
        with self.assertRaisesRegex(frappe.ValidationError, "Finance must resolve"):
            self.decision(key)
        self.assertEqual(frappe.db.get_value("Sales Invoice", invoice, "docstatus"), 1)
        self.assertEqual(frappe.db.get_value("Field Approval", key, "state"), "Pending")
        frappe.set_user(pilot.MANAGER_USER)
        v1.verify_collection(cheque, "Bounced")
        self.assertEqual(self.decision(key), invoice)
        self.assertEqual(frappe.db.get_value("Sales Invoice", invoice, "docstatus"), 2)
