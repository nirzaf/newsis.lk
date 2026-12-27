"""Exercise Frappe's generated predicates on synthetic rows without a site."""

import sqlite3
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock, patch

import frappe
from frappe.query_builder.builder import MariaDB

from newsis_field_sales import access, approvals, customer_scope, field_requests
from newsis_field_sales.api import v1


class TestFieldCustomerScope(TestCase):
    def setUp(self):
        self.db = Mock()
        self.enterContext(patch.object(frappe, "db", self.db))
        self.enterContext(patch.object(frappe, "qb", MariaDB))
        self.enterContext(patch.object(customer_scope, "_", str))
        self.sql = sqlite3.connect(":memory:")
        self.addCleanup(self.sql.close)
        self.sql.create_function("CONCAT", 2, lambda a, b: a + b if a and b else None)
        self.sql.executescript("""
            CREATE TABLE tabCustomer(name TEXT, customer_group TEXT, custom_newsis_channel TEXT);
            INSERT INTO tabCustomer VALUES
              ('shop','RETAIL',NULL),('direct','Wholesale','Direct Wholesale'),
              ('group','Website Retail',NULL),('channel','RETAIL','Website'),
              ('legacy','RETAIL',NULL),('invalid','RETAIL','Distribution');
            CREATE TABLE "tabQTS Sync Record"(
              name TEXT, sync_key TEXT, kind TEXT, state TEXT, source_id TEXT,
              target_type TEXT, target TEXT);
            INSERT INTO "tabQTS Sync Record" VALUES
              ('customer-a','customer-a','Customer','Linked','a','Customer','legacy'),
              ('customer-b','customer-b','Customer','Retired','b','Customer','invalid'),
              ('customer-c','customer-c','Customer','Linked','wrong','Customer','invalid'),
              ('customer-d','bad','Customer','Linked','d','Customer','invalid'),
              ('customer-e','customer-e','Customer','Linked','e','Sales Order','invalid'),
              ('email-f','email-f','Identity','Linked','f','Customer','invalid');
            CREATE TABLE "tabField Route Stop"(route TEXT, customer TEXT);
            INSERT INTO "tabField Route Stop" VALUES
              ('main','direct'),('main','legacy'),('main','group'),('other','shop');
            CREATE TABLE "tabField Outlet Identity"(name TEXT, customer TEXT, nic_tag TEXT, br_tag TEXT);
            INSERT INTO "tabField Outlet Identity" VALUES ('first','legacy','web','a'),('other','shop','rep','b');
            CREATE TABLE "tabMobile Sync Transaction"(name TEXT, customer TEXT);
            INSERT INTO "tabMobile Sync Transaction" VALUES
              ('checkin',NULL),('sale','shop'),('order','legacy'),('return','group');
            CREATE TABLE "tabCheque Register"(name TEXT, customer TEXT);
            INSERT INTO "tabCheque Register" VALUES ('cheque','channel');
            CREATE TABLE "tabField Approval"(name TEXT, kind TEXT, subject TEXT);
            INSERT INTO "tabField Approval" VALUES
              ('ok','shared_customer','shop'),('hide','out_of_route','channel'),
              ('order','special_order','SO'),('refund','return_disbursement','return'),
              ('hold','bounced_cheque','cheque'),('route','route_change','channel');
        """)

    def names(self, query):
        return {row[0] for row in self.sql.execute(query.get_sql())}

    def test_each_marker_and_no_false_positive_from_alias_or_unverified_link(self):
        self.assertEqual(
            self.names(customer_scope.website_customers()),
            {"group", "channel", "legacy"},
        )
        tx = MariaDB.DocType("Mobile Sync Transaction")
        query = (
            MariaDB.from_(tx)
            .select(tx.name)
            .where(customer_scope.field_only(tx.customer))
        )
        self.assertEqual(self.names(query), {"checkin", "sale"})

    def test_absent_optional_schema(self):
        self.db.has_column.return_value = False
        self.sql.execute("ALTER TABLE tabCustomer DROP COLUMN custom_newsis_channel")
        self.assertEqual(
            self.names(customer_scope.website_customers()), {"group", "legacy"}
        )
        self.db.exists.return_value = False
        self.sql.execute('DROP TABLE "tabQTS Sync Record"')
        self.assertEqual(self.names(customer_scope.website_customers()), {"group"})

    def test_filtered_routes_dashboard_and_identity_search(self):
        def run(query, **kwargs):
            return self.sql.execute(
                query.get_sql().removesuffix(" FOR UPDATE")
            ).fetchall()

        with patch.object(type(MariaDB.from_("x")), "run", run):
            self.assertEqual(customer_scope.route_stops(["main"]), [("main", "direct")])
            self.assertEqual(
                v1._dashboard_rows("Mobile Sync Transaction", ["name"]),
                [("checkin",), ("sale",)],
            )
            self.assertFalse(field_requests.matched_identity({"nic_tag": "web"}))
            self.assertTrue(
                field_requests.matched_identity({"nic_tag": "web", "br_tag": "b"})
            )

    def test_approvals_resolve_subjects_by_kind(self):
        self.assertEqual(
            self.names(approvals._field_approvals().select("name")), {"ok", "route"}
        )

    def test_stale_stop_and_mobile_alias_do_not_authorise_customer(self):
        ctx = SimpleNamespace(user="rep", route="route")
        self.db.get_value.return_value = "legacy"
        with patch.object(type(MariaDB.from_("x")), "run", lambda q: self.names(q)):
            with self.assertRaises(frappe.PermissionError):
                access.customer_id(ctx, "offline-uuid")
            self.db.get_value.return_value = None
            self.assertEqual(access.customer_id(ctx, "shop"), "shop")

    def test_invoice_requires_current_scope_and_exact_payer(self):
        ctx = SimpleNamespace(
            user="rep", route="main", settings=SimpleNamespace(company="company")
        )
        self.db.get_value.return_value = None
        doc = SimpleNamespace(
            docstatus=1,
            company="company",
            is_return=False,
            currency="LKR",
            customer="legacy",
        )
        with (
            patch.object(frappe, "get_doc", return_value=doc),
            patch.object(type(MariaDB.from_("x")), "run", lambda q: self.names(q)),
            patch.object(access, "_", str),
        ):
            with self.assertRaises(frappe.PermissionError):
                access.invoice(ctx, "inv")
            with self.assertRaises(frappe.ValidationError):
                access.invoice(ctx, "inv", "shop")
            with self.assertRaises(frappe.PermissionError):
                access.invoice(ctx, "inv", "legacy")
            doc.customer = "shop"
            self.assertIs(access.invoice(ctx, "inv", "shop"), doc)

    def test_origin_flag_is_present_at_insert_only_for_field_vouchers_and_customer(
        self,
    ):
        for dt in (
            "Customer",
            "Sales Order",
            "Sales Invoice",
            "Payment Entry",
            "Delivery Note",
            "Stock Entry",
            "Field Route Stop",
            "File",
        ):
            with self.subTest(dt=dt):
                flags = frappe._dict()
                doc = SimpleNamespace(flags=flags, insert=Mock())
                seen = []
                doc.insert.side_effect = lambda **kwargs: seen.append(dict(flags))
                with patch.object(frappe, "get_doc", return_value=doc):
                    self.assertIs(access.insert(dt), doc)
                expected = (
                    {}
                    if dt in ("Stock Entry", "Field Route Stop", "File")
                    else {"newsis_field_sale": True}
                )
                self.assertEqual(seen, [expected])
