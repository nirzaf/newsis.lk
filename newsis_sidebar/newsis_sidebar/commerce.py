"""QTS Commerce projection. Only called by the private bench worker."""

from collections import Counter
from decimal import Decimal
import hashlib
import json
import re

import frappe
from frappe.utils import today
from erpnext.selling.doctype.sales_order.sales_order import make_delivery_note
from erpnext.controllers.sales_and_purchase_return import make_return_doc

WAREHOUSE = "FINISHED GOODS STORES - NCH"
LOG = "QTS Sync Record"


def install():
    denied = dict.fromkeys(
        ("write", "create", "delete", "share", "export", "email", "print", "report"), 0
    )
    if frappe.db.exists("DocType", LOG):
        doc = frappe.get_doc("DocType", LOG)
        if not doc.custom or doc.module != "Newsis Sidebar":
            raise ValueError("Unexpected audit DocType")
        if any(p.get(field) for p in doc.permissions for field in denied):
            for permission in doc.permissions:
                permission.update(denied)
            doc.save()
            frappe.db.commit()
        return
    fields = [
        ("sync_key", "Data"),
        ("kind", "Data"),
        ("state", "Data"),
        ("source_id", "Data"),
        ("order_id", "Data"),
        ("amount", "Currency"),
        ("currency", "Data"),
        ("target_type", "Link"),
        ("target", "Dynamic Link"),
        ("fingerprint", "Data"),
        ("details", "Long Text"),
    ]
    doc = frappe.get_doc(
        dict(
            doctype="DocType",
            name=LOG,
            module="Newsis Sidebar",
            custom=1,
            autoname="field:sync_key",
            track_changes=1,
            allow_rename=0,
            permissions=[
                dict(role=role, read=1, **denied)
                for role in ("System Manager", "Accounts Manager", "Sales Manager")
            ],
        )
    )
    for key, fieldtype in fields:
        options = {
            "amount": "currency",
            "target_type": "DocType",
            "target": "target_type",
        }.get(key)
        doc.append(
            "fields",
            dict(
                fieldname=key,
                fieldtype=fieldtype,
                options=options,
                label=key.replace("_", " ").title(),
                reqd=int(key == "sync_key"),
                unique=int(key == "sync_key"),
                search_index=int(key in ("order_id", "state")),
                in_list_view=int(
                    key in ("kind", "state", "order_id", "amount", "target")
                ),
            ),
        )
    doc.insert()
    frappe.db.commit()


def digest(value):
    return hashlib.sha256(
        json.dumps(value, sort_keys=True, default=str).encode()
    ).hexdigest()


def lookup(key):
    return frappe.get_doc(LOG, key) if frappe.db.exists(LOG, key) else None


def record(
    key, kind, source, state, order=None, target=None, amount=None, details=None
):
    data = dict(
        kind=kind,
        source_id=source,
        state=state,
        order_id=order,
        target_type=target.doctype if target else None,
        target=target.name if target else None,
        amount=amount,
        currency="LKR" if amount is not None else None,
        details=json.dumps(details, sort_keys=True) if details else None,
    )
    doc = lookup(key)
    if doc and order and doc.order_id and doc.order_id != order:
        raise ValueError("Source reference belongs to another order")
    fingerprint = digest(data)
    if doc and doc.fingerprint == fingerprint:
        return doc
    if not doc:
        doc = frappe.new_doc(LOG)
        doc.sync_key = key
    doc.update(data)
    doc.fingerprint = fingerprint
    doc.save()
    return doc


def retail_active():
    # Release installs the additive channel schema before activating its dedicated page.
    return frappe.db.exists("Page", "website-retail") and frappe.db.has_column(
        "Customer", "custom_newsis_channel"
    )


def check_buyer(doc):
    if retail_active() and (
        doc.customer_group != "Website Retail"
        or doc.get("custom_newsis_channel") != "Website"
    ):
        raise ValueError("Website identity requires review")


WEB_PARTY = "NEWSIS Website Retail"
PARTY_KEY = "newsis-website-retail-party"


