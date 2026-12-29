"""Medusa editor. Web and private worker saves use the same ERPNext transaction."""
import base64
import hashlib
import io
import json
import re
from decimal import Decimal

import frappe
from frappe.utils import today


def authorize():
    if frappe.session.user == "Guest" or not set(frappe.get_roles()).intersection(
        {"System Manager", "Stock Manager", "Item Manager"}
    ):
        frappe.throw(frappe._("Sign in with catalogue management access."), frappe.PermissionError)
    for dt in ("Item", "Item Price", "Item Group", "Item Attribute"):
        frappe.has_permission(dt, "read", throw=True)


def require(condition, message):
    if not condition:
        frappe.throw(message)


def text(value, limit=140, optional=False):
    require(isinstance(value, str) and len(value) <= limit and (optional or value.strip()),
            "Check the product fields and their lengths.")
    return value.strip()


def current_price(item, lock):
    rows = frappe.get_list("Item Price", filters=dict(item_code=item.name, price_list="RETAIL",
        currency="LKR", uom=item.stock_uom), fields=["name", "valid_from", "valid_upto",
        "packing_unit", "customer", "batch_no"], limit_page_length=0, order_by="valid_from desc")
    active = [r for r in rows if not r.customer and not r.batch_no and (r.packing_unit or 0) <= 1
              and (not r.valid_from or str(r.valid_from) <= today())
              and (not r.valid_upto or str(r.valid_upto) >= today())]
    require(len(active) < 2 or active[0].valid_from != active[1].valid_from,
            "Resolve conflicting RETAIL prices in ERPNext first.")
    if active:
        return document("Item Price", active[0].name, lock)


def document(dt, name, lock):
    doc = frappe.get_doc(dt, name, for_update=lock)
    doc.check_permission("read")
    return doc


def snapshot(code, lock=False):
    parent = document("Item", code, lock)
    require(parent.has_variants and parent.custom_qts_handle and
            [r.attribute for r in parent.attributes] == ["Size"], "Select a linked website template.")
    children = frappe.get_list("Item", filters={"variant_of": code}, pluck="name",
                               limit_page_length=0, order_by="name asc")
    require(children and len(children) == frappe.db.count("Item", {"variant_of": code}),
            "All sizes must be accessible to edit this product.")
    versions = [str(parent.modified), today()]
    rows, records = [], {}
    for sku in children:
        item = document("Item", sku, lock)
        price = current_price(item, lock)
        versions.extend([sku, str(item.modified), price.name if price else "", str(price.modified) if price else ""])
        records[sku] = (item, price)
        rows.append(dict(sku=sku, size=item.attributes[0].attribute_value,
                         price=format(Decimal(str(price.price_list_rate)), "f") if price else ""))
    data = dict(code=code, handle=parent.custom_qts_handle, title=parent.item_name,
                description=parent.description or "", group=parent.item_group, variants=rows,
                revision=hashlib.sha256(json.dumps(versions).encode()).hexdigest())
    return data, parent, records


def choices():
    sizes = document("Item Attribute", "Size", False).item_attribute_values
    groups = frappe.get_list("Item Group", filters={"is_group": 0}, pluck="name",
                             order_by="name asc", limit_page_length=0)
    return dict(groups=groups, sizes=[row.attribute_value for row in sizes])


@frappe.whitelist(methods=["POST"])
def load_product(code: str = ""):
    authorize()
    return dict(**choices(), product=snapshot(text(code))[0] if code else None)


def validate_rows(rows, options, existing):
    require(isinstance(rows, list) and 1 <= len(rows) <= 100, "Include at least one size.")
    result, sizes = {}, set()
    for row in rows:
        sku = text(row.get("sku"))
        size = text(row.get("size"))
        require(size in options["sizes"] and size not in sizes and sku not in result,
                "Select each Size and SKU only once.")
        sizes.add(size)
        if sku in existing:
            require(existing[sku][0].attributes[0].attribute_value == size, "Existing sizes cannot be reassigned.")
        else:
            require(re.fullmatch(r"[NT][0-9]{3}", sku) and not frappe.db.exists("Item", sku),
                    "Choose an unused N or T code with three digits.")
        amount = text(row.get("price"), 20)
        require(re.fullmatch(r"[0-9]{1,9}(?:[.][0-9]{1,2})?", amount) and Decimal(amount) > 0,
                "Enter a positive RETAIL price with at most two decimal places.")
        result[sku] = (size, Decimal(amount))
    require(existing.keys() <= result.keys(), "Retire existing sizes in ERPNext.")
    return result


