"""Disposable catalogue.localhost only. Run from bench/sites with newsis_sidebar on PYTHONPATH."""
import base64
import io
import json
from werkzeug.test import EnvironBuilder

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields
from PIL import Image
from werkzeug.datastructures import FileStorage
from newsis_sidebar.catalogue import load_product, process_job, save_product
from newsis_sidebar.commerce import install, lookup


def rejected(fn, exception=frappe.ValidationError):
    try:
        fn()
    except exception:
        return
    raise AssertionError("Expected rejection")


frappe.init(site="catalogue.localhost")
frappe.connect()
try:
    assert frappe.local.site == "catalogue.localhost" and not frappe.db.count("Item")
    if not frappe.db.exists("DocType", "QTS Sync Record"):
        install()
    create_custom_fields({"Item": [dict(fieldname="custom_qts_handle", fieldtype="Data",
        label="Online Product Handle", insert_after="description", no_copy=1)]})
    frappe.clear_cache(doctype="Item")
    if not frappe.db.exists("UOM", "Pcs"):
        frappe.get_doc(doctype="UOM", uom_name="Pcs", must_be_whole_number=1).insert()
    if not frappe.db.exists("Price List", "RETAIL"):
        frappe.get_doc(doctype="Price List", price_list_name="RETAIL", selling=1, currency="LKR").insert()
    if not frappe.db.exists("Item Attribute", "Size"):
        frappe.get_doc(doctype="Item Attribute", attribute_name="Size",
                       item_attribute_values=[dict(attribute_value="Small", abbr="S")]).insert()
    frappe.set_user("Guest")
    rejected(load_product, frappe.PermissionError)
    rejected(lambda: save_product("{}"), frappe.PermissionError)
    frappe.set_user("Administrator")
    if not frappe.db.exists("Item Group", "All Item Groups"):
        frappe.get_doc(doctype="Item Group", item_group_name="All Item Groups", is_group=1).insert()
    if not frappe.db.exists("Item Group", "Test group"):
        frappe.get_doc(doctype="Item Group", item_group_name="Test group", parent_item_group="All Item Groups", is_group=0).insert()
    options = load_product()
    size = options["sizes"][0]
    group = options["groups"][0]
    picture = io.BytesIO()
    Image.new("RGB", (32, 32), "green").save(picture, "PNG")
    picture.seek(0)
    photo = base64.b64encode(picture.getvalue()).decode()
    frappe.local.request = EnvironBuilder(method="POST", data={"photo": FileStorage(stream=picture, filename="test.png")}).get_request()
    row = dict(sku="N0999", size=size, price="12.50")
    data = dict(title="Fixture", group=group, handle="fixture", description="Sample", variants=[row])
    for bad in ("0", "-1", "12.345", "NaN"):
        rejected(lambda: save_product(json.dumps(dict(data, variants=[dict(row, price=bad)]))))
    rejected(lambda: save_product(json.dumps(dict(data, variants=[row, row]))))
    assert not frappe.db.count("Item")
    code = save_product(json.dumps(data))["code"]
    rejected(lambda: save_product(json.dumps(data)))
    frappe.local.request = EnvironBuilder(method="POST").get_request()
    assert frappe.db.count("Item") == 2
    assert frappe.db.get_value("Item", code, "image").startswith("/files/")
    edited = load_product(code)["product"]
    assert float(edited["variants"][0]["price"]) == 12.5
    edited["title"] = "Updated"
    edited["variants"][0]["price"] = "14.25"
    save_product(json.dumps(edited))
    rejected(lambda: save_product(json.dumps(edited)))
    latest = load_product(code)["product"]
    assert latest["title"] == "Updated" and float(latest["variants"][0]["price"]) == 14.25
    parent = frappe.get_doc("Item", code)
    parent.item_name = "From ERP"
    parent.save()
    rejected(lambda: save_product(json.dumps(latest)))
    assert load_product(code)["product"]["title"] == "From ERP"
    assert frappe.db.count("Item Price") == 1 and not frappe.db.count("Stock Ledger Entry")
    print("ERPNext creation, edit, ERP refresh, permissions, duplicate and stale protection passed")
    job = dict(actor="user_fixture", requestId="demo", fingerprint="1" * 64,
               product=dict(data, title="Background", handle="background", variants=[dict(row, sku="T0998")]),
               photo=photo)
    created = process_job("a" * 64, job)
    assert created == process_job("a" * 64, job)
    rejected(lambda: process_job("a" * 64, dict(job, actor="other")))
    rejected(lambda: process_job("a" * 64, dict(job, fingerprint="2" * 64)))
    assert json.loads(lookup("catalogue-" + "a" * 64).details)["actor"] == job["actor"]
    state = process_job("b" * 64, dict(code=created["code"]))["product"]
    state["variants"][0]["price"] = "16.75"
    edit = dict(actor="user_fixture", requestId="edit", fingerprint="3" * 64, code=state["code"], product=state)
    assert process_job("c" * 64, edit) == process_job("c" * 64, edit)
    rejected(lambda: process_job("d" * 64, edit))
    assert not lookup("catalogue-" + "d" * 64)
    assert float(load_product(state["code"])["product"]["variants"][0]["price"]) == 16.75
    assert frappe.db.count("Item") == 4 and frappe.db.count("Item Price") == 2
    assert not frappe.db.count("Stock Ledger Entry")
    print("Background create, edit, receipt replay and stale revision passed")
finally:
    frappe.db.rollback()
    frappe.destroy()