def website_party():
    """One system-owned party. Never adopt or rename an existing customer."""
    active = retail_active()
    group = "Website Retail" if active else "RETAIL"
    if not active and not (
        frappe.local.site == "preview.local" and frappe.conf.mute_emails
    ):
        raise ValueError("Install the Website Retail channel before syncing orders")
    link = lookup(PARTY_KEY)
    if not link:
        if not frappe.db.get_value("Customer Group", group, "name", for_update=True):
            raise ValueError("Missing website customer group")
        if frappe.db.exists("Customer", WEB_PARTY) or frappe.db.exists(
            "Customer", {"customer_name": WEB_PARTY}
        ):
            raise ValueError("Reserved website customer name requires review")
        party = frappe.get_doc(
            doctype="Customer",
            customer_name=WEB_PARTY,
            customer_type="Company",
            customer_group=group,
            territory="Sri Lanka",
        )
        party.flags.newsis_verified_retail = True
        party.insert(set_name=WEB_PARTY)
        link = record(PARTY_KEY, "Website party", PARTY_KEY, "Linked", target=party)
    if (
        link.kind != "Website party"
        or link.state != "Linked"
        or link.target_type != "Customer"
        or link.target != WEB_PARTY
        or link.source_id != PARTY_KEY
    ):
        raise ValueError("Invalid website party link")
    party = frappe.get_doc("Customer", WEB_PARTY)
    check_buyer(party)
    if (
        party.disabled
        or party.customer_name != WEB_PARTY
        or party.customer_group != group
        or party.customer_type != "Company"
        or party.email_id
        or party.mobile_no
        or party.customer_primary_contact
        or party.customer_primary_address
        or frappe.db.exists(
            "Dynamic Link",
            {
                "link_doctype": "Customer",
                "link_name": WEB_PARTY,
                "parenttype": ["in", ["Address", "Contact"]],
            },
        )
    ):
        raise ValueError(
            "The website party must be active and have no personal details"
        )
    return party


def provision_website_party():
    """Operator entry point. Bench commits only after all checks pass."""
    if frappe.session.user != "Administrator":
        raise frappe.PermissionError
    return website_party().name


def money(x):
    n = Decimal(str(x))
    if not n.is_finite() or n < 0 or n != n.quantize(Decimal("0.01")):
        raise ValueError("Invalid amount")
    return n


def qty(x):
    n = Decimal(str(x))
    if not n.is_finite() or n < 0 or int(n) != n:
        raise ValueError("Invalid quantity")
    return int(n)


def item_code_aliases(codes):
    """Resolve historical Medusa SKUs only after the ERP Item rename."""
    candidates = {
        code: code[0] + "0" + code[1:]
        for code in codes
        if isinstance(code, str) and re.fullmatch(r"[NT][0-9]{3}", code)
    }
    if not candidates:
        return {}
    # Include disabled items too. An existing old name must never be redirected.
    names = set(
        frappe.get_all(
            "Item",
            filters={"name": ["in", [*candidates, *candidates.values()]]},
            pluck="name",
        )
    )
    return {
        old: new for old, new in candidates.items() if old not in names and new in names
    }


def remap_counts(counts, aliases):
    """Combine old and current keys without discarding either quantity."""
    result = Counter()
    for code, count in counts.items():
        result[aliases.get(code, code)] += count
    return result


def payment_events(o):
    for collection in o.get("payment_collections") or []:
        for p in collection.get("payments") or []:
            if p["currency_code"].lower() != "lkr":
                raise ValueError("Unexpected payment currency")
            for kind, events in [
                ("Capture", p.get("captures")),
                ("Refund", p.get("refunds")),
            ]:
                for event in events or []:
                    key = kind.lower() + "-" + event["id"]
                    value = money(event["amount"])
                    old = lookup(key)
                    if old:
                        details = json.loads(old.details)
                        if (
                            old.kind != kind or old.source_id != event["id"]
                            or old.order_id != o["id"] or money(old.amount) != value
                            or details.get("payment") != p["id"]
                            or details.get("provider") != p.get("provider_id")
                            or (details.get("confirmed_by") and details["confirmed_by"] != event.get("created_by"))
                        ):
                            raise ValueError("Conflicting settlement")
                    else:
                        record(
                            key,
                            kind,
                            event["id"],
                            "Pending review",
                            o["id"],
                            amount=float(value),
                            details={
                                "payment": p["id"],
                                "provider": p.get("provider_id"),
                                "at": event.get("created_at"),
                            },
                        )
            state = (
                "Canceled"
                if p.get("canceled_at")
                else "Captured"
                if p.get("captures")
                else "Authorized"
            )
            record(
                "payment-" + p["id"],
                "Payment",
                p["id"],
                state,
                o["id"],
                amount=float(money(p["amount"])),
            )


