"""Check public policy pages with a local storefront on port 5194."""

from playwright.sync_api import expect, sync_playwright

policies = {
    "returns": (
        "Return & Refund Policy", "7 days of delivery", "7 business days of approval",
        "You pay the return shipping cost", "We cover return shipping for our errors",
        "excluding the original delivery charge", "return the funds to the same card",
    ),
    "privacy": ("Privacy Policy", "Cookies and browser storage", "Retention and your choices"),
    "terms": ("Business Terms & Conditions", "Sri Lankan rupees", "Questions and disputes", "3–7 business days"),
}

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    try:
        # Bank reviewers must be able to read the server response without a session or scripts.
        page = browser.new_page(java_script_enabled=False, viewport={"width": 320, "height": 760})
        for slug, (title, *details) in policies.items():
            path = "/lk/" + slug
            response = page.goto("http://127.0.0.1:5194" + path)
            assert response and response.status == 200 and page.url.endswith(path), path
            expect(page).to_have_title(title + " | NEWSIS Sri Lanka")
            article = page.locator("main article")
            expect(article.get_by_role("heading", level=1)).to_have_text(title)
            for detail in details:
                expect(article).to_contain_text(detail)
            expect(article).to_contain_text("PayHere")
            expect(article.locator("address")).to_contain_text("406/2 A, Batugoda, Kandy, Sri Lanka")
            expect(article.locator('address a[href^="mailto:"]')).to_be_visible()
            expect(article.locator('address a[href^="tel:"]')).to_be_visible()
            expect(article.locator('nav a[aria-current="page"]')).to_have_attribute("href", path)
            for target in policies:
                expect(article.locator(f'nav a[href="/lk/{target}"]')).to_be_visible()
                expect(page.locator(f'footer a[href="/lk/{target}"]')).to_have_text(policies[target][0])
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), path
            print(path, "passed")
    finally:
        browser.close()
