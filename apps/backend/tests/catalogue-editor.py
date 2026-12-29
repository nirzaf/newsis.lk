"""Use tests/preview-admin.mjs and a mocked ERP origin. No live requests."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import sys

root = "http://127.0.0.1:" + sys.argv[1]
html = (Path(__file__).resolve().parents[3] / "newsis_sidebar/newsis_sidebar/www/catalogue_editor.html").read_text()
html = html.replace("https://admin.newsis.lk", root).replace("{{ editor_token | tojson }}", '"fixture"')
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    context = browser.new_context()
    writes = []
    forms = []
    context.expose_function("inspectForm", lambda form: forms.append(form))
    context.add_init_script("""const originalFetch = window.fetch
    window.fetch = async (url, options) => {
      if (String(url).endsWith(".save_product")) {
        await inspectForm({product:JSON.parse(options.body.get("payload")), photo:options.body.get("photo")?.name})
      }
      return originalFetch(url, options)
    }""")

    def respond(route):
        req = route.request
        if req.url.startswith(root + "/admin/storefront/catalogue"):
            return route.fulfill(status=403, json={"message":"Staff account"})
        if req.url.startswith(root + "/"):
            return route.continue_()
        if req.url == "https://erp.newsis.lk/catalogue_editor":
            return route.fulfill(content_type="text/html", body=html)
        if req.url.startswith("https://erp.newsis.lk/api/method/newsis_sidebar.catalogue."):
            assert req.method == "POST" and req.headers["x-frappe-csrf-token"] == "fixture"
            if req.url.endswith(".load_product"):
                return route.fulfill(json={"message": {"sizes": ["25 ml"], "groups": ["Test"]}})
            if req.url.endswith(".save_product"):
                writes.append(req.method)
                if len(writes) == 1:
                    return route.fulfill(status=403, json={})
                return route.fulfill(json={"message": {"code": "NEWSIS-TEST"}})
        route.abort()

    context.route("**/*", respond)
    page = context.new_page()
    page.set_default_timeout(7500)
    page.goto(root + "/app/products/create")
    page.get_by_text("New website product").wait_for()
    page.get_by_text("Connect to ERPNext").click()
    page.get_by_label("Product name").fill("Test")
    page.get_by_label("Website handle").fill("test")
    page.get_by_label("Item group").select_option("Test")
    page.get_by_label("Public image").set_input_files(str(Path(__file__).resolve().parents[1] / "newsis.png"))
    page.get_by_label("SKU").fill("N998")
    page.locator("select").last.select_option("25 ml")
    page.get_by_label("Retail price").fill("35.50")
    page.get_by_text("+ Add size").click()
    page.get_by_text("Remove", exact=True).last.click()
    save = page.get_by_text("Save product")
    save.click()
    page.get_by_text("Check ERPNext access", exact=False).wait_for()
    save.click()
    page.get_by_text("Saved in ERPNext", exact=False).wait_for()
    assert len(writes) == len(forms) == 2 and forms[0] == forms[1]
    assert forms[0]["photo"] == "newsis.png"
    assert forms[0]["product"]["variants"] == [{"sku":"N998", "size":"25 ml", "price":"35.50"}]
    browser.close()
    print("Create redirect, ERP window, image, variant, permission error, retry and pending sync passed")