def new_sale(o, buyer, aliases=None):
    check_buyer(buyer)
    company = frappe.db.get_value("Company", {"abbr": "NCH"}, "name")
    original = o.get("summary", {}).get("original_order_total", o["total"])
    so = frappe.get_doc(
        dict(
            doctype="Sales Order",
            company=company,
            customer=buyer.name,
            selling_price_list="RETAIL",
            currency="LKR",
            po_no=o["id"],
            transaction_date=today(),
            delivery_date=today(),
            ignore_pricing_rule=1,
            set_warehouse=WAREHOUSE,
            disable_rounded_total=1,
            order_type="Sales",
        )
    )
    if frappe.db.exists("Sales Order", {"po_no": o["id"]}):
        raise ValueError("Existing unlinked order")
    if money(o.get("tax_total", 0)) or o.get("credit_lines"):
        raise ValueError("Tax or credit allocation requires review")
    if aliases is None:
        aliases = item_code_aliases(x["variant_sku"] for x in o["items"])
    for x in o["items"]:
        count = qty(x["quantity"])
        sku = aliases.get(x["variant_sku"], x["variant_sku"])
        if (
            not count
            or not sku
            or not frappe.db.exists(
                "Item", {"name": sku, "disabled": 0, "is_sales_item": 1}
            )
        ):
            raise ValueError("Unmapped order line")
        amount = money(x["total"])
        if x.get("detail", {}).get("return_received_quantity"):
            if o["discount_total"]:
                raise ValueError("Returned discounted order requires review")
            amount = money(x["unit_price"]) * count
        so.append(
            "items",
            dict(
                item_code=sku,
                qty=count,
                rate=float(amount / count),
                warehouse=WAREHOUSE,
                delivery_date=today(),
                is_free_item=int(not amount),
            ),
        )
    if money(o["shipping_total"]):
        so.append(
            "taxes",
            dict(
                charge_type="Actual",
                account_head="Service - NCH",
                description="Shipping",
                tax_amount=float(money(o["shipping_total"])),
            ),
        )
    so.insert()
    if buyer.name == WEB_PARTY and any(
        so.get(key)
        for key in (
            "customer_address",
            "shipping_address_name",
            "contact_person",
            "contact_mobile",
            "contact_email",
            "address_display",
            "shipping_address",
        )
    ):
        raise ValueError("Unexpected personal details on website order")
    if money(so.grand_total) != money(original):
        raise ValueError("Order totals differ")
    so.submit()
    return so


