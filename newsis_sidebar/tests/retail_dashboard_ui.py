"""Offline Desk widget regression. Run with Python Playwright and local Chrome."""

from pathlib import Path

from playwright.sync_api import expect, sync_playwright

APP = Path(__file__).resolve().parents[1] / "newsis_sidebar"
PAGE = APP / "newsis_sidebar/page/website_retail"
# Queue replies explicitly so that the older request can complete last.
FIXTURE = """
<!doctype html><meta name="viewport" content="width=device-width">
<style>*{box-sizing:border-box}body{font:14px sans-serif;margin:0}</style>
<div id="desk"></div>
<script>
const root = document.getElementById("desk")
const __ = (text, args) => text.replace(/{(\\d+)}/g, (_, n) => args[n])
const requests = []
const frappe = {
    pages: {"website-retail": {}},
    ui: {make_app_page: () => ({main:[root], set_primary_action() {}})},
    datetime: {str_to_user: date => date},
    utils: {get_form_link: (type, name) => "/desk/" + type + "/" + name},
    call: ({args, type}) => new Promise(resolve => {
        if (type !== "GET") throw Error("Unexpected mutation")
        requests.push({args, resolve})
    })
}
window.newsis_retail_performance = () => {}
window.newsis_retail_settings = () => {}
window.newsis_retail_finance = () => {}
</script>
"""


def fixture():
    return (
        FIXTURE
        + "<style>"
        + (PAGE / "website_retail.css").read_text()
        + "</style>"
        + "<script>"
        + (APP / "retail_dashboard.js").read_text()
        + """
        const desk = frappe.pages["website-retail"]
        desk.on_page_load(root)
        desk.on_page_show(root)
        </script>"""
    )


def check(page):
    page.set_content(fixture())
    page.set_default_timeout(3000)

    def reply(data, index=-1):
        page.evaluate(
            "([i,message]) => requests.at(i).resolve({message})", [index, data]
        )

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    def tab(name):
        return page.get_by_role("tab", name=name, exact=True)

    def fits(width):
        page.set_viewport_size({"width": width, "height": 820})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert page.locator(".newsis-retail").evaluate(
            "el => el.scrollWidth <= el.clientWidth"
        )

    row = dict(
        display_id=18,
        sales_order="SAL-0018",
        order_id="order_18",
        can_reconcile=True,
        customer_name="<img src=x onerror=alert(1)>",
        status="pending",
        city="Kandy",
        payment_status="authorized",
        fulfillment_status="not_fulfilled",
        total=1250,
        items="N045 × 2",
        email="sample@example.invalid",
    )
    data = dict(
        level="admin",
        views=["orders", "customers", "finance", "reports"],
        options={"city": ["Kandy"]},
        count=2,
        page_size=1,
        rows=[row],
        metrics=dict(orders=2, total=2500, collected=1000, pending=1500, settled=250),
    )
    reply(data)
    expect(tab("Orders")).to_have_attribute("aria-selected", "true")
    expect(page.locator(".nr-row img")).to_have_count(0)
    expect(page.locator(".nr-row")).to_contain_text(row["customer_name"])
    expect(button("Reconcile")).to_be_visible()
    button("All totals").click()
    expect(page.locator(".nr-breakdown")).to_contain_text("LKR 250.00")
    page.locator(".nr-toggle").click()
    expect(page.locator(".nr-extra")).to_contain_text("N045 × 2")
    for width in (320, 390, 768, 1024, 1440):
        fits(width)
    button("Next").click()
    assert page.evaluate("requests.at(-1).args.offset") == 1
    reply(dict(data, rows=[dict(row, display_id=19)]))
    expect(button("Next")).to_be_disabled()
    button("Filters").click()
    page.locator("select[name=city]").select_option("Kandy")
    button("Apply").click()
    args = page.evaluate("requests.at(-1).args")
    assert args["city"] == "Kandy" and args["offset"] == 0
    reply(dict(data, count=0, rows=[]))
    expect(button("Clear filters")).to_be_visible()
    tab("Orders").press("ArrowRight")
    tab("Customers").press("End")
    expect(tab("Reports")).to_be_focused()
    expect(page.get_by_role("tabpanel")).to_have_attribute("aria-busy", "true")
    reply(dict(data, rows=[dict(status="shipped", orders=2, total=2500)]))
    reply(dict(data, rows=[dict(customer_name="Stale")]), -2)
    expect(page.get_by_role("table", name="Reports")).to_be_visible()
    expect(page.get_by_text("Stale")).to_have_count(0)
    tab("Payments").click()
    reply(None)
    button("Retry").click()
    assert page.evaluate("requests.at(-1).args.view") == "finance"
    reply(data)
    tab("Orders").click()
    reply(
        dict(
            data,
            level="inventory",
            views=["orders", "delivery", "returns", "reports"],
            metrics={"orders": 1},
            rows=[dict(display_id=18, sales_order="SAL-0018", items="N045")],
        )
    )
    expect(tab("Payments")).to_have_count(0)
    for name in ("Reconcile", "Settings", "Performance"):
        expect(button(name)).to_have_count(0)
    page.locator(".nr-toggle").click()
    expect(page.locator(".nr-table a")).to_have_count(0)
    expect(page.get_by_text("sample@example.invalid")).to_have_count(0)
    page.emulate_media(reduced_motion="reduce")
    fits(320)
    expect(page.locator(".nr-ink")).to_have_css("transition-duration", "0s")
    expect(page.locator(".nr-panel")).to_have_css("animation-name", "none")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        page = browser.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.route("**/*", lambda route: route.abort())
        check(page)
        assert not errors, errors
        browser.close()
        print("Website Retail browser regression passed")
