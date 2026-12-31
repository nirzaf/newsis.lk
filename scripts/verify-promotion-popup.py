"""Isolated shopper pop-up journeys against the disposable storefront test shop.

The test API is bound locally and not exposed by the storefront proxy.
"""
import os
import sys
from datetime import datetime, timedelta, timezone
from playwright.sync_api import expect, sync_playwright

base = sys.argv[1]
assert base.startswith("http://127.0.0.1:"), "Use the isolated local shop"
control = "http://127.0.0.1:9100/test/storefront"
image = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#522044"/><rect x="8" y="8" width="584" height="884" stroke="#fff" stroke-width="10" fill="none"/><text x="300" y="40" fill="white" text-anchor="middle" font-size="28">TOP EDGE</text><text x="300" y="860" fill="white" text-anchor="middle" font-size="28">BOTTOM EDGE</text></svg>'
now = datetime.now(timezone.utc)

def row(id_, **changes):
    return {**dict(id=id_, name=id_, enabled=True, flash=False, title=id_, description="An illustrative campaign", popup=True,
                terms="Qualifying products only.", cta="Shop now", href="/lk/store", locations=["offers"],
                image="/images/popup-fixture.png", alt="Portrait promotion, all edges"), **changes}

def document(offers):
    return dict(heroes=[], offers=offers, announcements=[], themes=[], seasonals=[], seasonalEnabled=False,
                sections=[dict(id="offers", name="Offers", title="Special offers", kind="offers", enabled=True)])