def sync_order(o, returns):
    if o.get("is_draft_order"):
        return
    oid = o["id"]
    if o["currency_code"].lower() != "lkr":
        raise ValueError("Unexpected currency")
    prior = lookup("order-" + oid)
    # Keep any historical location snapshot unchanged on replay. New
    # projections contain only operational references and status.
    metadata = dict(
        display_id=o.get("display_id"),
        fulfillment_status=o.get("fulfillment_status"),
        payment_status=o.get("payment_status"),
    )
    so = frappe.get_doc("Sales Order", prior.target) if prior and prior.target else None
    if prior and (
        prior.kind != "Order"
        or prior.source_id != oid
        or prior.order_id != oid
        or (prior.target and (prior.target_type != "Sales Order" or so.po_no != oid))
    ):
        raise ValueError("Website order link requires review")
    if prior and prior.details:
        previous = json.loads(prior.details)
        for field in ("city", "district"):
            if field in previous:
                metadata[field] = previous[field]
    if o["status"] == "canceled":
        if so and so.docstatus not in (1, 2):
            raise ValueError("Order state conflict")
        if so and so.docstatus == 1:
            for f in o["fulfillments"]:
                link = lookup("delivery-" + f["id"])
                if link and f.get("canceled_at"):
                    dn = linked_delivery(link, oid, so)
                    if dn.docstatus == 1:
                        dn.cancel()
                    record(link.name, "Delivery", f["id"], "Canceled", oid, dn)
            # Cancelling a Delivery Note updates its Sales Order in this transaction.
            so.reload()
            so.cancel()
        record("order-" + oid, "Order", oid, "Canceled", oid, so, details=metadata)
        record("cancel-" + oid, "Cancellation", oid, "Applied", oid, so)
        return
    address = o.get("shipping_address") or {}
    if address.get("country_code") not in (None, "lk"):
        raise ValueError("Destination requires review")
    aliases = item_code_aliases(x["variant_sku"] for x in o["items"])
    if not prior:
        so = new_sale(o, website_party(), aliases)
    if not so or so.docstatus != 1:
        raise ValueError("Order state conflict")
    items = {x["id"]: x for x in o["items"]}
    if len(items) != len(so.items) or len(items) != len(o["items"]):
        raise ValueError("Order line count changed")
    mapping = (
        json.loads(prior.details)["lines"]
        if prior
        else dict(zip(items, [i.name for i in so.items]))
    )
    index = {row.name: row for row in so.items}
    if mapping.keys() != items.keys() or set(mapping.values()) != index.keys():
        raise ValueError("Order line mapping changed")
    for line, x in items.items():
        row = index[mapping[line]]
        sku = aliases.get(x["variant_sku"], x["variant_sku"])
        if row.item_code != sku or qty(row.qty) != qty(x["quantity"]):
            raise ValueError("Order amendment requires review")
    if not returns and money(o["total"]) != money(so.grand_total):
        raise ValueError("Order value change requires review")
    record(
        "order-" + oid,
        "Order",
        oid,
        o["status"],
        oid,
        so,
        float(money(so.grand_total)),
        {"lines": mapping, **metadata},
    )
    movements(so, o, returns, mapping)
    if not prior and "newsis_field_sales" in frappe.get_installed_apps():
        from newsis_field_sales.customer_sms import website_order

        website_order(so, address.get("phone"), o.get("display_id"))


def linked_delivery(link, oid, so):
    # Multiple orders share the same party, so the party is never proof of ownership.
    if (
        link.order_id != oid
        or link.target_type != "Delivery Note"
        or link.kind != "Delivery"
    ):
        raise ValueError("Delivery link requires review")
    dn = frappe.get_doc("Delivery Note", link.target)
    if (
        dn.customer != so.customer
        or not dn.items
        or any(i.against_sales_order != so.name for i in dn.items)
    ):
        raise ValueError("Delivery belongs to another order")
    return dn


def _prior_movements(oid, so, deliveries):
    """Validate the order's posted stock documents against the complete snapshot."""
    links = frappe.get_all(
        LOG,
        filters={"order_id": oid, "kind": ["in", ["Delivery", "Return receipt"]]},
        fields=["name", "kind", "state", "source_id", "target_type", "target", "details"],
    )
    active = {dn.name for dn in deliveries}
    received = {}
    seen = set()
    for receipt in links:
        if receipt.kind == "Delivery":
            if receipt.state == "Applied" and receipt.target not in active:
                raise ValueError("Applied delivery missing")
            continue
        if receipt.target_type != "Delivery Note" or not receipt.target:
            raise ValueError("Invalid return receipt")
        ret = frappe.get_doc("Delivery Note", receipt.target)
        if (
            ret.docstatus != 1 or not ret.is_return or ret.return_against not in active
            or ret.customer != so.customer or not ret.items
            or receipt.name != "receipt-" + receipt.source_id + "-" + ret.return_against
        ):
            raise ValueError("Return receipt requires review")
        actual = Counter()
        for i in ret.items:
            if i.against_sales_order != so.name or i.warehouse != WAREHOUSE:
                raise ValueError("Return receipt mismatch")
            actual[i.so_detail] += qty(-i.qty)
        if dict(actual) != json.loads(receipt.details):
            raise ValueError("Return receipt mismatch")
        received.setdefault(receipt.source_id, Counter()).update(actual)
        seen.add(receipt.name)
    return received, seen


