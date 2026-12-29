"""Run with tests/preview-admin.mjs. No calls to live services."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import base64
import sys

root = "http://127.0.0.1:" + sys.argv[1]
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    context = browser.new_context()
    writes = []
    requests = {}
    ready = False
    photo = Path(__file__).resolve().parents[1] / "newsis.png"

    def respond(route):
        req = route.request
        if req.url.startswith(root + "/admin/storefront/catalogue"):
            if req.method == "POST":
                body = req.post_data_json
                rid = body["requestId"]
                requests[rid] = body
                if "product" in body:
                    writes.append(body)
                return route.fulfill(status=202, json={"requestId": rid})
            rid = req.url.split("requestId=")[-1]
            if "product" not in requests[rid]:
                current = None
                if requests[rid].get("id"):
                    current = dict(writes[1]["product"], code="NEWSIS-TEST", revision="a"*64)
                return route.fulfill(json={"sizes": ["25 ml"], "groups": ["Test"], "product": current})
            if len(writes) == 3:
                return route.fulfill(json={"error": "The ERPNext product changed. Reload and review the latest details."})
            if len(writes) == 1:
                return route.fulfill(json={"error": "Choose an unused SKU."})
            return route.fulfill(json={"code": "NEWSIS-TEST", "handle": "test"} if ready else {"pending": True})
        if req.url.startswith(root + "/"):
            return route.continue_()
        route.abort()

    context.route("**/*", respond)
    page = context.new_page()
    page.set_default_timeout(7500)
    page.goto(root + "/app/products/create")
    page.get_by_text("New website product").wait_for()
    page.set_viewport_size({"width": 390, "height": 844})
    page.get_by_label("Product name").wait_for()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    expect(page.get_by_text("Connect to ERPNext")).to_have_count(0)
    page.get_by_label("Product name").fill("Test")
    page.get_by_label("Website handle").fill("test")
    page.get_by_label("Item group").select_option("Test")
    page.get_by_label("Public image").set_input_files(str(photo))
    page.get_by_label("SKU").fill("N998")
    page.locator("select").last.select_option("25 ml")
    page.get_by_label("Retail price").fill("35.50")
    page.get_by_text("+ Add size").click()
    page.get_by_text("Remove", exact=True).last.click()
    save = page.get_by_text("Save product", exact=True)
    save.click()
    page.get_by_text("Choose an unused SKU.").wait_for()
    page.get_by_label("SKU").fill("N997")
    save.click()
    page.get_by_text("Syncing in the background", exact=False).wait_for()
    page.reload()
    page.get_by_text("Syncing in the background", exact=False).wait_for()
    ready = True
    page.get_by_text("NEWSIS-TEST saved in ERPNext").wait_for()
    assert len(writes) == 2 and len(context.pages) == 1
    assert writes[0]["requestId"] != writes[1]["requestId"]
    assert all(base64.b64decode(w["photo"]) == photo.read_bytes() for w in writes)
    assert writes[1]["product"]["variants"] == [{"sku":"N997", "size":"25 ml", "price":"35.50"}]
    page.set_viewport_size({"width": 1366, "height": 820})
    page.goto(root + "/app/catalogue-editor?id=prod_TEST")
    expect(page.get_by_label("Product name")).to_have_value("Test")
    expect(page.get_by_label("SKU")).to_be_disabled()
    page.get_by_label("Product name").fill("Updated")
    save.click()
    page.get_by_text("The ERPNext product changed.", exact=False).wait_for()
    expect(page.get_by_label("Product name")).to_have_value("Updated")
    page.once("dialog", lambda dialog: dialog.accept())
    page.get_by_text("Reload product details", exact=True).click()
    expect(page.get_by_label("Product name")).to_have_value("Test")
    page.get_by_label("Retail price").fill("37.50")
    save.click()
    page.get_by_text("NEWSIS-TEST saved in ERPNext").wait_for()
    assert len(writes) == 4 and len(context.pages) == 1
    assert writes[-1]["id"] == "prod_TEST" and "photo" not in writes[-1]
    assert writes[-1]["product"]["variants"][0]["price"] == "37.50"
    assert writes[-1]["product"]["revision"] == "a"*64
    browser.close()
    print("Automatic load, image, validation, correction, refresh during save, edit, stale conflict, reload and completion passed")