with sync_playwright() as p:
    executable = os.environ.get("PLAYWRIGHT_CHROMIUM_PATH")
    browser = p.chromium.launch(**({"executable_path": executable, "args":["--no-sandbox"]} if executable else {"channel":"chrome"}))
    api = p.request.new_context()
    def configure(offers):
        assert api.post(control, data={"document": document(offers)}).ok
    def page(width=1280, height=900, **options):
        ctx = browser.new_context(viewport={"width":width,"height":height}, **options)
        pg = ctx.new_page()
        pg.on("pageerror", lambda error: print(f"Browser page error: {error}",flush=True))
        pg.route("https://www.googletagmanager.com/**",lambda r:r.fulfill(content_type="application/javascript",body=""))
        pg.route("**/images/popup-fixture.png",lambda r:r.fulfill(content_type="image/svg+xml",body=image))
        return ctx, pg
    def absent(pg):
        pg.wait_for_timeout(1600)  # intentionally wait beyond the nonblocking entry delay
        expect(pg.get_by_role("dialog")).to_have_count(0)

    try:
        # Highest eligible campaign wins; a different promotion must not stack.
        configure([row("priority-low",priority=1),row("priority-high",priority=10)])
        ctx, pg = page()
        pg.goto(base+"/lk",wait_until="domcontentloaded")
        dialog=pg.get_by_role("dialog",name="priority-high")
        expect(dialog).to_be_visible(timeout=20000)
        expect(pg.get_by_role("dialog")).to_have_count(1)
        close=dialog.get_by_role("button",name="Close promotion")
        expect(close).to_be_focused()
        img=dialog.get_by_role("img",name="Portrait promotion, all edges")
        expect(img).to_be_visible()
        expect(img).to_have_js_property("complete", True)
        assert img.evaluate("i => getComputedStyle(i).objectFit === 'contain' && i.naturalHeight > i.naturalWidth")
        if os.environ.get("NEWSIS_POPUP_SCREENSHOT_DIR"):
            pg.screenshot(path=os.path.join(os.environ["NEWSIS_POPUP_SCREENSHOT_DIR"],"popup-desktop.png"))
        expect(dialog.get_by_role("link",name="Shop now")).to_have_attribute("href","/lk/store")
        # Repeated Tab remains within the modal, including the terms summary.
        for _ in range(6):
            pg.keyboard.press("Tab")
            assert dialog.evaluate("d => d.contains(document.activeElement)")
        pg.keyboard.press("Escape")
        expect(dialog).to_have_count(0)
        expect(pg.locator("#shop-main")).to_be_focused()
        assert pg.evaluate("localStorage.getItem('newsis-promotion-popup-day')")
        pg.reload(wait_until="domcontentloaded")
        absent(pg)
        # Simulate the stored prior day; no date or identifier leaves the browser.
        pg.evaluate("localStorage.setItem('newsis-promotion-popup-day', String(Number(localStorage.getItem('newsis-promotion-popup-day'))-1))")
        pg.reload(wait_until="domcontentloaded")
        expect(dialog).to_be_visible(timeout=20000)
        dialog.get_by_role("link",name="Shop now").click()
        expect(pg).to_have_url(base+"/lk/store")
        absent(pg)
        ctx.close()

        # Mobile-only selection, full artwork, bounded dialog, dismissible action.
        desktop = row("desktop-only", priority=99, mobile=False)
        configure([desktop,row("mobile-suitable",priority=1)])
        ctx, pg = page(390, 844, reduced_motion="reduce")
        pg.goto(base+"/lk",wait_until="domcontentloaded")
        dialog=pg.get_by_role("dialog",name="mobile-suitable")
        expect(dialog).to_be_visible(timeout=20000)
        rect=dialog.bounding_box()
        assert rect["x"]>=0 and rect["y"]>=0 and rect["width"]<=390 and rect["height"]<=844
        assert dialog.get_by_role("img").evaluate("i => getComputedStyle(i).objectFit === 'contain'")
        if os.environ.get("NEWSIS_POPUP_SCREENSHOT_DIR"):
            pg.screenshot(path=os.path.join(os.environ["NEWSIS_POPUP_SCREENSHOT_DIR"],"popup-mobile.png"))
        dialog.get_by_role("button",name="Close promotion").click()
        expect(dialog).to_have_count(0)
        ctx.close()

        # No query parameter can bypass the trusted admin preview bridge.
        ctx, pg=page()
        pg.goto(base+"/lk?storefrontPreview=1",wait_until="domcontentloaded")
        absent(pg)
        for path in ["/lk/cart","/lk/account","/lk/offers"]:
            pg.goto(base+path,wait_until="domcontentloaded")
            absent(pg)
        ctx.close()

        # Legacy, expired, inactive linked, unpublished and non-opted offers are excluded.
        legacy=row("legacy"); legacy.pop("popup")
        inactive=row("inactive",promotionId="not-active")
        expired=row("expired",endsAt=(now-timedelta(minutes=1)).isoformat())
        for offers in [[legacy],[inactive],[expired],[]]:
            configure(offers)
            ctx,pg=page()
            pg.goto(base+"/lk",wait_until="domcontentloaded")
            absent(pg)
            ctx.close()

        # Storage access failures do not break shopping; dismiss once per tab.
        configure([row("storage-unavailable")])
        ctx,pg=page()
        ctx.add_init_script("""const get=Storage.prototype.getItem, set=Storage.prototype.setItem; Storage.prototype.getItem=function(key){if(key==='newsis-promotion-popup-day')throw Error('denied');return get.call(this,key)}; Storage.prototype.setItem=function(key,value){if(key==='newsis-promotion-popup-day')throw Error('denied');return set.call(this,key,value)};""")
        pg.goto(base+"/lk",wait_until="domcontentloaded")
        dialog=pg.get_by_role("dialog",name="storage-unavailable")
        expect(dialog).to_be_visible(timeout=20000)
        dialog.get_by_role("button",name="Close promotion").click()
        expect(dialog).to_have_count(0)
        absent(pg)
        ctx.close()
        # A shopper who has already started using the page must not be interrupted.
        configure([row("interaction")])
        ctx,pg=page()
        pg.goto(base+"/lk",wait_until="domcontentloaded")
        pg.wait_for_timeout(250)
        pg.mouse.wheel(0, 120)
        absent(pg)
        ctx.close()
        print("Promotion popup: priority, once/day, keyboard/focus, CTA, mobile, safe paths, preview, inactive and storage fallback passed")
    finally:
        api.post(control,data={"document":None})
        api.dispose()
        browser.close()