def movements(so, o, returns, mapping):
    oid = o["id"]
    deliveries = []
    for f in sorted(o["fulfillments"], key=lambda a: a["id"]):
        if f.get("is_return") or f.get("return_id"):
            continue
        key = "delivery-" + f["id"]
        prior = lookup(key)
        if f.get("canceled_at"):
            if prior:
                dn = linked_delivery(prior, oid, so)
                if dn.docstatus == 1:
                    dn.cancel()
                record(key, "Delivery", f["id"], "Canceled", oid, dn)
            continue
        counts = Counter()
        for i in f["items"]:
            counts[mapping[i["line_item_id"]]] += qty(i["quantity"])
        if not counts or not all(counts.values()):
            raise ValueError("Delivery mismatch")
        if prior:
            dn = linked_delivery(prior, oid, so)
            actual = Counter()
            for i in dn.items:
                actual[i.so_detail] += qty(i.qty)
            if dn.docstatus != 1 or counts != actual:
                raise ValueError("Delivery conflict")
        else:
            dn = make_delivery_note(so.name)
            dn.set("items", [i for i in dn.items if counts[i.so_detail]])
            if set(counts) != {i.so_detail for i in dn.items}:
                raise ValueError("Delivery mismatch")
            for i in dn.items:
                if counts[i.so_detail] > i.qty:
                    raise ValueError("Excess fulfillment")
                i.qty = counts[i.so_detail]
            dn.insert()
            dn.submit()
            record(key, "Delivery", f["id"], "Applied", oid, dn)
        deliveries.append(dn)
    # A later delivery can sort before the one that already received a return.
    # Subtract all verified receipts before allocating any newly received units.
    received, seen = _prior_movements(oid, so, deliveries)
    if received.keys() - {r["id"] for r in returns}:
        raise ValueError("Received return missing")
    for r in sorted(returns, key=lambda x: x["id"]):
        if r["order_id"] != oid:
            raise ValueError("Return order mismatch")
        remaining = Counter()
        for item in r["items"]:
            if item.get("damaged_quantity"):
                raise ValueError("Damaged stock requires inspection")
            n = qty(item.get("received_quantity") or 0)
            if n:
                remaining[mapping[item["item_id"]]] += n
        if remaining and (r["status"] == "canceled" or r.get("canceled_at")):
            raise ValueError("Canceled return has received stock")
        original = dict(remaining)
        remaining.subtract(received.get(r["id"], {}))
        if any(n < 0 for n in remaining.values()):
            raise ValueError("Return quantities conflict")
        record(
            "return-" + r["id"],
            "Return",
            r["id"],
            r["status"],
            oid,
            so,
            details={
                "received": original,
                "requested": {x["item_id"]: x["quantity"] for x in r["items"]},
            },
        )
        for dn in deliveries:
            if not any(remaining.values()):
                break
            key = "receipt-" + r["id"] + "-" + dn.name
            if key in seen and any(remaining[i.so_detail] > 0 for i in dn.items):
                raise ValueError("Incremental receipt needs review")
            if not any(remaining[i.so_detail] > 0 for i in dn.items):
                continue
            ret = make_return_doc("Delivery Note", dn.name)
            ret.set(
                "items",
                [i for i in ret.items if remaining[i.so_detail] > 0 and i.qty < 0],
            )
            if not ret.items:
                continue
            used = Counter()
            for i in ret.items:
                n = min(qty(-i.qty), remaining[i.so_detail])
                i.qty = -n
                i.warehouse = WAREHOUSE
                used[i.so_detail] += n
                remaining[i.so_detail] -= n
            ret.insert()
            ret.submit()
            record(
                key, "Return receipt", r["id"], "Applied", oid, ret, details=dict(used)
            )
        if any(remaining.values()):
            raise ValueError("Return quantities conflict")


def _check(condition, reason):
    if not condition:
        raise ValueError(reason)


