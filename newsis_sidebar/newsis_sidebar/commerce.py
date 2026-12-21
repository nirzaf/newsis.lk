"""QTS Commerce projection. Only called by the private bench worker."""

from collections import Counter
from decimal import Decimal
import hashlib
import json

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


def customer(c):
    email = (c.get("email") or "").strip().lower()
    if not email or not frappe.utils.validate_email_address(email):
        raise ValueError("Missing valid customer email")
    key = "customer-" + c["id"]
    email_key = "email-" + digest(email)
    mapped, by_email = lookup(key), lookup(email_key)
    if by_email and by_email.state == "Retired":
        raise ValueError("Former email requires review")
    if mapped and by_email and mapped.target != by_email.target:
        raise ValueError("Conflicting customer identities")
    name = (
        " ".join(filter(None, [c.get("first_name"), c.get("last_name")])).strip()
        or email
    )
    prior = mapped or by_email
    if prior:
        doc = frappe.get_doc("Customer", prior.target)
        if doc.disabled:
            raise ValueError("Disabled customer")
    else:
        # Never attach an order to an existing ERP customer by display name.
        if (
            frappe.db.exists("Customer", {"email_id": email})
            or frappe.db.exists("Contact Email", {"email_id": email})
            or frappe.db.exists("Customer", {"customer_name": name})
        ):
            raise ValueError("Customer match requires review")
        doc = frappe.get_doc(
            dict(
                doctype="Customer",
                customer_name=name,
                customer_type="Individual",
                customer_group="RETAIL",
                territory="Sri Lanka",
                email_id=email,
                mobile_no=c.get("phone"),
            )
        )
        doc.insert()
    # Keep an existing Contact linked. Never replace a verified address on a different customer.
    if mapped and (doc.email_id or "").lower() != email:
        if by_email or frappe.db.exists("Contact Email", {"email_id": email}):
            raise ValueError("Email change requires review")
        contact = frappe.get_doc("Contact", doc.customer_primary_contact)
        primary = [x for x in contact.email_ids if x.is_primary]
        if len(primary) != 1 or primary[0].email_id.lower() != doc.email_id.lower():
            raise ValueError("Contact change requires review")
        record(
            "email-" + digest(doc.email_id.lower()),
            "Identity",
            c["id"],
            "Retired",
            target=doc,
        )
        primary[0].email_id = email
        contact.save()
        doc.reload()
        doc.email_id = email
        doc.save()
    if mapped and name != email and doc.customer_name != name:
        doc.customer_name = name
        doc.save()
    if mapped and c.get("phone") and c["phone"] != doc.mobile_no:
        contact = frappe.get_doc("Contact", doc.customer_primary_contact)
        nums = [x for x in contact.phone_nos if x.is_primary_mobile_no]
        if len(nums) == 1:
            nums[0].phone = c["phone"]
        elif not nums:
            contact.append("phone_nos", dict(phone=c["phone"], is_primary_mobile_no=1))
        else:
            raise ValueError("Mobile change requires review")
        contact.save()
        doc.reload()
        doc.mobile_no = c["phone"]
        doc.save()
    record(
        key,
        "Customer",
        c["id"],
        "Linked",
        target=doc,
        details={"profile": digest([name, email, c.get("phone")])},
    )
    if not by_email:
        record(email_key, "Identity", c["id"], "Linked", target=doc)
    return doc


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
                    if old and (old.order_id != o["id"] or money(old.amount) != value):
                        raise ValueError("Conflicting settlement")
                    if not old:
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


def shipping_address(address, buyer):
    if not address.get("address_1") or not address.get("city"):
        return None
    values = dict(
        address_line1=address["address_1"],
        address_line2=address.get("address_2"),
        city=address["city"],
        state=address.get("province"),
        pincode=address.get("postal_code"),
        phone=address.get("phone"),
        country="Sri Lanka",
    )
    key = "address-" + digest([buyer.name, values])
    linked = lookup(key)
    if linked:
        return linked.target
    doc = frappe.get_doc(
        dict(
            doctype="Address",
            address_type="Shipping",
            address_title=buyer.customer_name,
            links=[dict(link_doctype="Customer", link_name=buyer.name)],
            **values,
        )
    )
    doc.insert()
    record(key, "Address", key, "Linked", target=doc)
    return doc.name


