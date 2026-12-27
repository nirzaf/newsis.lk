"""Run only on the disposable sales-test.local fixture used by test_route."""

from datetime import date, datetime
from io import BytesIO
import json
from types import SimpleNamespace

import frappe
from frappe.tests import IntegrationTestCase

from newsis_field_sales import pilot, reporting, report_metrics, report_exports
from newsis_field_sales.access import scope
from newsis_field_sales.api import v1
from newsis_field_sales.tests import test_route as route


class TestReporting(IntegrationTestCase):
    # Reuse the pilot guard, device approval, unique IDs, replay and rollback.
    setUp = route.TestRoute.setUp
    tearDown = route.TestRoute.tearDown
    event = route.TestRoute.event
    send = route.TestRoute.send
    sale = route.TestRoute.sale

    def _sale_stop(self):
        event, _ = self.send(
            "visit",
            dict(
                customerId=self.customer,
                arrival=route.timestamp(),
                outcome="sale",
                sequenceReason="Arranged stop",
                **route.evidence(),
            ),
        )
        details = frappe.db.get_value("Mobile Sync Transaction", event, "details")
        return json.loads(details)["saleEvents"]

    def test_visit_event_links_and_delayed_sale(self):
        self.send("checkin", dict(stock=self.stock, **route.evidence()))
        first, _ = self.send("sale", self.sale(1))
        self.assertEqual(self._sale_stop(), [first])
        self.assertEqual(self._sale_stop(), [])
        delayed = self.event("sale", self.sale(1))
        self.assertEqual(self._sale_stop(), [])
        report = v1.bootstrap(self.device, "2", "full")["report"]
        self.assertEqual(report_metrics.indicators(report)["calls"], 1)
        result = v1.push(delayed)
        self.assertEqual(v1.push(delayed), result)
        report = v1.bootstrap(self.device, "2", "full")["report"]
        totals = report_metrics.indicators(report)
        self.assertEqual(totals["visits"], 3)
        self.assertEqual(totals["calls"], 2)
        self.assertEqual(totals["skuAverage"], 100)

    def test_route_change_preserves_receipts_visits_targets_and_attendance(self):
        from unittest.mock import patch

        from newsis_field_sales import approvals
        from newsis_field_sales.access import insert

        # Both routes include the same customer, so the stop filter alone
        # cannot prevent earlier sales leaking into the newly selected route.
        primary = self.data["route"]
        frappe.set_user("Administrator")
        second = insert(
            "Field Sales Route", route_name="Reporting route", enabled=1
        ).name
        insert(
            "Field Route Stop",
            route=second,
            customer=self.customer,
            shop_name=self.customer,
        )
        options = v1.setup_options()
        seller = next(iter(options["sellers"]))
        v1.assign_route(
            seller,
            pilot.WAREHOUSE,
            primary,
            [],
            0,
            [second],
            options["assignments"][pilot.REP_USER]["revision"],
        )
        frappe.set_user(pilot.REP_USER)
        checkin, _ = self.send(
            "checkin", dict(stock=self.stock, route=primary, **route.evidence())
        )
        first, first_bill = self.send("sale", self.sale(1))
        self.assertEqual(self._sale_stop(), [first])
        # Simulate an upgraded session. Blank and NULL historical data use
        # the current route until the first destination event commits the switch.
        tx = "Mobile Sync Transaction"
        frappe.db.set_value(tx, checkin, "source_route", None)
        frappe.db.set_value(tx, first, "source_route", "")
        prior = v1.bootstrap(self.device, "2", "full")["report"]
        self.assertEqual(prior["days"][0]["sales"], self.rate)
        day = prior["end"]
        request, _ = self.send(
            "customer", dict(request="route_change", target=second, reason="Coverage")
        )
        self.assertRaises(
            frappe.PermissionError, approvals.decide_request, request, "Approved"
        )
        frappe.set_user(pilot.MANAGER_USER)
        approvals.decide_request(request, "Approved")
        frappe.set_user(pilot.REP_USER)
        switched = v1.bootstrap(self.device, "2", "full")
        self.assertEqual(switched["route"], second)
        self.assertFalse(switched["report"]["days"])
        self.assertFalse(switched["report"]["metrics"])
        later = dict(
            self.event("sale", dict(self.sale(2), cash=2 * self.rate)), route=second
        )
        second_bill = v1.push(later)["reference"]
        self.assertEqual(v1.push(later)["reference"], second_bill)
        self.assertEqual(frappe.db.get_value(tx, first, "source_route"), primary)
        self.assertEqual(frappe.db.get_value(tx, checkin, "source_route"), primary)
        self.assertEqual(self._sale_stop(), [later["id"]])
        self.send("checkout", dict(stock={}, cash=3 * self.rate, **route.evidence()))
        self.assertRaises(
            frappe.PermissionError, reporting.management_reports, day, day
        )
        self.assertRaises(
            frappe.PermissionError, reporting.export_reports, day, day, "xlsx"
        )
        self.assertRaises(
            frappe.ValidationError, v1.bootstrap, self.device, route="Unassigned"
        )
        goals = [
            dict(
                month=day[:7],
                representative=seller,
                route=r,
                sales=10000,
                collections=10000,
            )
            for r in (primary, second)
        ]
        with patch.dict(frappe.conf, field_sales_mobile=dict(monthlyTargets=goals)):
            for selected, amount in ((primary, self.rate), (second, 2 * self.rate)):
                report = v1.bootstrap(self.device, "2", "full", route=selected)[
                    "report"
                ]
                self.assertEqual(
                    report["days"],
                    [
                        dict(
                            date=day,
                            sales=amount,
                            collections=amount,
                            invoices=1,
                            cancelled=0,
                        )
                    ],
                )
                self.assertEqual(report["metrics"][0]["calls"], 1)
                self.assertEqual(report["metrics"][0]["visits"], 1)
                self.assertEqual(
                    {
                        t["route"]: t["days"][0]["sales"]
                        for t in report["targets"]
                        if t["route"]
                    },
                    {primary: self.rate, second: 2 * self.rate},
                )
        frappe.set_user(pilot.MANAGER_USER)
        sections = reporting.management_reports(day, day)["sections"]
        self.assertEqual(
            {r[3]: r[2] for r in sections["Sales"]["rows"]},
            {first_bill: primary, second_bill: second},
        )
        self.assertEqual(
            {r[2]: r[5] for r in sections["Collections"]["rows"]},
            {primary: self.rate / 100, second: 2 * self.rate / 100},
        )
        self.assertCountEqual(
            [r[2] for r in sections["Visits"]["rows"]], [primary, second]
        )
        self.assertEqual(
            {r[4]: r[3] for r in sections["Attendance"]["rows"]},
            {"On": primary, "Off": second},
        )

    def test_exchange_offsets_sales_without_another_call(self):
        from newsis_field_sales.tests.test_returns import inspect_return

        self.send("checkin", dict(stock=self.stock, **route.evidence()))
        sale, _ = self.send("sale", self.sale(1))
        self.assertEqual(self._sale_stop(), [sale])
        _, approval = self.send(
            "return",
            dict(
                invoiceId=sale,
                sku=self.sku,
                qty=1,
                damaged=False,
                reason="Incorrect item",
                resolution="replacement",
            ),
        )
        inspect_return(approval)
        self.assertEqual(self._sale_stop(), [])
        report = v1.bootstrap(self.device, "2", "full")["report"]
        self.assertEqual(report["days"][0]["sales"], self.rate)
        self.assertEqual(report["days"][0]["collections"], self.rate)
        self.assertEqual(report["days"][0]["invoices"], 2)
        self.assertEqual(report["metrics"][0]["calls"], 1)
        self.assertEqual(report["metrics"][0]["units"], [dict(sku=self.sku, units=1)])
        frappe.set_user(pilot.MANAGER_USER)
        sections = reporting.management_reports(report["end"], report["end"])[
            "sections"
        ]
        sales = sections["Sales"]["rows"]
        self.assertCountEqual([row[4] for row in sales], ["Submitted", "Replacement"])
        self.assertEqual(sections["Returns"]["rows"][0][-1], -self.rate / 100)
        self.assertEqual(sections["KPIs"]["rows"][0][1:5], [2, 1, 1, 1])

    def test_posted_totals_and_access(self):
        self.assertNotIn("report", self.data)
        self.send("checkin", dict(stock=self.stock, **route.evidence()))
        invoice, _ = self.send("sale", self.sale(4))
        # Same amount as checkout cash, allocated to that same invoice.
        self.send(
            "payment",
            dict(
                customerId=self.customer,
                method="Cash",
                amount=self.rate,
                allocations=[dict(invoiceId=invoice, amount=self.rate)],
            ),
        )
        from newsis_field_sales.tests.test_returns import inspect_return

        _, approval = self.send(
            "return",
            dict(invoiceId=invoice, sku=self.sku, qty=1, damaged=False, reason="test"),
        )
        pending = v1.bootstrap(self.device, "2", "full")["report"]
        self.assertEqual(pending["days"][0]["sales"], 4 * self.rate)
        inspect_return(approval)
        self.send(
            "visit",
            dict(
                customerId=self.customer,
                arrival=route.timestamp(),
                outcome="sale",
                sequenceReason="Arranged stop",
                **route.evidence(),
            ),
        )
        transfer, _ = self.send(
            "payment",
            dict(
                customerId=self.customer,
                method="Bank",
                bank="Training",
                amount=self.rate,
                allocations=[dict(invoiceId=invoice, amount=self.rate)],
                photo=route.evidence()["photo"],
            ),
        )
        snapshot = v1.bootstrap(self.device, "2", "full")
        report = snapshot["report"]
        self.assertEqual(
            report["days"],
            [
                dict(
                    date=report["end"],
                    sales=3 * self.rate,
                    collections=2 * self.rate,
                    invoices=1,
                    cancelled=0,
                )
            ],
        )
        day = report["end"]
        self.assertEqual(report["metrics"][0]["calls"], 1)
        self.assertEqual(report["metrics"][0]["units"], [dict(sku=self.sku, units=4)])
        self.assertEqual(report["metrics"][0]["visits"], 1)
        self.assertRaises(
            frappe.PermissionError, reporting.management_reports, day, day
        )
        self.assertRaises(
            frappe.PermissionError, reporting.export_reports, day, day, "xlsx"
        )
        self.assertRaises(
            frappe.ValidationError,
            reporting.download,
            scope(self.device),
            dict(snapshot, user=pilot.MANAGER_USER),
        )
        ctx = scope(self.device)
        self.assertEqual(
            reporting.download(ctx, dict(snapshot, customers=[]))["days"], []
        )
        self.assertRaises(
            frappe.ValidationError,
            reporting.download,
            ctx,
            dict(snapshot, readOnly=True),
        )
        self.assertRaises(
            frappe.ValidationError,
            reporting.download,
            ctx,
            dict(snapshot, route="different"),
        )
        frappe.set_user(pilot.MANAGER_USER)
        self.assertRaises(frappe.ValidationError, reporting.download, ctx, snapshot)
        self.assertRaises(
            frappe.ValidationError, reporting.management_reports, "1900-01-01", day
        )
        self.assertRaises(
            frappe.ValidationError, reporting.export_reports, day, day, "html"
        )
        sections = reporting.management_reports(day, day)["sections"]
        self.assertEqual(len(sections["Sales"]["rows"]), 1)
        self.assertEqual(len(sections["Returns"]["rows"]), 1)
        self.assertEqual(len(sections["Collections"]["rows"]), 2)
        self.assertEqual(len(sections["Attendance"]["rows"]), 1)
        self.assertEqual(len(sections["Visits"]["rows"]), 1)
        self.assertEqual(sections["KPIs"]["rows"][0][1:5], [1, 1, 1, 1])
        self.assertTrue(sections["Stock now"]["rows"])
        self.assertTrue(sections["Debt now"]["rows"])
        self.assertNotIn("latitude", frappe.as_json(sections))
        self.assertTrue(
            reporting.export_reports(day, day, "xlsx")["content"].startswith("UEs")
        )
        self.assertRaises(
            frappe.ValidationError,
            reporting.validate_report_settings,
            dict(reportRecipients=[pilot.REP_USER]),
        )
        config = dict(
            reportRecipients=[pilot.MANAGER_USER],
            monthlyTargets=[
                dict(
                    month=day[:7],
                    representative=ctx.salesperson,
                    sales=self.rate * 6,
                    collections=self.rate * 3,
                    route=ctx.route,
                    product=self.sku,
                )
            ],
        )
        reporting.validate_report_settings(config)
        v1.verify_collection(transfer, "Cleared", reference="TR-LEGACY-2")
        from unittest.mock import patch

        with patch.dict(frappe.conf, field_sales_mobile=config):
            report = reporting.management_reports(day, day)["sections"]
            self.assertEqual(report["Monthly targets"]["rows"][0][5::3], [50, 100])
            self.assertEqual(report["Daily progress"]["rows"][0][4::2], [50, 100])
            frappe.set_user(pilot.REP_USER)
            goals = v1.bootstrap(self.device, "2", "full")["report"]["targets"]
            self.assertEqual(
                goals[0]["days"],
                [dict(date=day, sales=3 * self.rate, collections=3 * self.rate)],
            )
            self.assertNotIn("representative", goals[0])
        frappe.set_user(pilot.REP_USER)
        latest = v1.bootstrap(self.device, "2", snapshot["revisions"])
        self.assertEqual(latest["report"]["days"][0]["collections"], 3 * self.rate)
        frappe.set_user(pilot.MANAGER_USER)
        v1.device_status(self.device, "Revoked")
        frappe.set_user(pilot.REP_USER)
        self.assertRaises(frappe.PermissionError, v1.bootstrap, self.device, "2")

    def test_daily_delivery_window_and_retry(self):
        from unittest.mock import patch

        frappe.set_user(pilot.MANAGER_USER)
        now = datetime(2026, 2, 1, 7, 5, tzinfo=report_metrics.COLOMBO)
        settings = dict(reportTime="07:03", reportRecipients=[pilot.MANAGER_USER])
        self.assertIsNone(reporting._report_day(now, {}))
        self.assertIsNone(reporting._report_day(now.replace(minute=0), settings))
        self.assertEqual(reporting._report_day(now, settings), date(2026, 1, 31))
        self.assertEqual(
            reporting._report_day(
                now.replace(hour=0), dict(settings, reportTime="23:59")
            ),
            date(2026, 1, 30),
        )
        self.assertRaises(
            frappe.ValidationError,
            reporting.validate_report_settings,
            dict(reportTime="24:00"),
        )
        staged = []

        def local_queue(**values):
            staged.append(values)
            return True

        self.assertTrue(frappe.conf.mute_emails)
        with patch.dict(frappe.conf, field_sales_mobile=settings):
            self.assertRaises(
                frappe.ValidationError, reporting._queue_daily, now, lambda **kw: False
            )
            reporting._queue_daily(now, local_queue)
            reporting._queue_daily(now, local_queue)
        self.assertEqual(len(staged), 1)
        self.assertEqual(staged[0]["recipients"], [pilot.MANAGER_USER])
        self.assertIn("31 Jan 2026", staged[0]["message"])
        self.assertIn("LKR", staged[0]["message"])
        self.assertNotIn(pilot.MANAGER_USER, staged[0]["message"])
        self.assertTrue(staged[0]["delayed"])
        attachment = staged[0]["attachments"][0]
        self.assertEqual(attachment["fname"], "newsis-2026-01-31.xlsx")
        self.assertTrue(attachment["fcontent"].startswith(b"PK"))


