"""Run against the loopback-only fixture with uv run --with playwright python tests/admin-guides.py."""
import re
import sys
from playwright.sync_api import expect, sync_playwright

ROOT = f"http://127.0.0.1:{int(sys.argv[1]) if len(sys.argv)>1 else 4285}/"
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(viewport={"width": 1350, "height": 950}, reduced_motion="reduce")
    page.set_default_timeout(5000)
    errors = []
    writes = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: writes.append(r.method) if r.method != "GET" else None)
    page.on("response", lambda r: errors.append(r.url) if r.status >= 400 else None)
    page.goto(ROOT + "app/guides")
    page.locator(".qt-hero").wait_for()
    branded = "qts-" in page.locator('script[type="module"][src]').first.get_attribute("src")
    if branded:
        expect(page).to_have_title(re.compile("QTS Commerce"))
        page.get_by_alt_text("Quadrate Tech Solutions").first.wait_for()
    tasks = page.locator(".qt-list button")
    assert tasks.count() == 91
    assert page.locator(".qt-filters .qt-tile").evaluate_all(
        "nodes => nodes.every(n=>getComputedStyle(n).backgroundImage.includes('svg'))")
    paths = set()
    for index in range(tasks.count()):
        task = tasks.nth(index)
        task.click()
        expect(page.locator(".qt-title")).to_have_text(task.locator("p").inner_text())
        assert page.locator('[aria-current="step"].qt-focus').inner_text().strip()
        for i in [2, 3]:
            page.get_by_role("button", name="Next", exact=True).click()
            expect(page.locator(".qt-controls small")).to_have_text(f"{i} of 3")
            assert page.locator(".qt-instruction").inner_text().strip()
        paths.add(page.locator(".qt-footer a").get_attribute("href"))
    assert len(paths) == 35
    print("All 91 guides and 273 steps rendered")
    page.get_by_text("Mark as read", exact=True).click()
    page.reload()
    page.get_by_text("1 read on this device", exact=True).wait_for()
    search = page.get_by_label("Search guides")
    search.fill("no such task xyz")
    page.get_by_text("Clear filters").click()
    search.fill("refund a payment")
    page.get_by_text("Refund a payment", exact=True).first.click()
    expect(page.locator(".qt-title")).to_have_text("Refund a payment")
    page.locator(".qt-footer a").click()
    page.locator(".qt-widget").wait_for()
    page.locator(".qt-quick").get_by_text("Fulfil an order").click()
    assert page.locator(".qt-title").inner_text()=="Fulfil an order"
    assert page.locator('.qt-widget .qt-tile').first.evaluate(
        """tile=>getComputedStyle(tile).getPropertyValue('--qt-symbol')===
        getComputedStyle(document.querySelector('nav a[href="/app/orders"]')).getPropertyValue('--qt-symbol')""")
    for path in sorted(paths):
        if path == "/app/draft-orders" and not branded:
            continue  # The standalone bundler omits the draft orders plugin.
        page.goto(ROOT.rstrip("/") + path)
        page.locator(".qt-bar>button").first.click()
        page.locator(".qt-lesson").wait_for()
        assert page.locator(".qt-widget").count() == 1, path
        page.locator(".qt-bar>button").first.click()
        assert page.locator(".qt-lesson").count()==0
    print("All installed section widgets opened and closed")
    for width in (390, 768, 1350):
        page.set_viewport_size({"width":width,"height":844})
        page.goto(ROOT+"app/guides")
        page.locator(".qt-library").wait_for()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert page.locator(".qt-pointer").evaluate("e=>getComputedStyle(e).transitionDuration")=="0s"
        if width == 390:
            page.get_by_role("button", name="Toggle sidebar").click()
            sidebar = page.locator("nav:visible").first
            orders = sidebar.locator("button:visible, a:visible").filter(has_text="Orders").first
            assert orders.evaluate("e=>getComputedStyle(e,'::before').width") == "36px"
            for button in sidebar.locator('button[aria-expanded]:visible').all():
                button.click()
            if branded:
                draft = sidebar.locator('a[href="/app/draft-orders"]:visible')
                draft.wait_for()
                symbol = "e=>getComputedStyle(e).getPropertyValue('--qt-symbol')"
                assert draft.evaluate(symbol) == orders.evaluate(symbol)
            assert sidebar.locator("li a:visible").evaluate_all(
                """links => links.length > 0 && links.every(a =>
                    a.closest("li").offsetHeight >= a.offsetHeight &&
                    getComputedStyle(a,"::before").width === "29px")""")
            page.keyboard.press("Escape")
    assert not writes, writes
    assert not errors, errors
    print("Search, progress, links, responsive layout, reduced motion and read-only checks passed")
    browser.close()
