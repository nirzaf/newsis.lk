"""Q77–Q86 exercising submitted vouchers on the guarded, disposable training site."""

import json
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from newsis_field_sales import approvals, catalog, pilot, recovery, returns
from newsis_field_sales.access import cents, insert, scope
from newsis_field_sales.api import v1
from newsis_field_sales.install import ACCOUNTS, MANAGER, STOCK
from newsis_field_sales.tests import test_route as route


def inspect_return(key, decision="Approved"):
    frappe.set_user(pilot.MANAGER_USER)
    try:
        reason = "Inspected" if decision == "Approved" else "Wrong product"
        response = approvals.decide_request(key, decision, reason)
        assert response == approvals.decide_request(key, decision, reason)
        assert response["state"] == decision
        return response["result"]
    finally:
        frappe.set_user(pilot.REP_USER)


class TestFieldReturns(IntegrationTestCase):
    tearDown = route.TestRoute.tearDown
    event = route.TestRoute.event
    send = route.TestRoute.send
    rejected = route.TestRoute.rejected
    sale = route.TestRoute.sale

    def setUp(self):
        route.TestRoute.setUp(self)
        self.send("checkin", dict(stock=self.stock, **route.evidence()))
        self.ctx = scope(self.device)
        self.payload = dict(sku=self.sku, qty=1, reason="Incorrect item", damaged=False)

    def balances(self):
        return returns.snapshot(self.ctx, [self.customer])

    def assert_return_stock(self, qty):
        expected = [dict(sku=self.sku, qty=qty)] if qty else []
        self.assertEqual(
            v1.bootstrap(self.device, "2")["policy"]["returnStock"],
            dict(sessionId=self.session_id, changes=expected),
        )

    def test_open_shift_native_material_transfers(self):
        sku = "TRAIN-004"
        depot = "FINISHED GOODS STORES - NCH"
        van = pilot.WAREHOUSE

        def move(source, target, qty):
            frappe.set_user("Administrator")
            try:
                return frappe.get_doc(
                    doctype="Stock Entry",
                    company=pilot.COMPANY,
                    stock_entry_type="Material Transfer" if source else "Material Receipt",
                    items=[dict(item_code=sku, qty=qty, basic_rate=100,
                                s_warehouse=source, t_warehouse=target)],
                ).insert()
            finally:
                frappe.set_user(pilot.REP_USER)

        def post(doc, cancel=False):
            frappe.set_user("Administrator")
            try:
                if cancel:
                    doc.cancel()
                else:
                    doc.submit()
            finally:
                frappe.set_user(pilot.REP_USER)

        def verify(balance, before=None):
            data = v1.bootstrap(self.device, "2")
            self.assertEqual(next(p["stock"] for p in data["products"] if p["sku"] == sku), balance)
            stock = data["policy"]["returnStock"]
            self.assertEqual(stock["changes"], [dict(sku=sku, qty=balance)] if balance else [])
            grant = v1.register(self.device)
            self.assertEqual(grant["pendingIds"], [pending["id"]])
            self.assertEqual(grant["approvedIds"], [pending["id"]])
            hint = grant["transferRevision"]
            self.assertEqual(hint, stock.get("transferRevision", ""))
            if before is None:
                self.assertEqual(hint, "")
            else:
                self.assertTrue(hint)
                last, = stock["transfers"]
                self.assertEqual((last["sku"], last["before"], last["after"]), (sku, before, balance))
            return hint

        # A replacement phone must still receive the exact approved recovery ID,
        # whether or not the active shift also has a material transfer.
        pending = self.event("sale", self.sale(1))
        review = recovery.backup_pending(pending, conflict=True)["review"]
        replacement = route.key()
        self.assertEqual(v1.register(replacement)["status"], "Pending")
        frappe.set_user(pilot.MANAGER_USER)
        approvals.decide_request(review, "Approved")
        request = frappe.db.get_value(
            "Field Approval", dict(kind="device_replacement", subject=replacement), "name"
        )
        approvals.decide_request(request, "Approved")
        frappe.set_user(pilot.REP_USER)
        self.device = replacement

        post(move(None, depot, 12))
        load = move(depot, van, 12)
        verify(0)  # Draft and other warehouse ignored
        post(load)
        revision = verify(12, 0)
        self.assertEqual(verify(12, 0), revision)
        unload = move(van, depot, 4)
        post(unload)
        self.assertNotEqual(verify(8, 12), revision)
        post(unload, cancel=True)
        self.assertEqual(verify(12, 0), revision)
        post(load, cancel=True)
        verify(0)

    def test_vehicle_stock_is_cumulative_only_after_inspection(self):
        sale, _ = self.send("sale", dict(self.sale(3), cash=3 * self.rate))
        p = dict(self.payload, invoiceId=sale)
        _, rejected = self.send("return", p)
        self.assert_return_stock(0)
        inspect_return(rejected, "Rejected")
        self.assert_return_stock(0)
        _, first = self.send("return", p)
        _, second = self.send("return", dict(p, qty=2))
        inspect_return(first)
        self.assert_return_stock(1)
        inspect_return(second)
        self.assert_return_stock(3)
        self.assert_return_stock(3)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku])

    def test_previous_shift_cancellation_restores_one_unit_only_in_the_reversal_shift(self):
        event, bill = self.send("sale", dict(self.sale(1), cash=0))
        self.send("checkout", dict(cash=0, **route.evidence()))

        def open_next():
            self.session_id = route.key()
            self.send("checkin", dict(stock=catalog.inventory(pilot.WAREHOUSE, physical=True), **route.evidence()))
            self.assert_return_stock(0)
            self.assertEqual(v1.register(self.device)["transferRevision"], "")

        open_next()
        frappe.set_user("Administrator")
        frappe.get_doc("Sales Invoice", bill).cancel()
        frappe.set_user(pilot.REP_USER)
        revision = v1.register(self.device)["transferRevision"]
        self.assertTrue(revision)
        for _ in range(2):
            data = v1.bootstrap(self.device, "2")
            self.assertEqual(data["policy"]["returnStock"], dict(
                sessionId=self.session_id, changes=[dict(sku=self.sku, qty=1)],
                cancelledSales=[event], transferRevision=revision,
            ))
            self.assertEqual(next(p["stock"] for p in data["products"] if p["sku"] == self.sku), self.stock[self.sku])
        self.assertEqual(returns.reversed_sales(self.ctx, self.session_id), [])
        _, settlement = self.send("checkout", dict(cash=0, **route.evidence()))
        self.assertEqual(frappe.db.get_value("Field Sales Settlement", settlement, "expected"), 0)
        open_next()

    def test_vehicle_stock_counts_both_sides_of_exchanges(self):
        sale, _ = self.send("sale", dict(self.sale(3), cash=3 * self.rate))
        p = dict(self.payload, invoiceId=sale, resolution="replacement")
        _, good = self.send("return", p)
        inspect_return(good)
        self.assert_return_stock(0)
        _, expired = self.send(
            "return", dict(p, category="Expiry", condition="Expired", damaged=True, resolution="credit")
        )
        inspect_return(expired)
        self.assert_return_stock(0)
        _, damaged = self.send("return", dict(p, category="Damage", damaged=True))
        inspect_return(damaged)
        self.assert_return_stock(-1)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku] - 4)

    def test_vehicle_stock_ignores_cancelled_credit_note(self):
        _, ref = self.send("return", dict(self.payload, invoiceId="", customerId=self.customer))
        note = inspect_return(ref)
        self.assert_return_stock(1)
        # Simulate a native back-office cancellation, including ERP stock reversal.
        frappe.set_user("Administrator")
        frappe.get_doc("Sales Invoice", note).cancel()
        frappe.set_user(pilot.REP_USER)
        self.assert_return_stock(0)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku])

    def test_cancelling_previous_shift_credit_note_removes_only_the_returned_units(self):
        _, request = self.send("return", dict(self.payload, invoiceId="", customerId=self.customer))
        note = inspect_return(request)
        self.assert_return_stock(1)
        self.send("checkout", dict(cash=0, **route.evidence()))
        self.session_id = route.key()
        opening = catalog.inventory(pilot.WAREHOUSE, physical=True)
        self.send("checkin", dict(stock=opening, **route.evidence()))
        self.assert_return_stock(0)
        frappe.set_user("Administrator")
        frappe.get_doc("Sales Invoice", note).cancel()
        frappe.set_user(pilot.REP_USER)
        legs = frappe.get_all("Stock Ledger Entry", filters=dict(voucher_no=note), pluck="actual_qty")
        self.assertEqual(sorted(legs), [-1, 1])
        self.assertFalse(frappe.db.count("GL Entry", dict(voucher_no=note, is_cancelled=0)))
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], opening[self.sku] - 1)
        revision = v1.register(self.device)["transferRevision"]
        self.assertTrue(revision)
        for _ in range(2):
            self.assertEqual(v1.bootstrap(self.device, "2")["policy"]["returnStock"], dict(
                sessionId=self.session_id, changes=[dict(sku=self.sku, qty=-1)], transferRevision=revision,
            ))
        self.assertEqual(returns.reversed_sales(self.ctx, self.session_id), [])
        self.send("checkout", dict(cash=0, **route.evidence()))
        self.session_id = route.key()
        self.send("checkin", dict(stock=self.stock, **route.evidence()))
        self.assert_return_stock(0)

    def test_vehicle_stock_is_bound_to_active_device_and_vehicle(self):
        for change in (
            dict(user=pilot.MANAGER_USER),
            dict(device=route.key()),
            dict(warehouse=self.ctx.settings.vehicle_two),
            dict(settings=frappe._dict(company="Other")),
        ):
            self.assertIsNone(returns.vehicle_movements(frappe._dict({**self.ctx, **change})))
        self.send("checkout", dict(stock={}, cash=0, **route.evidence()))
        self.assertIsNone(returns.vehicle_movements(self.ctx))

    def test_prior_route_uses_posting_shift_and_ignores_later_refund_edit(self):
        accounts = self.officer(ACCOUNTS)
        sale, _ = self.send("sale", dict(self.sale(2), cash=2 * self.rate))
        p = dict(self.payload, invoiceId=sale)
        _, early = self.send("return", dict(p, resolution="refund"))
        inspect_return(early)
        _, late = self.send("return", p)
        self.assert_return_stock(1)
        self.send("checkout", dict(stock={}, cash=2 * self.rate, **route.evidence()))

        frappe.set_user("Administrator")
        second = insert("Field Sales Route", route_name="Returns route", enabled=1).name
        shop = frappe.db.get_value("Customer", {"customer_name": "Training Shop 3"}, "name")
        insert("Field Route Stop", route=second, customer=shop, shop_name="Training Shop 3")
        options = v1.setup_options()
        v1.assign_route(
            next(iter(options["sellers"])),
            pilot.WAREHOUSE,
            self.data["route"],
            [],
            0,
            [second],
            options["assignments"][pilot.REP_USER]["revision"],
        )
        frappe.set_user(pilot.REP_USER)
        self.session_id = route.key()
        opening = catalog.inventory(pilot.WAREHOUSE, physical=True)
        self.send("checkin", dict(stock=opening, route=second, **route.evidence()))
        self.assert_return_stock(0)
        frappe.set_user(accounts)
        payout = frappe.db.get_value("Field Approval", {"subject": early, "kind": "return_disbursement"})
        approvals.decide_request(payout, "Approved")
        frappe.set_user(pilot.REP_USER)
        self.assert_return_stock(0)
        inspect_return(late)
        self.assert_return_stock(1)
        self.assertNotIn(self.customer, [r["id"] for r in v1.bootstrap(self.device, "2")["customers"]])
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], opening[self.sku] + 1)

    def test_inspection_reserves_then_releases(self):
        sale, original = self.send("sale", self.sale(2))
        request = dict(self.payload, invoiceId=sale, qty=2)
        _, ref = self.send("return", request)
        self.assertRaises(frappe.PermissionError, approvals.decide_request, ref, "Approved")
        self.assertEqual(self.balances()["pendingReturns"][0]["qty"], 2)
        self.rejected(self.event("return", request))
        self.assertEqual(frappe.db.count("Sales Invoice"), 1)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku] - 2)
        inspect_return(ref, "Rejected")
        self.assertFalse(self.balances()["pendingReturns"])
        _, second = self.send("return", request)
        note = inspect_return(second)
        self.assertEqual(frappe.db.count("Sales Return Inspection"), 1)
        self.assertEqual(frappe.db.count("Sales Invoice"), 2)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku])
        self.assertEqual(returns._due(original), 0)
        self.assertEqual(returns._due(note), -self.rate)
        self.rejected(self.event("return", request))

    def test_expired_return_and_approved_credit(self):
        sale, _ = self.send("sale", self.sale(1))
        p = dict(
            self.payload,
            invoiceId=sale,
            category="Expiry",
            condition="Expired",
            damaged=True,
        )
        self.rejected(self.event("return", dict(p, condition="Good", damaged=False)))
        _, ref = self.send("return", p)
        self.assertFalse(self.balances()["returnCredits"])
        note = inspect_return(ref)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku] - 1)
        self.assertEqual(catalog.inventory(self.ctx.settings.damaged)[self.sku], 1)
        self.assertEqual(
            self.balances()["returnCredits"],
            [dict(customerId=self.customer, note=note, amount=self.rate)],
        )
        self.assertFalse(returns.snapshot(self.ctx, [])["returnCredits"])
        _, number = self.send("sale", self.sale(2))
        invoice = frappe.get_doc("Sales Invoice", number)
        credit = dict(note=note, amount=self.rate)
        self.assertRaises(
            frappe.ValidationError,
            returns.apply_credit,
            self.ctx,
            invoice,
            dict(credit, amount=self.rate + 1),
        )
        returns.apply_credit(self.ctx, invoice, credit)
        self.assertRaises(frappe.ValidationError, returns.apply_credit, self.ctx, invoice, credit)
        self.assertFalse(self.balances()["returnCredits"])
        self.assertEqual(returns._due(number), 0)
        self.assertEqual(returns._due(note), 0)
        self.assertEqual(frappe.db.count("Journal Entry", {"docstatus": 1}), 1)

    def test_unlinked_return_needs_management(self):
        p = dict(self.payload, invoiceId="", customerId=self.customer)
        self.rejected(self.event("return", dict(p, freeIssue=True)))
        _, ref = self.send("return", p)
        self.assertEqual(frappe.db.get_value("Field Approval", ref, "kind"), "return_without_invoice")
        self.rejected(self.event("return", p))
        self.assertFalse(frappe.db.count("Sales Invoice"))
        note = frappe.get_doc("Sales Invoice", inspect_return(ref))
        self.assertTrue(note.is_return and not note.return_against)
        self.assertEqual(cents(note.grand_total), -self.rate)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku] + 1)

    def officer(self, role):
        """Provision a synthetic, single-role test identity, never post as Administrator."""
        frappe.set_user("Administrator")
        try:
            return insert(
                "User",
                email=f"returns-{role.split()[1].lower()}@example.com",
                first_name="Training officer",
                enabled=1,
                send_welcome_email=0,
                roles=[dict(role=role)],
            ).name
        finally:
            frappe.set_user(pilot.REP_USER)

    def tax_template(self):
        frappe.set_user("Administrator")
        tax = insert(
            "Account",
            account_name="Training output tax",
            account_type="Tax",
            parent_account="Duties and Taxes - NCH",
            company=self.ctx.settings.company,
        )
        template = insert(
            "Sales Taxes and Charges Template",
            title="Training output tax",
            company=self.ctx.settings.company,
            is_default=1,
            taxes=[
                dict(
                    charge_type="On Net Total",
                    account_head=tax.name,
                    rate=10,
                    description="Training 10 percent",
                )
            ],
        )
        frappe.set_user(pilot.REP_USER)
        return template

    def taxed_sale(self):
        template = self.tax_template()
        # Each piece has 0.7 of a cent of fractional tax. The two
        # one-piece returns must share the rounding cent only once.
        order = self.sale(2)
        order["lines"][0].update(discountAmount=3, taxBps=1000)
        net = (self.rate - 3) * 2
        order["total"] = order["cash"] = net + (net + 5) // 10
        sale, number = self.send("sale", order)
        original = frappe.get_doc("Sales Invoice", number)
        self.assertEqual(cents(original.grand_total), order["total"])
        self.assertEqual(cents(original.total_taxes_and_charges), order["total"] - net)
        # A later change to the default template must not reprice the return.
        frappe.set_user("Administrator")
        template.is_default = 0
        template.save()
        frappe.set_user(pilot.REP_USER)
        return sale, original

    def assert_tax_posted(self, doc, account):
        entries = frappe.get_all(
            "GL Entry",
            filters=dict(voucher_type="Sales Invoice", voucher_no=doc.name, account=account, is_cancelled=0),
            fields=["credit", "debit"],
        )
        self.assertTrue(entries)
        self.assertEqual(
            sum(cents(row.credit) - cents(row.debit) for row in entries),
            cents(doc.total_taxes_and_charges),
        )

    def test_taxable_partial_returns_use_original_tax_and_reconcile(self):
        sale, original = self.taxed_sale()
        p = dict(self.payload, invoiceId=sale)
        _, first = self.send("return", dict(p, resolution="replacement"))
        _, second = self.send("return", p)
        first_note = frappe.get_doc("Sales Invoice", inspect_return(first))
        second_note = frappe.get_doc("Sales Invoice", inspect_return(second))
        details = json.loads(frappe.db.get_value("Mobile Sync Transaction", first, "details"))
        replacement = frappe.get_doc("Sales Invoice", details["replacement"])
        gross = cents(original.grand_total)
        self.assertEqual(-cents(first_note.grand_total), (gross + 1) // 2)
        self.assertEqual(-cents(second_note.grand_total), gross // 2)
        self.assertEqual(cents(replacement.grand_total), -cents(first_note.grand_total))
        self.assertEqual(
            cents(replacement.total_taxes_and_charges), -cents(first_note.total_taxes_and_charges)
        )
        for doc in (original, first_note, second_note, replacement):
            self.assertEqual(doc.taxes[0].account_head, original.taxes[0].account_head)
            self.assert_tax_posted(doc, original.taxes[0].account_head)
        self.assertEqual(first_note.taxes[0].rate, original.taxes[0].rate)
        self.assertEqual(replacement.taxes[0].rate, original.taxes[0].rate)
        self.assertEqual(
            sum(cents(doc.total_taxes_and_charges) for doc in (original, first_note, second_note)), 0
        )
        self.assertEqual(returns._due(replacement.name), 0)
        self.assertEqual(returns._due(first_note.name), 0)
        self.assertEqual(returns._due(second_note.name), -(gross // 2))
        self.rejected(self.event("return", p))

    def test_tax_reservation_survives_out_of_order_inspection(self):
        sale, original = self.taxed_sale()
        p = dict(self.payload, invoiceId=sale)
        _, first = self.send("return", p)
        _, second = self.send("return", p)
        gross = cents(original.grand_total)
        for ref, expected in ((second, gross // 2), (first, (gross + 1) // 2)):
            approved = json.loads(frappe.db.get_value("Field Approval", ref, "data"))
            self.assertEqual(approved["gross"], expected)
            self.assertEqual(returns._due(inspect_return(ref)), -expected)
        self.assertEqual(sum(c["amount"] for c in self.balances()["returnCredits"]), gross)

    def test_unlinked_return_rechecks_default_tax_before_posting(self):
        template = self.tax_template()
        request = dict(self.payload, invoiceId="", customerId=self.customer)
        _, ref = self.send("return", request)
        expected = self.rate + (self.rate + 5) // 10
        data = json.loads(frappe.db.get_value("Field Approval", ref, "data"))
        self.assertEqual(data["gross"], expected)
        frappe.set_user("Administrator")
        template.taxes[0].rate = 15
        template.save()
        self.assertRaisesRegex(frappe.ValidationError, "Return tax changed", inspect_return, ref)
        self.assertFalse(frappe.db.count("Sales Invoice"))
        inspect_return(ref, "Rejected")
        _, resubmitted = self.send("return", request)
        note = frappe.get_doc("Sales Invoice", inspect_return(resubmitted))
        self.assertEqual(-cents(note.grand_total), self.rate + (self.rate * 15 + 50) // 100)
        self.assertEqual(note.taxes[0].account_head, template.taxes[0].account_head)

    def test_refund_only_once(self):
        inspector = self.officer(STOCK)
        accounts = self.officer(ACCOUNTS)
        sale, _ = self.send("sale", self.sale(1))
        p = dict(self.payload, invoiceId=sale, resolution="refund", category="Damage", damaged=True)
        _, ref = self.send("return", p)
        self.assertEqual(frappe.db.count("Payment Entry"), 1)
        frappe.set_user(inspector)
        note = approvals.decide_request(ref, "Approved")["result"]
        self.assertEqual(returns._due(note), -self.rate)
        self.assertEqual(frappe.db.count("Payment Entry"), 1)
        request = frappe.db.get_value("Field Approval", {"subject": ref, "kind": "return_disbursement"})
        self.assertTrue(request)
        self.assertRaises(frappe.PermissionError, approvals.decide_request, request, "Approved")
        frappe.set_user(pilot.REP_USER)
        self.assertFalse(self.balances()["returnCredits"])
        self.assertRaises(frappe.PermissionError, approvals.decide_request, request, "Approved")
        frappe.set_user(accounts)
        result = approvals.decide_request(request, "Approved")
        self.assertEqual(result, approvals.decide_request(request, "Approved"))
        payment = frappe.get_doc("Payment Entry", result["result"])
        self.assertEqual(payment.payment_type, "Pay")
        self.assertEqual(cents(payment.paid_amount), self.rate)
        self.assertEqual(returns._due(note), 0)
        self.assertEqual(frappe.db.count("Payment Entry"), 2)

    def test_taxable_refund_manager_inspection_and_accounts_settlement(self):
        manager = self.officer(MANAGER)
        accounts = self.officer(ACCOUNTS)
        sale, original = self.taxed_sale()
        _, ref = self.send("return", dict(self.payload, invoiceId=sale, resolution="refund", qty=2))
        frappe.set_user(manager)
        inspection = approvals.decide_request(ref, "Approved")
        self.assertEqual(inspection, approvals.decide_request(ref, "Approved"))
        note = inspection["result"]
        self.assertEqual(returns._due(note), -cents(original.grand_total))
        self.assert_tax_posted(frappe.get_doc("Sales Invoice", note), original.taxes[0].account_head)
        frappe.set_user(accounts)
        payouts = [r for r in approvals.approval_inbox()["rows"] if r["kind"] == "return_disbursement"]
        self.assertEqual(len(payouts), 1)
        payout = approvals.decide_request(payouts[0]["id"], "Approved")
        payment = frappe.get_doc("Payment Entry", payout["result"])
        self.assertEqual(cents(payment.paid_amount), cents(original.grand_total))
        self.assertEqual(payment.references[0].reference_name, note)
        self.assertEqual(returns._due(note), 0)

    def test_rejected_refund_neither_disburses_nor_releases_credit(self):
        accounts = self.officer(ACCOUNTS)
        sale, _ = self.send("sale", self.sale(1))
        _, ref = self.send("return", dict(self.payload, invoiceId=sale, resolution="refund"))
        note = inspect_return(ref)
        request = frappe.db.get_value("Field Approval", {"subject": ref, "kind": "return_disbursement"})
        frappe.set_user(accounts)
        self.assertRaises(frappe.ValidationError, approvals.decide_request, request, "Rejected")
        reason = "Check supporting evidence"
        decision = approvals.decide_request(request, "Rejected", reason)
        self.assertEqual(decision, approvals.decide_request(request, "Rejected", reason))
        self.assertRaises(frappe.ValidationError, approvals.decide_request, request, "Approved")
        details = json.loads(frappe.db.get_value("Mobile Sync Transaction", ref, "details"))
        self.assertEqual(details["refundState"], "Rejected")
        self.assertEqual(details["refundRejection"], reason)
        self.assertEqual(frappe.db.count("Payment Entry"), 1)
        self.assertEqual(returns._due(note), -self.rate)
        frappe.set_user(pilot.REP_USER)
        self.assertFalse(self.balances()["returnCredits"])
        credit = dict(note=note, amount=self.rate)
        self.rejected(self.event("sale", dict(self.sale(1), cash=0, returnCredit=credit)))

    def test_inspection_only_replacement_reconciles_during_shift(self):
        sale, _ = self.send("sale", self.sale(1))
        _, ref = self.send("return", dict(
            self.payload, invoiceId=sale, resolution="replacement",
            category="Incorrect item", condition="Good", warehouse=self.ctx.settings.damaged,
        ))
        inspect_return(ref)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku] - 2)
        self.assertEqual(catalog.inventory(self.ctx.settings.damaged)[self.sku], 1)
        # Only the replacement leaves the vehicle. Refreshing must not count it twice.
        self.assert_return_stock(-1)
        self.assert_return_stock(-1)

    def test_replacement_invoices_offset(self):
        sale, _ = self.send("sale", self.sale(1))
        _, ref = self.send("return", dict(self.payload, invoiceId=sale, resolution="replacement"))
        note = inspect_return(ref)
        details = json.loads(frappe.db.get_value("Mobile Sync Transaction", ref, "details"))
        self.assertEqual(returns._due(note), 0)
        self.assertEqual(returns._due(details["replacement"]), 0)
        self.assertEqual(catalog.inventory(pilot.WAREHOUSE)[self.sku], self.stock[self.sku] - 1)
        self.assertEqual(frappe.db.count("Sales Invoice"), 3)
        self.assertFalse(self.balances()["returnCredits"])

    def test_credit_at_checkout_replay_and_cross_customer(self):
        sale, _ = self.send("sale", self.sale(1))
        _, ref = self.send("return", dict(self.payload, invoiceId=sale))
        note = inspect_return(ref)
        credit = dict(note=note, amount=self.rate)
        checkout = dict(self.sale(1), cash=0, returnCredit=credit)
        second = self.data["customers"][1]["id"]
        self.assertFalse(returns.snapshot(self.ctx, [second])["returnCredits"])
        self.rejected(self.event("sale", dict(checkout, customerId=second)))
        with patch.dict(frappe.conf, field_sales_mobile=dict(creditSales=False)):
            partial = checkout | dict(returnCredit=dict(note=note, amount=self.rate - 1))
            self.rejected(self.event("sale", partial))
            _, number = self.send("sale", checkout)
        self.assertEqual(returns._due(number), 0)
        self.assertEqual(returns._due(note), 0)
        self.rejected(self.event("sale", dict(self.sale(1), cash=0, returnCredit=credit)))
        self.assertEqual(frappe.db.count("Sales Invoice"), 3)
        self.assertEqual(frappe.db.count("Journal Entry", {"docstatus": 1}), 1)

    def test_pending_bank_allocation_survives_return(self):
        sale, number = self.send("sale", self.sale(2))
        self.send(
            "payment",
            dict(
                customerId=self.customer,
                method="Bank",
                bank="Training",
                amount=self.rate,
                allocations=[dict(invoiceId=sale, amount=self.rate)],
                photo=route.evidence()["photo"],
            ),
        )
        _, ref = self.send("return", dict(self.payload, invoiceId=sale))
        note = inspect_return(ref)
        self.assertEqual(returns._due(number), self.rate)
        self.assertEqual(returns._due(note), -self.rate)

    def test_warehouse_inspector_cannot_approve_missing_invoice(self):
        sale, _ = self.send("sale", self.sale(1))
        _, linked = self.send("return", dict(self.payload, invoiceId=sale))
        _, missing = self.send("return", dict(self.payload, invoiceId="", customerId=self.customer))
        frappe.set_user(self.officer(STOCK))
        pending = [item["id"] for item in approvals.approval_inbox()["rows"]]
        self.assertIn(linked, pending)
        self.assertNotIn(missing, pending)
        self.assertRaises(frappe.PermissionError, approvals.decide_request, missing, "Approved")
        reviewed = approvals.decide_request(linked, "Approved")
        self.assertEqual(returns._due(reviewed["result"]), -self.rate)
        self.assertEqual(frappe.db.get_value("Field Approval", missing, "state"), "Pending")

    def test_market_return_7_to_9_atomic_linked_inspection(self):
        other = next(p for p in self.data["products"]
                     if p["sku"] != self.sku and p["stock"] > 0 and p["price"] > 0)
        order = self.sale(2)
        order["lines"].append(dict(sku=other["sku"], qty=1, price=other["price"], taxBps=0, discountBps=0))
        order["total"] += other["price"]
        sale, original = self.send("sale", order)
        warehouse = self.balances()["returnWarehouses"]["Expired"]
        extra = dict(sku=other["sku"], qty=1)
        request = dict(self.payload, invoiceId=sale, customerId=self.customer, category="Expiry",
                       reason="Expired", condition="Expired", damaged=True, warehouse=warehouse,
                       additionalItems=[extra])
        for change in (
            dict(warehouse=pilot.WAREHOUSE), dict(category="Other", reason="  "),
            dict(category="Other", reason="Other"), dict(category=""), dict(category="Unsold stock"),
            dict(additionalItems=[dict(extra, qty=2)]), dict(additionalItems=[extra, extra]),
            dict(customerId=self.data["customers"][1]["id"]),
        ):
            self.rejected(self.event("return", request | change))
        self.assertFalse(self.balances()["pendingReturns"])
        _, ref = self.send("return", request)
        self.assertEqual(len(self.balances()["pendingReturns"]), 2)
        self.assertEqual(self.balances()["returnHistory"][0]["status"], "Pending")
        self.assertFalse(returns.snapshot(self.ctx, [self.data["customers"][1]["id"]])["returnHistory"])
        self.rejected(self.event("return", request))
        self.assertRaises(frappe.PermissionError, approvals.decide_request, ref, "Approved")
        self.assertEqual(frappe.db.count("Sales Invoice"), 1)
        inspect_return(ref, "Rejected")
        self.assertEqual(self.balances()["returnHistory"][0]["status"], "Rejected")
        self.assertFalse(self.balances()["pendingReturns"])
        _, ref = self.send("return", request)
        note = frappe.get_doc("Sales Invoice", inspect_return(ref))
        self.assertEqual(note.return_against, original)
        self.assertEqual(cents(note.grand_total), -self.rate - other["price"])
        self.assertEqual(len(note.items), 2)
        self.assertTrue(all(i.warehouse == warehouse and i.stock_qty == -1 for i in note.items))
        self.assertEqual(frappe.db.count("Sales Return Inspection", {"credit_note": note.name}), 2)
        self.assertEqual(self.balances()["returnHistory"][0]["note"], note.name)
        self.assert_return_stock(0)
        self.rejected(self.event("return", request))