def new_sale(o, buyer):
    company = frappe.db.get_value("Company", {"abbr": "NCH"}, "name")
    original = o.get("summary", {}).get("original_order_total", o["total"])
    so = frappe.get_doc(
        dict(
            doctype="Sales Order",
            company=company,
            customer=buyer.name,
            shipping_address_name=shipping_address(
                o.get("shipping_address") or {}, buyer
            ),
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
    for x in o["items"]:
        count = qty(x["quantity"])
        sku = x["variant_sku"]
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
    so = frappe.get_doc("Sales Order", prior.target) if prior and prior.target else None
    if o["status"] == "canceled":
        if so and so.docstatus == 1:
            for f in o["fulfillments"]:
                link = lookup("delivery-" + f["id"])
                if link and f.get("canceled_at"):
                    dn = frappe.get_doc("Delivery Note", link.target)
                    if dn.docstatus == 1:
                        dn.cancel()
                    record(link.name, "Delivery", f["id"], "Canceled", oid, dn)
            so.cancel()
        record("order-" + oid, "Order", oid, "Canceled", oid, so)
        record("cancel-" + oid, "Cancellation", oid, "Applied", oid, so)
        return
    address = o.get("shipping_address") or {}
    if address.get("country_code") not in (None, "lk"):
        raise ValueError("Destination requires review")
    if not prior:
        customer_id = o.get("customer_id") or "guest-" + digest(o["email"].lower())
        link = lookup("customer-" + customer_id)
        buyer = (
            frappe.get_doc("Customer", link.target)
            if link
            else customer(
                dict(
                    id=customer_id,
                    email=o["email"],
                    first_name=address.get("first_name"),
                    last_name=address.get("last_name"),
                    phone=address.get("phone"),
                )
            )
        )
        so = new_sale(o, buyer)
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
    for line, x in items.items():
        row = index[mapping[line]]
        if row.item_code != x["variant_sku"] or qty(row.qty) != qty(x["quantity"]):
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
        {"lines": mapping},
    )
    movements(so, o, returns, mapping)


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
                dn = frappe.get_doc("Delivery Note", prior.target)
                if dn.docstatus == 1:
                    dn.cancel()
                record(key, "Delivery", f["id"], "Canceled", oid, dn)
            continue
        if prior:
            dn = frappe.get_doc("Delivery Note", prior.target)
            if dn.docstatus != 1:
                raise ValueError("Delivery conflict")
        else:
            counts = Counter()
            for i in f["items"]:
                counts[mapping[i["line_item_id"]]] += qty(i["quantity"])
            dn = make_delivery_note(so.name)
            dn.set("items", [i for i in dn.items if counts[i.so_detail]])
            if not counts or set(counts) != {i.so_detail for i in dn.items}:
                raise ValueError("Delivery mismatch")
            for i in dn.items:
                if counts[i.so_detail] > i.qty:
                    raise ValueError("Excess fulfillment")
                i.qty = counts[i.so_detail]
            dn.insert()
            dn.submit()
            record(key, "Delivery", f["id"], "Applied", oid, dn)
        deliveries.append(dn)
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
        record(
            "return-" + r["id"],
            "Return",
            r["id"],
            r["status"],
            oid,
            so,
            details={
                "received": dict(remaining),
                "requested": {x["item_id"]: x["quantity"] for x in r["items"]},
            },
        )
        for dn in deliveries:
            if not any(remaining.values()):
                break
            key = "receipt-" + r["id"] + "-" + dn.name
            previous = lookup(key)
            if previous:
                for line, n in json.loads(previous.details).items():
                    remaining[line] -= n
            if not any(remaining.values()):
                continue
            if previous and any(remaining[i.so_detail] > 0 for i in dn.items):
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
