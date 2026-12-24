"""Check the shop with and without scripts, using the test shop from apps/storefront/tests/seo/serve.mjs.

python3 scripts/verify-seo.py http://127.0.0.1:5190
"""

import sys

from playwright.sync_api import expect, sync_playwright

base = sys.argv[1]
hair = "/lk/categories/hair"


def open_page(browser, problems, **options):
    page = browser.new_page(**options)
    page.set_default_timeout(15000)
    page.route("https://www.googletagmanager.com/**", lambda route: route.fulfill(content_type="application/javascript", body=""))
    page.on("pageerror", lambda error: problems.append(f"{page.url}: {error}"))
    # React reports a hydration mismatch as a console error.
    page.on("console", lambda message: problems.append(f"{page.url}: {message.text}") if message.type == "error" else None)
    return page


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="chrome")
    problems = []

    plain = open_page(browser, problems, java_script_enabled=False, viewport={"width": 390, "height": 844})
    plain.goto(base + hair)
    cards = plain.locator(".catalog-card")
    expect(cards).to_have_count(24)
    expect(cards.first).to_contain_text("LKR 300.00")
    expect(cards.first).to_contain_text("In stock")
    plain.get_by_role("link", name="Load more").click()
    expect(plain).to_have_url(base + hair + "?page=2")
    expect(cards).to_have_count(3)
    plain.get_by_role("link", name="Previous", exact=True).click()
    expect(plain).to_have_url(base + hair)
    cards.first.get_by_role("link").first.click()
    expect(plain.get_by_role("heading", level=1)).to_contain_text("Newsis Hair Tonic 01")
    expect(plain.get_by_role("navigation", name="Breadcrumb").get_by_role("link", name="Hair care")).to_have_attribute("href", hair)
    print("Without scripts: lists, page links and products passed")

    page = open_page(browser, problems, viewport={"width": 1280, "height": 900})
    requests = []
    page.on("request", lambda request: requests.append(request.url) if "/commerce/store/products" in request.url else None)
    for path, count in [("/lk", 8), ("/lk/store", 24), (hair, 24), (hair + "?page=2", 3), ("/lk/collections/gift-sets", 1), ("/lk/products/after-shave", None)]:
        page.goto(base + path, wait_until="networkidle")
        if count is not None:
            expect(page.locator(".catalog-card")).to_have_count(count)
        assert not requests, f"{path} asked for products again: {requests}"
    print("With scripts: the browser reuses the products from the response")

    page.goto(base + hair, wait_until="networkidle")
    cards = page.locator(".catalog-card")
    status = page.locator(".catalog-bar [role=status]")
    page.get_by_role("link", name="Load more").click()
    expect(cards).to_have_count(27)
    expect(page).to_have_url(base + hair)
    expect(page.get_by_role("link", name="Load more")).to_have_count(0)
    assert len(requests) == 1, requests
    page.get_by_label("Sort products").select_option("-title")
    expect(cards.first).to_contain_text("Hair Tonic 27")
    page.get_by_label("Sort products").select_option("high")
    expect(cards).to_have_count(27)
    expect(cards.first).to_contain_text("LKR 560.00")
    page.get_by_role("spinbutton", name="Up to LKR").fill("320")
    expect(status).to_have_text("3 products")
    page.get_by_role("button", name="Clear all").click()
    expect(status).to_have_text("27 products")

    # A sort on a later page starts the new order from its beginning.
    page.goto(base + hair + "?page=2", wait_until="networkidle")
    page.get_by_label("Sort products").select_option("-title")
    expect(page).to_have_url(base + hair + "?sort=-title")
    expect(cards).to_have_count(24)
    print("With scripts: load more, order and filters passed")

    # Later requests still show the loading message.
    page.goto(base + "/lk/store", wait_until="networkidle")
    held = []
    page.route("**/commerce/store/products?*", lambda route: held.append(route))
    page.get_by_label("Sort products").select_option("-created_at")
    expect(page.get_by_text("Loading products…")).to_be_visible()
    page.unroute("**/commerce/store/products?*")
    for route in held:
        route.continue_()
    expect(cards).to_have_count(24)

    page.goto(base + "/lk/products/after-shave", wait_until="networkidle")
    directions = page.get_by_text("Directions for Newsis After Shave.")
    expect(directions).to_be_hidden()
    page.get_by_role("button", name="How to use").click()
    expect(directions).to_be_visible()
    page.get_by_role("link", name="The Perfect Shave: A Masterclass").click()
    expect(page.get_by_text("Always shave with the grain first.", exact=False)).to_be_visible()
    print("With scripts: loading message, product details and guide links passed")

    for path in ["/lk", "/lk/store", hair + "?page=2", "/lk/products/shaving-gel-earth", "/lk/gallery", "/lk/blog"]:
        small = open_page(browser, problems, viewport={"width": 320, "height": 720})
        small.goto(base + path, wait_until="networkidle")
        assert small.evaluate("document.documentElement.scrollWidth <= innerWidth"), path
        small.close()
    print("No page is wider than a 320px screen")

    browser.close()
    assert not problems, problems[:10]
