"""Run against the loopback-only fixture with uv run --with playwright python tests/admin-guides.py."""
from pathlib import Path
import re
import sys
from playwright.sync_api import expect, sync_playwright

ROOT = f"http://127.0.0.1:{int(sys.argv[1]) if len(sys.argv)>1 else 4285}/"
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page(viewport={"width": 1350, "height": 950}, reduced_motion="reduce",
                            color_scheme="dark")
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
        icon = page.locator('link[rel="icon"]').get_attribute("href")
        assert re.fullmatch(r"/app/qts-[a-f0-9]{16}/newsis[.]png", icon)
        response = page.request.get(ROOT.rstrip("/") + icon)
        assert response.ok and response.body() == (Path(__file__).parents[1] / "newsis.png").read_bytes()

        def check_logo():
            logo = page.locator('img[alt="NEWSIS"]:visible').first
            expect(logo).to_be_visible()
            expect(logo).to_have_attribute("src", icon)
            expect(page.locator('link[rel="icon"]')).to_have_attribute("href", icon)
            logo.evaluate("image => image.decode()")
            assert logo.evaluate("image => image.naturalWidth === image.naturalHeight && image.naturalWidth > 0")
            expect(page.locator('img[src*="quadrate"]')).to_have_count(0)

        check_logo()
        page.goto(ROOT + "app/login")
        check_logo()
        expect(page.locator('input[type="password"]')).to_be_visible()
        page.goto(ROOT + "app/guides")
        page.locator(".qt-hero").wait_for()
        page.evaluate("document.fonts.ready")
        assert page.evaluate("Array.from(document.fonts).every(f => f.status !== 'error')")
        # Fresh profiles start light even on dark devices. Explicit choices still win.
        root = page.locator("html")
        expect(root).to_have_css("color-scheme", "light")
        for preference, expected in [("system", "dark"), ("light", "light"), ("dark", "dark")]:
            page.evaluate("value => localStorage.setItem('medusa_admin_theme', value)", preference)
            page.reload()
            expect(root).to_have_css("color-scheme", expected)
        page.evaluate("localStorage.removeItem('medusa_admin_theme')")
        page.reload()
        expect(root).to_have_css("color-scheme", "light")
        page.locator(".qt-hero").wait_for()
    tasks = page.locator(".qt-list button")
    assert tasks.count() == 92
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
    print("All 92 guides and 276 steps rendered")
    page.get_by_text("Mark as read", exact=True).click()
    page.reload()
    page.get_by_text("1 read on this device", exact=True).wait_for()
    search = page.get_by_label("Search guides")
    status = page.get_by_role("group", name="Reading status")
    status.get_by_text("Read", exact=True).click()
    expect(tasks).to_have_count(1)
    status.get_by_text("Unread", exact=True).click()
    expect(tasks).to_have_count(91)
    search.fill("no such task xyz")
    page.get_by_text("Clear filters").click()
    expect(tasks).to_have_count(92)
    expect(search).to_be_focused()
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

    def check_storefront_icon():
        link = page.locator('nav a[href="/app/storefront"]:visible')
        expect(link).to_be_visible()
        assert link.evaluate("""a => {
            const icon = getComputedStyle(a, "::before")
            return icon.width === "36px" && icon.height === "36px" &&
                icon.backgroundImage.includes("svg") && a.offsetHeight === 46
        }""")
        expect(link.locator("svg")).to_be_hidden()
        return link

    page.goto(ROOT+"app/guides")
    check_storefront_icon().click()
    page.get_by_text("Campaign calendar", exact=True).wait_for()
    expect(check_storefront_icon()).to_have_attribute("aria-current", "page")
    areas = page.get_by_role("navigation", name="Storefront areas")
    assert areas.locator("a").evaluate_all(
        """links => links.length > 0 && links.every(a => getComputedStyle(a,"::before").content === "none")""")
    for width in (390, 768, 1350):
        page.set_viewport_size({"width":width,"height":844})
        page.goto(ROOT+"app/guides")
        page.locator(".qt-library").wait_for()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert page.locator(".qt-pointer").evaluate("e=>getComputedStyle(e).transitionDuration")=="0s"
        if width == 390:
            page.get_by_role("button", name="Toggle sidebar").click()
            if branded:
                check_logo()
            # The handbook links are also a visible navigation region.
            sidebar = page.locator("nav:visible").filter(has=page.locator('a[href="/app/orders"]')).first
            orders = sidebar.locator("button:visible, a:visible").filter(has_text="Orders").first
            assert orders.evaluate("e=>getComputedStyle(e,'::before').width") == "36px"
            check_storefront_icon()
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
    page.set_viewport_size({"width":390,"height":844})
    page.goto(ROOT+"app/orders")
    add_filter = page.get_by_role("button", name="Add filter", exact=True)
    add_filter.wait_for()
    assert add_filter.evaluate("button => button.scrollWidth <= button.clientWidth")
    page.locator(".qt-quick").get_by_text("Refund a payment").click()
    expect(page.locator(".qt-title")).to_have_text("Refund a payment")
    expect(page.locator("main input[type=search]")).to_have_css("font-size", "16px")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert not writes, writes
    assert not errors, errors
    print("Search, progress, links, responsive layout, reduced motion and read-only checks passed")
    browser.close()