def _receive(document, event, value):
    from erpnext.accounts.doctype.payment_entry.payment_entry import get_payment_entry

    account = "Cash - NCH"
    _check(
        frappe.db.exists(
            "Account",
            dict(
                name=account,
                account_type="Cash",
                company=document.company,
                account_currency="LKR",
                disabled=0,
                is_group=0,
            ),
        ),
        "Invalid cash account",
    )
    pe = get_payment_entry(
        document.doctype, document.name, bank_account=account, bank_amount=float(value)
    )
    pe.mode_of_payment = "Cash"
    pe.reference_no = event
    pe.paid_amount = pe.received_amount = float(value)
    _check(
        len(pe.references) == 1
        and pe.paid_to == account
        and pe.references[0].reference_name == document.name
        and value <= money(pe.references[0].outstanding_amount),
        "Payment allocation mismatch",
    )
    pe.references[0].allocated_amount = float(value)
    pe.insert()
    _check(
        not pe.unallocated_amount and not pe.difference_amount, "Unallocated capture"
    )
    pe.submit()
    return pe


def _invoice(so, advances):
    from erpnext.selling.doctype.sales_order.sales_order import make_sales_invoice

    _check(
        not frappe.db.exists(
            "Sales Invoice Item", {"sales_order": so.name, "docstatus": ["<", 2]}
        ),
        "Existing invoice requires review",
    )
    inv = make_sales_invoice(so.name)
    inv.update_stock = 0  # The Delivery Notes already moved stock.
    inv.disable_rounded_total = 1
    inv.allocate_advances_automatically = 0
    inv.only_include_allocated_payments = 1
    inv.set_advances()
    _check(
        {a.reference_name: money(a.allocated_amount) for a in inv.advances} == advances,
        "Advance allocation differs from captures",
    )
    inv.insert()
    _check(
        money(inv.grand_total) == money(so.grand_total) and not inv.update_stock,
        "Sales Invoice differs from order",
    )
    inv.submit()
    return inv


