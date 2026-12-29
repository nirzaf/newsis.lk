"""Commit-boundary probe. Use a NEW, disposable, no-egress training container.

Run from a Frappe bench via env/bin/python with this file on stdin. The site
is intentionally left populated for inspection. Never run on a shared site.
"""
import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest import TestCase

import frappe
from newsis_field_sales import catalog, pilot, recovery
from newsis_field_sales.access import insert
from newsis_field_sales.api import v1
from newsis_field_sales.tests.test_route import TestRoute, evidence, key

check = TestCase()
site = "sales-test.local"


def connect(agent=pilot.REP_USER):
    frappe.init(site=site, sites_path=os.path.abspath("sites"))
    pilot.guard()
    if not frappe.conf.allow_tests or frappe.conf.db_host != "db":
        raise RuntimeError("An isolated, test-enabled training site is required")
    frappe.connect()
    frappe.set_user(agent)


def counts():
    return {dt: frappe.db.count(dt) for dt in (
        "Sales Invoice", "Payment Entry", "Stock Ledger Entry",
        "Mobile Sync Transaction", "GL Entry", "Payment Ledger Entry",
    )}


def simultaneous(event, barrier, agent=pilot.REP_USER):
    connect(agent)
    try:
        check.assertFalse(frappe.db.exists("Mobile Sync Transaction", event["id"]))
        barrier.wait(timeout=30)
        try:
            receipt = v1.push(event)
            retry = False
        except (frappe.QueryDeadlockError, frappe.QueryTimeoutError):
            # MariaDB 1020 invalidates the old snapshot. Simulate the next
            # HTTP delivery on a new connection, never reuse the failed one.
            frappe.db.rollback()
            frappe.destroy()
            connect(agent)
            receipt = v1.push(event)
            retry = True
        frappe.db.commit()
        return receipt, retry
    finally:
        frappe.destroy()


def compete(events, agents=(pilot.REP_USER, pilot.REP_USER)):
    """Two distinct authorised intents. The losing one must remain in review."""
    for event, agent in zip(events, agents, strict=True):
        frappe.set_user(agent)
        recovery.backup_pending(event)
    # Make both pending uploads visible on the independent connections.
    frappe.db.commit()
    before = counts()
    frappe.destroy()
    with ThreadPoolExecutor(max_workers=2) as pool:
        gate = Barrier(2)
        tasks = [pool.submit(simultaneous, event, gate, agent)
                 for event, agent in zip(events, agents, strict=True)]
        results = [task.result(timeout=90)[0] for task in tasks]
    connect()
    check.assertEqual(sum(bool(r.get("reference")) for r in results), 1)
    check.assertEqual(sum(r.get("state") == "Pending" for r in results), 1)
    after = counts()
    for event, result, agent in zip(events, results, agents, strict=True):
        frappe.set_user(agent)
        check.assertEqual(v1.push(event), result)
    frappe.set_user(pilot.REP_USER)
    check.assertEqual(counts(), after)
    return {key: after[key] - value for key, value in before.items()}


def shared_route_race(route):
    """Both agents can collect on this route, with distinct devices and shifts."""
    other = "route2@example.com"
    name = "Second Pilot Seller"
    _, reference = route.send("sale", dict(route.sale(1), cash=0))
    frappe.set_user("Administrator")
    insert("User", email=other, first_name=name, enabled=1,
           send_welcome_email=0, roles=[dict(role=pilot.REP)])
    employee = insert("Employee", first_name=name, company=pilot.COMPANY,
                      status="Active", gender="Male", date_of_birth="1990-01-01",
                      date_of_joining=frappe.utils.today(), user_id=other)
    rep = insert("Sales Person", sales_person_name=name, enabled=1, is_group=0,
                 parent_sales_person=frappe.db.get_value("Sales Person", {"is_group": 1}),
                 employee=employee.name)
    insert("Route Assignment", agent=other, employee=employee.name,
           sales_person=rep.name, route="Training Route", enabled=1, target=50000)
    insert("Vehicle Assignment", agent=other, enabled=1,
           warehouse=frappe.get_single("Field Sales Settings").vehicle_two)
    peer = TestRoute()
    peer.device, peer.session_id = key(), key()
    frappe.set_user(other)
    check.assertEqual(v1.register(peer.device)["status"], "Pending")
    frappe.set_user(pilot.MANAGER_USER)
    v1.device_status(peer.device, "Active")
    frappe.set_user(other)
    data = v1.bootstrap(peer.device)
    check.assertIn(route.customer, [customer["id"] for customer in data["customers"]])
    stock = {item["sku"]: item["stock"] for item in data["products"]}
    peer.send("checkin", dict(stock=stock, **evidence()))
    payments = [actor.event("payment", dict(
        customerId=route.customer, amount=route.rate, method="Cash",
        allocations=[dict(invoiceId=reference, amount=route.rate)],
    )) for actor in (route, peer)]
    delta = compete(payments, (pilot.REP_USER, other))
    check.assertEqual(delta["Payment Entry"], 1)
    check.assertEqual(delta["Mobile Sync Transaction"], 1)
    check.assertEqual(delta["Stock Ledger Entry"], 0)
    check.assertEqual(frappe.db.get_value("Sales Invoice", reference, "outstanding_amount"), 0)
    print("PASS distinct reps collecting one invoice, one payment and one review")


