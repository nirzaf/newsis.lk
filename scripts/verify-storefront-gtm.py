"""Run with uv run --with playwright python scripts/verify-storefront-gtm.py [base-url]."""

import sys

from playwright.sync_api import sync_playwright

base = sys.argv[1].rstrip("/") if len(sys.argv) > 1 else "http://localhost:5176"
container = "https://www.googletagmanager.com/gtm.js?id=GTM-NJ6BMJFB"

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="chrome")
    page = browser.new_page()
    # Check the queue at script execution time without sending test visits to Google.
    page.route("https://www.googletagmanager.com/**", lambda route: route.fulfill(
        content_type="application/javascript",
        body="""window.tagLoads = (window.tagLoads || 0) + 1;
                window.tagReady = typeof window.gtag === 'function' &&
                  window.dataLayer?.filter(e => e[0] === 'js' && e[1] instanceof Date).length === 1;""",
    ))
    for path in ("/lk", "/lk/store"):
        response = page.goto(base + path)
        assert response and response.ok, path
        page.get_by_role("button", name="Search", exact=True).click()
        page.get_by_role("dialog").get_by_label("Search products").wait_for()
        assert page.locator(f'head script[async][src="{container}"]').count() == 1, path
        assert page.evaluate("window.tagReady && window.tagLoads === 1"), path
        print(path, "initialized the data layer and loaded the container once")
    browser.close()
