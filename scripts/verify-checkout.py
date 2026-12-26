"""Run with uv run --with playwright python scripts/verify-checkout.py against a local build on 5194."""
from playwright.sync_api import sync_playwright, expect
from urllib.parse import urlparse

base = "http://127.0.0.1:5194"
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    p = browser.new_page(viewport={"width":1366,"height":910})
    p.set_default_timeout(12000)
    errors = []
    p.on("pageerror",lambda e: errors.append(str(e)))
    p.add_init_script("localStorage.setItem('medusa_cart','cart_preview')")
    region = dict(id="reg_demo",currency_code="lkr", countries=[dict(iso_2="lk",display_name="Sri Lanka")])
    item = dict(id="line_1",product_title="Shaving Gel Earth",title="Shaving Gel Earth",
                variant_title="500ml",unit_price=585,quantity=1,total=585,original_total=585)
    cart = dict(id="cart_preview",items=[item],region=region,region_id=region["id"],currency_code="lkr",
                subtotal=585,item_subtotal=585,total=585,shipping_total=0,tax_total=0,discount_total=0,
                promotions=[],metadata={},shipping_methods=[],payment_collection=dict(id="pay_demo",payment_sessions=[]))
    def handle(route):
        r=route.request
        path=urlparse(r.url).path
        data=r.post_data_json if r.method=="POST" and r.post_data else {}
        if path.endswith("/regions"):
            return route.fulfill(json={"regions":[region]})
        if "/shipping-options" in path:
            return route.fulfill(json={"shipping_options":[
                dict(id="opt_1", name="Standard delivery", price_type="flat", amount=300),
                dict(id="postal", name="Postal", price_type="flat", type={"code":"postal"}, amount=0),
            ]})
        if "/payment-providers" in path:
            return route.fulfill(json={"payment_providers":[dict(id="pp_system_default")]})
        if path.endswith("/payment-sessions"):
            cart["payment_collection"]["payment_sessions"]=[dict(id="session_1",status="pending",provider_id="pp_system_default",data={})]
            return route.fulfill(json={"payment_collection":cart["payment_collection"]})
        if path.endswith("/payment-collections"):
            return route.fulfill(json={"payment_collection":cart["payment_collection"]})
        if path.endswith("/complete"):
            return route.fulfill(json={"type": "cart", "cart": cart, "error": {
                "message": "Stock verification is unavailable. Please try again shortly.",
                "type": "not_allowed", "name": "Error"}})
        if path.endswith("/promotions"):
            cart["promotions"]=[dict(id="promo",code="TEST")] if r.method=="POST" else []
        elif path.endswith("/shipping-methods"):
            assert data["option_id"] == "postal"
            cart.update(shipping_total=0, total=585, shipping_methods=[dict(name="Postal", amount=0, shipping_option_id="postal")])
        elif path.endswith("/line-items/line_1") and r.method=="DELETE":
            cart.update(items=[],total=0,item_subtotal=0)
        elif path.endswith("/carts/cart_preview"):
            cart.update(data)
        elif r.method!="GET":
            errors.append(path)
            return route.abort()
        else:
            return route.continue_()
        return route.fulfill(json={"cart":cart})
    p.route("**/commerce/**", handle)
    p.route("https://api.newsis.lk/**",lambda r:r.abort())
    p.route("https://www.googletagmanager.com/**",lambda r:r.fulfill(body=""))
    try:
        p.goto(base+"/lk/cart",wait_until="domcontentloaded")
        p.locator(".cart-line").first.wait_for()
        p.get_by_label("Cart, 1 item",exact=True).first.click()
        bag=p.get_by_role("dialog")
        for width in (320,390,1366):
            p.set_viewport_size({"width":width,"height":850})
            assert bag.evaluate("el=>el.scrollWidth<=el.clientWidth")
        bag.get_by_text("Have a promo code?").click()
        bag.get_by_placeholder("Coupon code").fill("TEST")
        bag.get_by_role("button",name="Apply").click()
        bag.get_by_label("Remove coupon TEST").click()
        expect(bag.get_by_label("Remove coupon TEST")).to_have_count(0)
        bag.locator(".purchase-checkout").click()
        p.locator("#email").wait_for()
        for width in (320,390,1366):
            p.set_viewport_size({"width":width,"height":850})
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        p.locator("#same_as_billing").uncheck()
        p.locator("#billing-first_name").wait_for()
        expect(p.locator('input[name="company"], input[autocomplete="organization"]')).to_have_count(0)
        p.locator("#email").fill("test@example.invalid")
        for prefix, district, postcode in (("", "Colombo", "00100"), ("billing-", "Kandy", "20400")):
            for key, value in dict(first_name="Demo", last_name="Test", address_1="Test Street", phone="0770000000").items():
                p.locator("#" + prefix + key).fill(value)
            p.locator("#" + prefix + "district").select_option(district)
            p.locator("#" + prefix + "city").fill(postcode)
            p.get_by_role("option").filter(has_text=postcode).first.click()
            expect(p.locator("#" + prefix + "postal_code")).to_have_value(postcode)
        p.locator("textarea").fill("Test instructions")
        p.get_by_text("Continue to delivery").click()
        postal = p.get_by_role("radio", name="Postal Free")
        expect(postal).to_be_checked()
        p.get_by_text("Standard delivery", exact=True).click()
        expect(postal).not_to_be_checked()
        p.get_by_text("Postal", exact=True).click()
        expect(postal).to_be_checked()
        p.get_by_text("Continue to payment").click()
        p.get_by_text("Review order",exact=True).click()
        p.get_by_test_id("place-order-button").wait_for()
        assert cart["shipping_total"] == 0 and cart["total"] == 585
        assert cart["shipping_methods"][0]["name"] == "Postal"
        assert cart["payment_collection"]["payment_sessions"][0]["provider_id"] == "pp_system_default"
        assert "company" not in cart["shipping_address"] and "company" not in cart["billing_address"]
        assert cart["shipping_address"]["postal_code"] == "00100"
        assert cart["billing_address"]["postal_code"] == "20400"
        assert cart["metadata"]["notes"]=="Test instructions"
        for width in (1366,390,320):
            p.set_viewport_size({"width":width,"height":850})
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        expect(p.get_by_text("Placing this order won’t charge you online.",exact=False)).to_be_visible()
        p.get_by_test_id("place-order-button").click()
        expect(p.get_by_role("alert").filter(has_text="Stock verification is unavailable")).to_be_visible()
        expect(p.get_by_test_id("place-order-button")).to_be_enabled()
        assert p.evaluate("localStorage.getItem('medusa_cart')") == "cart_preview"
        p.get_by_text("Edit cart",exact=True).click()
        p.get_by_text("Empty cart",exact=True).click()
        p.get_by_text("Cancel",exact=True).click()
        expect(p.locator(".cart-line")).to_have_count(1)
        p.get_by_text("Empty cart",exact=True).click()
        p.get_by_text("Yes, empty cart",exact=True).click()
        p.get_by_text("Your cart is empty",exact=True).first.wait_for()
        assert not errors,errors
        print("Checkout, coupon, order notes, responsive review and empty cart passed")
    finally:
        print(p.url,p.locator("main").first.inner_text()[:550],errors[:3])
        browser.close()