def main():
    if os.environ.get("NEWSIS_DISPOSABLE_RACE") != "isolated-synthetic-only":
        raise RuntimeError("Opt in only on an isolated synthetic site")
    connect()
    check.assertEqual(frappe.get_all("Company", pluck="name"), [pilot.COMPANY])
    for dt in ("Sales Invoice", "Payment Entry", "Mobile Sync Transaction", "Registered Mobile Device"):
        check.assertEqual(frappe.db.count(dt), 0)
    route = TestRoute()
    route.setUp()
    route.send("checkin", dict(stock=route.stock, **evidence()))
    event = route.event("sale", route.sale(2))
    recovery.backup_pending(event)
    frappe.db.commit()
    before = counts()
    # Interrupt between handler success and the HTTP transaction's commit.
    v1.push(event)
    frappe.db.rollback()
    check.assertEqual(counts(), before)
    check.assertTrue(frappe.db.exists(recovery.UPLOAD, event["id"]))
    frappe.destroy()

    # Each worker starts a separate transaction and reads before either commits.
    with ThreadPoolExecutor(max_workers=3) as pool:
        barrier = Barrier(3)
        workers = [pool.submit(simultaneous, event, barrier) for _ in range(3)]
        results = [worker.result(timeout=90) for worker in workers]
    references = {response["reference"] for response, retry in results}
    print("Concurrent writers requiring a new transaction:", sum(retry for ref, retry in results))
    check.assertEqual(len(references), 1)
    bill = references.pop()

    # Simulate all clients losing the acknowledgement and a fresh app replay.
    connect()
    after = counts()
    check.assertEqual(v1.push(event)["reference"], bill)
    frappe.db.commit()
    check.assertEqual(counts(), after)
    check.assertFalse(frappe.db.exists(recovery.UPLOAD, event["id"]))
    for dt in ("Sales Invoice", "Payment Entry", "Mobile Sync Transaction", "Stock Ledger Entry"):
        check.assertEqual(after[dt] - before[dt], 1)
    check.assertGreater(after["Payment Ledger Entry"], before["Payment Ledger Entry"])
    check.assertEqual(frappe.get_all("Stock Ledger Entry", filters={"voucher_no": bill}, pluck="actual_qty"), [-2])
    check.assertEqual(frappe.db.get_value("Sales Invoice", bill, "docstatus"), 1)
    payment = frappe.db.get_value("Payment Entry", {"docstatus": 1})
    for voucher in (bill, payment):
        entries = frappe.get_all("GL Entry", filters=dict(voucher_no=voucher, is_cancelled=0),
                                 fields=["debit", "credit"])
        check.assertGreater(sum(row.debit for row in entries), 0)
        check.assertEqual(sum(row.debit for row in entries), sum(row.credit for row in entries))
    print("PASS rollback, three concurrent writers, post-commit replay, balanced GL, one stock deduction")
    # Exit the process without returning the second invoice receipt.
    second = route.event("sale", route.sale(1))
    recovery.backup_pending(second)
    frappe.db.commit()
    frappe.destroy()
    child = subprocess.run(
        [sys.executable, "-c", """
import json, os, sys
import frappe
from newsis_field_sales import pilot
from newsis_field_sales.api import v1
frappe.init(site='sales-test.local', sites_path=os.path.abspath('sites'))
pilot.guard()
frappe.connect()
frappe.set_user(pilot.REP_USER)
v1.push(json.load(sys.stdin))
frappe.db.commit()
os._exit(71)
"""],
        input=json.dumps(second), text=True, timeout=90, check=False,
    )
    check.assertEqual(child.returncode, 71)
    connect()
    committed = counts()
    for dt in ("Sales Invoice", "Payment Entry", "Mobile Sync Transaction", "Stock Ledger Entry"):
        check.assertEqual(committed[dt] - after[dt], 1)
    check.assertTrue(v1.push(second)["reference"])
    frappe.db.commit()
    check.assertEqual(counts(), committed)
    print("PASS process exit after commit, original receipt recovered")
    # Race two different payment UUIDs against the same remaining debt.
    delta = compete([route.event("payment", dict(
        customerId=route.customer, amount=route.rate, method="Cash",
        allocations=[dict(invoiceId=event["id"], amount=route.rate)],
    )) for _ in range(2)])
    check.assertEqual(delta["Payment Entry"], 1)
    check.assertEqual(delta["Sales Invoice"], 0)
    check.assertEqual(delta["Stock Ledger Entry"], 0)
    check.assertEqual(frappe.db.get_value("Sales Invoice", bill, "outstanding_amount"), 0)
    print("PASS competing collections, one payment and one review")
    shared_route_race(route)
    left = catalog.inventory(pilot.WAREHOUSE)[route.sku]
    check.assertGreater(left, 0)
    delta = compete([route.event("sale", dict(route.sale(left), cash=left * route.rate)) for _ in range(2)])
    for dt in ("Sales Invoice", "Payment Entry", "Mobile Sync Transaction", "Stock Ledger Entry"):
        check.assertEqual(delta[dt], 1)
    check.assertEqual(catalog.inventory(pilot.WAREHOUSE)[route.sku], 0)
    print("PASS competing sales, one invoice and one review, final vehicle stock zero")
    frappe.destroy()


if __name__ == "__main__":
    main()