class TestReportArithmetic(IntegrationTestCase):
    def test_daily_email_uses_workbook_totals_without_individual_details(self):
        sections = {
            title: dict(rows=[])
            for title in ("Visits", "Returns", "Negative stock", "Excess credit")
        }
        sections["Sales"] = dict(
            rows=[
                ["day", "staff", "route", "invoice", status, 123]
                for status in ("Submitted", "Replacement", "Cancelled")
            ]
        )
        sections["Collections"] = dict(
            rows=[["day", "staff", "route", "receipt", "Cash", n] for n in (1000.1, 0.05)]
        )
        content = reporting._daily_message(date(2026, 1, 31), dict(sections=sections))
        self.assertIn("LKR 1,000.15", content)
        self.assertIn('Submitted sales invoices</td><td align="right"><b>1</b>', content)
        self.assertIn('Cancelled invoices</td><td align="right"><b>1</b>', content)
        self.assertNotIn("staff", content)

    def test_same_outlet_and_shift_cannot_link_calls_across_routes(self):
        key = dict(
            agent="A", session_id="S", customer="C", occurred="2026-01-01T10:00:00Z"
        )
        sale = frappe._dict(
            **key,
            route="First",
            event_id="bill",
            docstatus=1,
            is_return=0,
            lines=[
                frappe._dict(item_code="X", stock_qty=1, net_amount=10, is_free_item=0)
            ],
        )
        visit = frappe._dict(
            **key,
            route="Second",
            name="stop",
            outcome="sale",
            sale_events=["bill"],
        )
        self.assertFalse(report_metrics.match_calls([visit], [sale]))
        visit.sale_events = None
        self.assertFalse(report_metrics.match_calls([visit], [sale]))
        visit.route = "First"
        self.assertEqual(report_metrics.match_calls([visit], [sale]), {"stop": {"X"}})

    def test_explicit_calls_ignore_proximity_conflicts_and_wrong_scope(self):
        # The second sale is closer to the first visit, but closes at the second.
        def visit(name, minute, events):
            return frappe._dict(
                agent="A",
                customer="C",
                session_id="S",
                name=name,
                outcome="sale",
                arrival=f"2026-01-01T10:{minute - 1:02}:00Z",
                occurred=f"2026-01-01T10:{minute:02}:00Z",
                sale_events=events,
                synced_at=5,
            )

        def sale(event, sku, **extra):
            return frappe._dict(
                agent="A",
                customer="C",
                session_id="S",
                event_id=event,
                occurred="2026-01-01T10:11:00Z",
                docstatus=1,
                is_return=False,
                synced_at=3,
                lines=[
                    frappe._dict(
                        item_code=k, is_free_item=0, stock_qty=1, net_amount=10
                    )
                    for k in sku
                ],
            ).update(extra)

        first = visit("first", 10, ["a", "conflict"])
        second = visit("second", 30, ["b", "c", "conflict", "wrong", "cancel"])
        bills = [
            sale("a", "X", occurred="2026-01-01T10:09:00Z"),
            sale("b", "XY"),
            sale("c", "XZ"),
            sale("conflict", "K"),
            sale("wrong", "K", agent="B"),
            sale("wrong", "K", customer="D"),
            sale("wrong", "K", session_id="other"),
            sale("cancel", "K", docstatus=2),
            sale("unknown", "K"),
        ]
        links = report_metrics.match_calls([second, first], bills + bills)
        self.assertEqual(links, {"first": {"X"}, "second": {"X", "Y", "Z"}})
        delayed = sale("late", "P", synced_at=7)
        self.assertEqual(
            report_metrics.match_calls([first, second], [delayed]), {"second": {"P"}}
        )
        self.assertFalse(report_metrics.match_calls([first], [delayed]))
        self.assertFalse(
            report_metrics.match_calls([second, visit("tie", 30, [])], [delayed])
        )
        self.assertFalse(
            report_metrics.match_calls(
                [first, visit("closed", 15, []).update(outcome="closed"), second],
                [delayed],
            )
        )
        first.sale_events = second.sale_events = None
        self.assertEqual(
            report_metrics.match_calls([first, second], [delayed]), {"first": {"P"}}
        )

    def test_replacement_offsets_product_targets_but_does_not_sell_units(self):
        day = "2026-01-01"

        def invoice(value, **attrs):
            return frappe._dict(
                posting_date=day,
                docstatus=1,
                customer="C",
                route="R",
                agent="A",
                session_id="S",
                net_total=value,
                lines=[
                    frappe._dict(item_code="X", item_group="Body", net_amount=value)
                ],
            ).update(attrs)

        note = invoice(-10, is_return=True)
        replacement = invoice(10, is_replacement=True)
        bills = [note, replacement]
        report = report_metrics.measure(bills, [], [], 1, day, day)
        self.assertEqual(report["days"][0]["sales"], 0)
        self.assertEqual(report["metrics"], [])
        goals = [
            dict(month=day[:7], sales=1000, collections=0, **dim)
            for dim in ({}, {"route": "R"}, {"product": "X"}, {"category": "Body"})
        ]
        progress = report_metrics.target_progress(goals, bills, [], day, day)
        self.assertEqual([p["days"][0]["sales"] for p in progress], [0, 0, 0, 0])
        replacement.docstatus = 2
        report = report_metrics.measure(bills, [], [], 1, day, day)
        self.assertEqual(report["days"][0]["sales"], -1000)
        self.assertEqual(report["days"][0]["cancelled"], 1)

    def test_client_metrics_and_boundaries(self):
        stamp = "2026-01-31T18:30:00Z"
        self.assertEqual(report_metrics.local_day(stamp), "2026-02-01")
        self.assertEqual(report_metrics.local_day("2026-01-31T18:29:59Z"), "2026-01-31")
        day = "2026-02-01"

        def line(sku, qty, net):
            return SimpleNamespace(
                item_code=sku,
                item_group="Body",
                qty=qty,
                stock_qty=qty,
                price_list_rate=10,
                net_amount=net,
                is_free_item=0,
            )

        def bill(lines, customer="Shop", status=1, returned=False):
            return SimpleNamespace(
                docstatus=status,
                posting_date=date.fromisoformat(day),
                route="South",
                agent="A",
                customer=customer,
                occurred=stamp,
                session_id="S",
                is_return=returned,
                net_total=sum(item.net_amount for item in lines),
                lines=lines,
            )

        def visit(name, customer="Shop", outcome="sale", session="S"):
            return SimpleNamespace(
                agent="A",
                route="South",
                customer=customer,
                occurred=stamp,
                session_id=session,
                name=name,
                outcome=outcome,
            )

        bills = [
            bill([line("X", 15, 135), line("Y", 2, 20)]),
            bill([line("Y", 1, 10)]),
            bill([line("X", 2, 20)], "Other"),
            bill([line("X", 1, 10)], "Cancelled", status=2),
            bill([line("Y", 2, 20)], "Draft", status=0),
            bill([line("X", -1, -9)], returned=True),
        ]
        visits = [
            visit("One"),
            visit("Two", "Other"),
            visit("Three", "Cancelled"),
            visit("Four", session="different"),
            visit("Five", outcome="closed"),
        ]
        payments = [
            SimpleNamespace(
                docstatus=1,
                received_amount=75,
                posting_date=day,
                route="South",
                shares=report_metrics.allocate(7500, bills[0].lines),
            )
        ]
        measured = report_metrics.measure(bills, payments, visits, 4, day, day)
        self.assertEqual(
            measured["days"],
            [dict(date=day, sales=17600, collections=7500, invoices=3, cancelled=1)],
        )
        self.assertEqual(
            report_metrics.indicators(measured),
            dict(
                calls=2,
                skuAverage=150,
                coverage=5000,
                discount=750,
                visits=5,
                reach={"X": 17, "Y": 3},
                outlets=2,
                cancellation=2500,
            ),
        )
        self.assertEqual(report_metrics.ratio(17600, 22000), 8000)
        self.assertEqual(report_metrics.ratio(7500, 15000), 5000)
        self.assertIsNone(report_metrics.ratio(0, 0))
        self.assertEqual(report_metrics.ratio(-1, 6), -1667)
        self.assertEqual(sum(n for _, n in payments[0].shares), 7500)
        rows = [
            dict(month=day[:7], sales=22000, collections=15000, **dim)
            for dim in (
                {},
                {"route": "South"},
                {"category": "Body"},
                {"product": "X"},
                {"route": "North"},
            )
        ]
        results = report_metrics.target_progress(rows, bills, payments, day, day)
        for result in results[:3]:
            self.assertEqual(
                result["days"], [dict(date=day, sales=17600, collections=7500)]
            )
        self.assertEqual(
            results[3]["days"], [dict(date=day, sales=14600, collections=6532)]
        )
        self.assertEqual(results[4]["days"], [])

    def test_exports_keep_text_inert_and_amounts_numeric(self):
        from openpyxl import load_workbook
        from pypdf import PdfReader

        data = dict(
            start="2026-02-01",
            end="2026-02-01",
            sections={
                "Sales": dict(
                    columns=["Outlet", "Amount LKR"],
                    rows=[["=1+1", 12.34], ["<Synthetic>", None]],
                ),
                "Visits": dict(columns=["Outlet", "Visits"], rows=[]),
            },
        )
        workbook = load_workbook(BytesIO(report_exports.render(data, "xlsx")))
        self.assertEqual(workbook.sheetnames, ["Sales", "Visits"])
        self.assertEqual(workbook["Sales"]["A3"].data_type, "s")
        self.assertEqual(workbook["Sales"]["A3"].value, "=1+1")
        self.assertEqual(workbook["Sales"]["B3"].value, 12.34)
        pdf = PdfReader(BytesIO(report_exports.render(data, "pdf")))
        content = "".join(p.extract_text() for p in pdf.pages)
        self.assertIn("NEWSIS", content)
        self.assertIn("12.34", content)
        self.assertIn("Synthetic", content)
