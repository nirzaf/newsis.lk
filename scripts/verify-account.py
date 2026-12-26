"""Exercise recovery against the built storefront on tests/seo/serve.mjs 5194."""
from secrets import token_urlsafe
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def run(browser):
    account = "http://127.0.0.1:5194/lk/account"
    page = browser.new_page(viewport={"width": 390, "height": 844})
    page.set_default_timeout(7000)
    page.route("https://**/*", lambda route: route.fulfill(status=204))
    email = "New_ShOpper@example.invalid"
    customer = {"id": "fixture", "email": email.lower(), "first_name": "Sample"}
    login, reset = token_urlsafe(), token_urlsafe()
    requests = []
    updates = []
    identities = []
    history = []
    order = dict(id="order_test", customer_id=customer["id"], display_id=1,
                 status="pending", created_at="2026-02-01T10:00:00Z", currency_code="lkr",
                 total=100, subtotal=100, payment_status="authorized",
                 fulfillment_status="not_fulfilled", items=[])

    def mock(route):
        request = route.request
        path = urlsplit(request.url).path
        if path.startswith("/commerce/auth/customer/emailpass"):
            payload = request.post_data_json
            if path.endswith("/reset-password"):
                requests.append(payload["identifier"])
                return route.fulfill(status=201, body="Created")
            if path.endswith("/update"):
                updates.append(request.headers.get("authorization") == "Bearer " + reset)
                return route.fulfill(json={"success": True})
            identities.append(payload["email"])
            return route.fulfill(json={"token": login})
        if path == "/commerce/store/customers":
            identities.append(request.post_data_json["email"])
        if path in ("/commerce/store/customers", "/commerce/store/customers/me"):
            return route.fulfill(json={"customer": customer})
        if path == "/commerce/store/orders":
            if history == ["unavailable"]:
                return route.fulfill(status=503, json={"message": "Unavailable"})
            return route.fulfill(json={"orders": history})
        if path == "/commerce/store/orders/order_test":
            return route.fulfill(json={"order": order})
        return route.continue_()

    page.route("**/commerce/**", mock)

    def click(label):
        page.get_by_role("button", name=label, exact=True).click()

    # Guest and registered users see the same response. No automatic registration.
    page.goto(account)
    page.get_by_label("Email", exact=True).fill(email)
    click("Forgot password?")
    expect(page.get_by_label("Email address")).to_have_value(email)
    click("Send reset link")
    expect(page.get_by_text("If this email has a Newsis login", exact=False)).to_be_visible()
    assert requests == [email] and not identities
    click("Create an account")
    expect(page.get_by_label("Email", exact=True)).to_have_value(email)
    page.get_by_label("Password", exact=True).fill(token_urlsafe())
    click("Create Account")
    expect(page.get_by_role("heading", name="My Account", exact=True)).to_be_visible()
    assert identities == [email.lower()] * 3

    # First-time users can request recovery without logging out.
    click("Reset password")
    expect(page.get_by_label("Email address")).to_have_value(email.lower())
    click("Send reset link")
    expect(page.get_by_text("Only the newest reset link", exact=False)).to_be_visible()
    assert requests == [email, email.lower()]
    page.goto("about:blank")
    page.goto(account + "#reset=" + reset)
    page.get_by_label("New password").fill(token_urlsafe())
    assert not urlsplit(page.url).fragment
    click("Update password")
    expect(page.get_by_text("Your password has been updated.")).to_be_visible()
    assert updates == [True]
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    # A failed read must not look like an empty order history.
    history.append("unavailable")
    page.goto(account + "/orders")
    expect(page.get_by_role("alert").filter(has_text="load your orders")).to_be_visible()
    history[:] = [order]
    click("Try again")
    expect(page.get_by_text("Payment: Awaiting payment confirmation")).to_be_visible()
    order["payment_status"] = "captured"
    for state, label in (("fulfilled", "Preparing for dispatch"), ("shipped", "Dispatched"),
                         ("delivered", "Delivered")):
        order["fulfillment_status"] = state
        page.goto(account)
        expect(page.get_by_text("Delivery: " + label, exact=True)).to_be_visible()
        page.get_by_role("link", name="Order #1", exact=False).click()
        expect(page.get_by_text(label, exact=True)).to_be_visible()
        expect(page.get_by_text("Paid", exact=True)).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    history.clear()
    order["customer_id"] = "another-customer"
    page.goto(account + "/orders/order_test")
    expect(page.get_by_text("No orders yet.", exact=True)).to_be_visible()
    expect(page.get_by_text("Order Details", exact=True)).to_have_count(0)
    page.goto(account)
    click("Sign out")
    expect(page.get_by_text("Forgot password?", exact=True)).to_be_visible()
    expect(page.get_by_text("Order History", exact=True)).to_have_count(0)
    page.close()


with sync_playwright() as pw:
    instance = pw.chromium.launch(channel="chrome")
    run(instance)
    instance.close()
    print("Guest guidance, signup, recovery, order tracking and account isolation passed with synthetic data.")