def upload(photo, code):
    from PIL import Image

    frappe.has_permission("File", "create", throw=True)
    content = photo.read(10 * 1024 * 1024 + 1)
    require(len(content) <= 10 * 1024 * 1024, "Choose an image under 10 MB.")
    with Image.open(io.BytesIO(content)) as source:
        require(source.format in ("JPEG", "PNG", "WEBP") and source.width * source.height <= 25000000,
                "Use a JPEG, PNG or WebP up to 25 megapixels.")
        output = io.BytesIO()
        source.thumbnail((2000, 2000))
        source.save(output, "WEBP", quality=88)
    raw = output.getvalue()
    file = frappe.get_doc(doctype="File", file_name=hashlib.sha256(raw).hexdigest() + ".webp",
        content=raw, is_private=0, attached_to_doctype="Item", attached_to_name=code).insert()
    require(file.file_url.startswith("/files/"), "A public ERPNext image is required.")
    return file.file_url


@frappe.whitelist(methods=["POST"])
def save_product(payload: str):
    authorize()
    return apply_product(json.loads(payload), frappe.request.files.get("photo").stream if "photo" in frappe.request.files else None)


def apply_product(data, photo):
    handle = text(data.get("handle"), 110)
    require(re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", handle), "Use a lowercase hyphenated handle.")
    title = text(data.get("title"), 120)
    description = text(data.get("description"), 20000, True)
    group = text(data.get("group"))
    # Serialize editor submissions, including two creates for the same handle.
    document("Item Attribute", "Size", True)
    options = choices()
    require(group in options["groups"], "Choose an available Item Group.")
    common = dict(stock_uom="Pcs", sales_uom="Pcs", item_group=group, is_stock_item=1,
                  is_sales_item=1, is_purchase_item=0, variant_based_on="Item Attribute")
    code = data.get("code")
    if code:
        before, parent, existing = snapshot(text(code), True)
        require(before["revision"] == data.get("revision") and before["handle"] == handle,
                "The ERPNext product changed. Reload and review the latest details.")
    else:
        code = "NEWSIS-" + handle.upper()
        require(not frappe.db.exists("Item", code) and not frappe.db.exists("Item", {"custom_qts_handle": handle}),
                "This product already exists. Refresh Products before retrying.")
        existing = {}
        parent = frappe.get_doc(doctype="Item", item_code=code, has_variants=1,
            custom_qts_handle=handle, attributes=[dict(attribute="Size")], **common)
    variants = validate_rows(data.get("variants"), options, existing)
    require(photo or existing, "Choose a public product photo.")
    previous = parent.image
    old_title = parent.item_name
    parent.item_name, parent.description, parent.item_group = title, description, group
    if not existing:
        parent.insert()
        require(parent.name == code, "Check ERPNext Item naming settings.")
    if photo:
        parent.image = upload(photo, code)
    parent.save()
    for sku, (size, amount) in variants.items():
        if sku in existing:
            item, price = existing[sku]
            # Template saves may propagate fields to variants.
            item.reload()
            if photo and item.image == previous:
                item.image = parent.image
            if item.item_name == f"{old_title} - {size}":
                item.item_name = f"{title} - {size}"
            item.item_group = group
            item.save()
        else:
            item = frappe.get_doc(doctype="Item", item_code=sku, item_name=f"{title} - {size}",
                variant_of=code, image=parent.image, description=description,
                attributes=[dict(attribute="Size", attribute_value=size)], **common).insert()
            require(item.name == sku, "Check ERPNext SKU naming settings.")
            price = None
        if price and Decimal(str(price.price_list_rate)) == amount:
            continue
        if price and str(price.valid_from) == today():
            price.price_list_rate = float(amount)
            price.save()
        else:
            frappe.get_doc(doctype="Item Price", item_code=sku, price_list="RETAIL",
                uom=item.stock_uom, valid_from=today(), price_list_rate=float(amount)).insert()
    return dict(code=code, handle=handle)


def process_job(job_id, task):
    """Private worker only. The receipt and Item changes commit together."""
    from newsis_sidebar.commerce import lookup, record

    authorize()
    product = task.get("product")
    code = task.get("code")
    if not product:
        return load_product(code or "")
    require(re.fullmatch(r"[a-f0-9]{64}", job_id), "Invalid catalogue request.")
    require(product.get("code") == code, "Check the linked website template.")
    key = "catalogue-" + job_id
    # Also serializes an old consumer completing after a lease expires.
    document("Item Attribute", "Size", True)
    receipt = lookup(key)
    if receipt:
        details = json.loads(receipt.details)
        require(details["fingerprint"] == task["fingerprint"] and details["actor"] == task["actor"],
                "This request has already been used.")
        return details["result"]
    photo = io.BytesIO(base64.b64decode(task["photo"], validate=True)) if task.get("photo") else None
    result = apply_product(product, photo)
    record(key, "Catalogue", task["requestId"], "Saved", target=document("Item", result["code"], False),
           details=dict(actor=task["actor"], result=result, fingerprint=task["fingerprint"]))
    return result
