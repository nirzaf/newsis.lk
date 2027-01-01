"""Synthetic, rollback-only ERPNext v16 acceptance."""

from uuid import uuid4

from datetime import datetime, timedelta, timezone

import frappe
from frappe.tests import IntegrationTestCase
from newsis_field_sales import confidential as c, pilot
from newsis_field_sales.install import confidential_profile

USER = "restricted-sales@example.com"
OTHER = "restricted-sales-other@example.com"
POSTER = "restricted-posting@example.com"


class TestConfidentialSales(IntegrationTestCase):
    def setUp(self):
        pilot.guard()
        self.assertEqual(frappe.local.site, "sales-test.local")
        frappe.set_user("Administrator")
        frappe.db.savepoint("restricted_case")
        self.old_config = frappe.conf.get(c.CONFIG)
        confidential_profile()
        for actor in (USER, OTHER):
            if not frappe.db.exists("User", actor):
                frappe.get_doc(
                    doctype="User",
                    email=actor,
                    first_name="Synthetic Restricted",
                    enabled=1,
                    send_welcome_email=0,
                    roles=[{"role": c.ROLE}],
                ).insert()
        if not frappe.db.exists("User", POSTER):
            frappe.get_doc(
                doctype="User",
                email=POSTER,
                first_name="Synthetic Posting",
                enabled=0,
                send_welcome_email=0,
                roles=[
                    {"role": r}
                    for r in (
                        c.POSTING_ROLE,
                        "Accounts User",
                        "Sales User",
                        "Stock User",
                    )
                ],
            ).insert()
        cfg = dict(
            expires_at=(datetime.now(timezone.utc) + timedelta(days=7)).isoformat(),
            posting_user=POSTER,
            company=pilot.COMPANY,
            warehouse=pilot.WAREHOUSE,
            price_list="RETAIL",
            customers=["Training Shop 1"],
            payment_modes={"Cash": "Cash - NCH"},
        )
        frappe.conf[c.CONFIG] = {
            USER: cfg,
            OTHER: dict(cfg, customers=["Training Shop 2"]),
        }
        frappe.set_user(USER)

    def tearDown(self):
        frappe.set_user("Administrator")
        frappe.db.rollback(save_point="restricted_case")
        frappe.conf[c.CONFIG] = self.old_config
        frappe.clear_cache()

    def invoice(self, qty=2):
        key = str(uuid4())
        r = c.save_draft(
            key,
            "Invoice",
            0,
            dict(customer="Training Shop 1", lines=[dict(sku="N045", qty=qty)]),
        )
        self.assertEqual(r["view"]["amount"], 45000 * qty)
        self.assertEqual(r["view"]["before_rounding"], 45000 * qty)
        self.assertEqual(r["view"]["rounding_adjustment"], 0)
        return key, r

    def test_native_invoice_and_receipt_exact_replay(self):
        before = frappe.db.count("Sales Invoice")
        key, draft = self.invoice()
        self.assertEqual(before, frappe.db.count("Sales Invoice"))
        saved = c.submit_draft(key, draft["revision"])
        self.assertEqual(saved, c.submit_draft(key, draft["revision"]))
        self.assertEqual(before + 1, frappe.db.count("Sales Invoice"))
        doc = frappe.get_doc("Sales Invoice", saved["voucher"])
        self.assertEqual(doc.docstatus, 1)
        self.assertEqual(c.cents(doc.outstanding_amount), 90000)
        self.assertEqual(doc.owner, POSTER)
        self.assertEqual(frappe.db.get_value(c.JOURNAL, key, "actor"), USER)
        self.assertTrue(
            frappe.db.exists(
                "GL Entry", {"voucher_type": "Sales Invoice", "voucher_no": doc.name}
            )
        )
        self.assertTrue(
            frappe.db.exists(
                "Stock Ledger Entry",
                {"voucher_type": "Sales Invoice", "voucher_no": doc.name},
            )
        )
        pkey = str(uuid4())
        receipt = c.save_draft(
            pkey,
            "Receipt",
            0,
            dict(
                customer="Training Shop 1",
                mode="Cash",
                reference="TRAINING-RECEIPT",
                allocations=[dict(invoice=doc.name, amount=40000)],
            ),
        )
        result = c.submit_draft(pkey, receipt["revision"])
        self.assertEqual(result, c.submit_draft(pkey, receipt["revision"]))
        p = frappe.get_doc("Payment Entry", result["voucher"])
        self.assertEqual(p.docstatus, 1)
        self.assertEqual(c.cents(p.paid_amount), 40000)
        self.assertEqual(
            c.cents(
                frappe.db.get_value("Sales Invoice", doc.name, "outstanding_amount")
            ),
            50000,
        )
        self.assertTrue(
            frappe.db.exists(
                "GL Entry", {"voucher_type": "Payment Entry", "voucher_no": p.name}
            )
        )
        rpt = c.prepare_receivables("Training Shop 1", str(uuid4()))
        self.assertEqual(
            next(
                x["outstanding"]
                for x in rpt["view"]["rows"]
                if x["invoice"] == doc.name
            ),
            50000,
        )
        self.assertEqual(c.printable(rpt["id"]), rpt)
        duplicate = c.save_draft(
            str(uuid4()),
            "Receipt",
            0,
            dict(
                customer="Training Shop 1",
                mode="Cash",
                reference="TRAINING-RECEIPT",
                allocations=[dict(invoice=doc.name, amount=10000)],
            ),
        )
        self.assertRaises(
            frappe.ValidationError,
            c.submit_draft,
            duplicate["id"],
            duplicate["revision"],
        )
        self.assertEqual(
            c.cents(
                frappe.db.get_value("Sales Invoice", doc.name, "outstanding_amount")
            ),
            50000,
        )
        for res in (saved, result, rpt):
            json_keys = str(res)
            for forbidden in (
                "valuation_rate",
                "incoming_rate",
                "gross_profit",
                "debit_to",
                "paid_from",
                "paid_to",
                "stock_value",
            ):
                self.assertNotIn(forbidden, json_keys)

    def configure_item_only_tax(self):
        """Synthetic fixture. Use the actual ERPNext tax-template controller."""
        frappe.set_user("Administrator")
        frappe.db.set_single_value(
            "Accounts Settings", "add_taxes_from_item_tax_template", 1
        )
        frappe.db.set_single_value(
            "Accounts Settings", "add_taxes_from_taxes_and_charges_template", 0
        )
        frappe.db.set_single_value("Global Defaults", "disable_rounded_total", 0)
        frappe.db.set_value("Currency", "LKR", "smallest_currency_fraction_value", 1)
        frappe.clear_document_cache("Currency", "LKR")
        parent = frappe.db.get_value(
            "Account",
            {
                "company": pilot.COMPANY,
                "account_name": "Duties and Taxes",
                "is_group": 1,
            },
            "name",
        )
        self.assertTrue(parent)
        account = frappe.get_doc(
            doctype="Account",
            account_name="Confidential Synthetic Sales Tax",
            parent_account=parent,
            company=pilot.COMPANY,
            account_type="Tax",
            is_group=0,
        ).insert()
        template = frappe.get_doc(
            doctype="Item Tax Template",
            title="Confidential Synthetic Item Tax",
            company=pilot.COMPANY,
            taxes=[{"tax_type": account.name, "tax_rate": 7.5}],
        ).insert()
        item = frappe.get_doc("Item", "N045")
        item.append("taxes", {"item_tax_template": template.name})
        item.save()
        frappe.clear_cache()
        frappe.set_user(USER)
        return account.name

    def test_item_tax_only_preview_and_effective_rounded_payable(self):
        account = self.configure_item_only_tax()
        # LKR 450 × 7.5% = 33.75. Rounding to whole rupees yields
        # +0.25 for one item and -0.25 for three. Check both signs.
        for qty, expected_grand, expected_payable in (
            (1, 48375, 48400),
            (3, 145125, 145100),
        ):
            with self.subTest(qty=qty):
                request_id = str(uuid4())
                draft = c.save_draft(
                    request_id,
                    "Invoice",
                    0,
                    dict(
                        customer="Training Shop 1",
                        lines=[dict(sku="N045", qty=qty)],
                    ),
                )
                view = draft["view"]
                self.assertEqual(view["net"], 45000 * qty)
                self.assertEqual(view["taxes"], 3375 * qty)
                self.assertEqual(view["before_rounding"], expected_grand)
                self.assertEqual(
                    view["rounding_adjustment"], expected_payable - expected_grand
                )
                self.assertEqual(view["amount"], expected_payable)
                posted = c.submit_draft(request_id, draft["revision"])
                self.assertEqual(posted, c.submit_draft(request_id, draft["revision"]))
                self.assertEqual(posted, c.printable(request_id))
                self.assertEqual(posted["view"], view)
                doc = frappe.get_doc("Sales Invoice", posted["voucher"])
                self.assertEqual(doc.docstatus, 1)
                self.assertEqual(len(doc.taxes), 1)
                self.assertEqual(doc.taxes[0].account_head, account)
                self.assertEqual(c.cents(doc.taxes[0].tax_amount), 3375 * qty)
                self.assertEqual(c.cents(doc.grand_total), expected_grand)
                self.assertEqual(
                    c.cents(doc.rounding_adjustment), expected_payable - expected_grand
                )
                self.assertEqual(c.cents(doc.rounded_total), expected_payable)
                self.assertEqual(c.cents(doc.outstanding_amount), expected_payable)
                # Customer receipt must settle exactly the amount displayed.
                receipt_id = str(uuid4())
                receipt = c.save_draft(
                    receipt_id,
                    "Receipt",
                    0,
                    dict(
                        customer="Training Shop 1",
                        mode="Cash",
                        reference="QA-" + receipt_id,
                        allocations=[dict(invoice=doc.name, amount=expected_payable)],
                    ),
                )
                c.submit_draft(receipt_id, receipt["revision"])
                self.assertEqual(
                    c.cents(
                        frappe.db.get_value(
                            "Sales Invoice", doc.name, "outstanding_amount"
                        )
                    ),
                    0,
                )

    def test_deny_cross_customer_forged_input_and_stale_revision(self):
        self.assertEqual(
            [r["id"] for r in c.workspace()["customers"]], ["Training Shop 1"]
        )
        self.assertRaises(frappe.PermissionError, c.receivables, "Training Shop 2")
        self.assertRaises(
            frappe.ValidationError,
            c.save_draft,
            str(uuid4()),
            "Invoice",
            0,
            dict(customer="Training Shop 1", lines=[dict(sku="N045", qty=1, rate=1)]),
        )
        key, draft = self.invoice()
        self.assertRaises(
            frappe.ValidationError, c.submit_draft, key, draft["revision"] + 1
        )
        frappe.set_user(OTHER)
        self.assertRaises(frappe.PermissionError, c.open_request, key)
        frappe.set_user(USER)
        for dt in (
            "BOM",
            "Work Order",
            "Stock Ledger Entry",
            "GL Entry",
            "Sales Invoice",
            "Payment Entry",
            c.JOURNAL,
        ):
            self.assertFalse(frappe.has_permission(dt, "read", user=USER), dt)
            self.assertFalse(frappe.has_permission(dt, "submit", user=USER), dt)

    def test_additive_roles_fail_closed_for_confidential_commands(self):
        frappe.set_user("Administrator")
        user = frappe.get_doc("User", USER)
        user.append("roles", {"role": "Stock User"})
        user.save()
        frappe.set_user(USER)
        self.assertTrue(c.restricted(USER))
        self.assertRaises(frappe.PermissionError, c.workspace)
        frappe.set_user(pilot.MANAGER_USER)
        self.assertFalse(c.restricted(pilot.MANAGER_USER))
        self.assertRaises(frappe.PermissionError, c.workspace)

    def test_expiry_drift_and_scheduled_report_recipients(self):
        from unittest.mock import patch
        from frappe.email.doctype.auto_email_report.auto_email_report import (
            AutoEmailReport,
        )

        cfg = frappe.conf[c.CONFIG][USER]
        cfg["expires_at"] = (
            datetime.now(timezone.utc) - timedelta(seconds=1)
        ).isoformat()
        self.assertTrue(c.restricted(USER))
        self.assertRaises(frappe.PermissionError, c.workspace)
        cfg["expires_at"] = (
            datetime.now(timezone.utc) + timedelta(hours=1)
        ).isoformat()
        self.assertTrue(c.workspace())
        frappe.set_user("Administrator")
        doc = frappe.new_doc("Auto Email Report")
        self.assertIsInstance(doc, c.ConfidentialAutoEmail)
        normal = pilot.MANAGER_USER
        forwarded = []
        # Deliberately verify only recipient filtering, not send a message.
        with patch.object(
            AutoEmailReport, "send", lambda self: forwarded.append(self.email_to)
        ):
            doc.email_to = f"{USER}\n{normal}"
            doc.send()
            self.assertEqual(forwarded, [normal])
            self.assertEqual(doc.email_to, f"{USER}\n{normal}")
            doc.email_to = OTHER
            doc.send()
            self.assertEqual(forwarded, [normal])
            doc.email_to = f"{USER.upper()},{normal}"
            doc.send()
            self.assertEqual(forwarded, [normal, normal])
            doc.email_to = normal
            doc.send()
            self.assertEqual(forwarded, [normal, normal, normal])