def reconcile_finance(order, placed, settlements, enabled):
    """One transaction per order. Never infer cash from authorization or paid status."""
    # Cancelled and draft orders also need a confirmed projection before their
    # previous finance state can be retired.
    _check(placed and settlements, "Missing order or settlement projection")
    oid = order["id"]
    key = "finance-" + oid
    captures = {}
    for collection in order.get("payment_collections") or []:
        for payment in collection.get("payments") or []:
            for event in payment.get("captures") or []:
                _check(event["id"] not in captures, "Duplicate capture in response")
                captures[event["id"]] = (event, payment)
    paid = order.get("payment_status") in (
        "captured",
        "partially_captured",
        "refunded",
        "partially_refunded",
    )
    if (
        not captures
        and not paid
        and (order.get("is_draft_order") or order["status"] == "canceled")
    ):
        _check(
            not frappe.db.exists(LOG, {"kind": "Capture", "order_id": oid}),
            "Capture disappeared",
        )
        if lookup(key):
            record(
                key,
                "Finance",
                oid,
                "Canceled" if order["status"] == "canceled" else "Draft",
                oid,
                details={"manual_only": True},
            )
        return
    _check(not order.get("is_draft_order"), "Captured draft order")
    link = lookup("order-" + oid)
    _check(
        link and link.target and order["status"] != "canceled",
        "Missing or canceled order",
    )
    so = frappe.get_doc("Sales Order", link.target, for_update=True)
    _check(
        so.docstatus == 1 and so.po_no == oid and so.currency == "LKR", "Order mismatch"
    )
    _check(so.status not in ("Closed", "On Hold"), "Inactive order")
    _check(not paid or captures, "Paid order missing captures")
    _check(
        order.get("payment_status") not in ("refunded", "partially_refunded")
        and not frappe.db.exists(LOG, {"kind": "Refund", "order_id": oid})
        and not any(i.returned_qty for i in so.items),
        "Refund or return requires review",
    )
    expected = money(so.grand_total)
    total = sum(money(e["amount"]) for e, _ in captures.values())
    _check(
        total <= expected
        and (
            not captures
            or order.get("payment_status") in ("captured", "partially_captured")
        )
        and (order.get("payment_status") != "captured" or total == expected),
        "Captured total differs from paid status",
    )
    fulfilled = Counter()
    for delivery in order["fulfillments"]:
        if (
            delivery.get("canceled_at")
            or delivery.get("is_return")
            or delivery.get("return_id")
        ):
            continue
        for item in delivery["items"]:
            fulfilled[item["line_item_id"]] += qty(item["quantity"])
    lines = json.loads(link.details)["lines"]
    delivered = {row.name: qty(row.delivered_qty) for row in so.items}
    _check(
        set(fulfilled) <= set(lines)
        and all(fulfilled[line] == delivered[target] for line, target in lines.items()),
        "Medusa fulfilment differs from ERP deliveries",
    )
    complete = all(row.delivered_qty == row.qty for row in so.items)
    invoice_key = "invoice-" + oid
    prior = lookup(invoice_key)
    inv = (
        frappe.get_doc("Sales Invoice", prior.target, for_update=True)
        if prior
        else None
    )
    if inv:
        _check(
            complete
            and inv.docstatus == 1
            and inv.customer == so.customer
            and prior.order_id == oid
            and prior.target_type == "Sales Invoice"
            and inv.items
            and all(i.sales_order == so.name for i in inv.items)
            and money(inv.grand_total) == expected,
            "Invoice conflict",
        )
    receipts = {}
    pending = []
    for cid, (event, payment) in captures.items():
        value = money(event["amount"])
        _check(
            not payment.get("canceled_at")
            and payment.get("provider_id") == "pp_system_default"
            and value > 0
            and str(event.get("created_by") or "").startswith("user_"),
            "Staff confirmation required",
        )
        audit = lookup("capture-" + cid)
        _check(
            audit
            and audit.order_id == oid
            and money(audit.amount) == value
            and json.loads(audit.details)["payment"] == payment["id"],
            "Capture mismatch",
        )
        if audit.target:
            pe = frappe.get_doc("Payment Entry", audit.target)
            _check(
                pe.docstatus == 1
                and pe.party == so.customer
                and pe.paid_to == "Cash - NCH"
                and money(pe.paid_amount) == value
                and pe.reference_no == cid
                and sum(
                    money(r.allocated_amount)
                    for r in pe.references
                    if r.reference_name == (inv or so).name
                )
                == value,
                "Receipt conflict",
            )
            receipts[pe.name] = value
        else:
            pending.append((event, audit, value))
    _check(
        set(
            frappe.get_all(
                LOG, filters=dict(kind="Capture", order_id=oid), pluck="source_id"
            )
        )
        == set(captures),
        "Capture disappeared",
    )
    # Never backfill reviewed orders when automatic posting is switched on.
    previous = lookup(key)
    if not enabled or (
        previous and json.loads(previous.details or "{}").get("manual_only")
    ):
        record(
            key,
            "Finance",
            oid,
            "Pending review" if pending or complete else "Awaiting fulfilment",
            oid,
            inv or so,
            float(total),
            {"manual_only": True},
        )
        return
    if complete and not inv:
        inv = _invoice(so, receipts)
        record(invoice_key, "Invoice", oid, "Submitted", oid, inv, float(expected))
    for event, audit, value in pending:
        cid = event["id"]
        _check(
            not frappe.db.exists(
                "Payment Entry", {"reference_no": cid, "docstatus": ["<", 2]}
            ),
            "Existing receipt requires review",
        )
        pe = _receive(inv or so, cid, value)
        details = json.loads(audit.details)
        details["confirmed_by"] = event["created_by"]
        record(audit.name, "Capture", cid, "Posted", oid, pe, float(value), details)
    (inv or so).reload()
    if inv:
        _check(
            money(inv.outstanding_amount) == expected - total,
            "Invoice balance mismatch",
        )
    else:
        _check(money(so.advance_paid) == total, "Sales Order advance mismatch")
    state = (
        ("Paid" if total == expected else "Outstanding")
        if inv
        else ("Advance" if total else "Awaiting fulfilment")
    )
    record(key, "Finance", oid, state, oid, inv or so, float(total))
