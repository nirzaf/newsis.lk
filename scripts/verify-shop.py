from playwright.sync_api import expect, sync_playwright
import sys
base=sys.argv[1]
with sync_playwright() as w:
 b=w.chromium.launch(channel="chrome")
 p=b.new_page(viewport={"width":1280,"height":830})
 p.route("https://www.googletagmanager.com/**", lambda route: route.fulfill(content_type="application/javascript",body=""))
 p.set_default_timeout(26000)
 errors=[]
 p.on("pageerror",lambda e:errors.append(str(e)[:150]))
 p.on("response",lambda r:errors.append((r.status,r.url.split('?')[0][:100])) if r.status>=400 else None)
 for path,txt in [('/','Daily favourites'),('/lk/store','Bayrum'),('/product/shaving-gel-earth','300ml'),('/lk/categories/hair','Castor'),('/lk/search?q=Bayrum','1 product found'),('/lk/account','Welcome back to Newsis'),('/lk/cart','Your cart is empty'),('/tips','Perfect Shave'),('/gallery','After Shave')]:
  r=p.goto(base+path,wait_until="domcontentloaded")
  print(path,r.status,p.url,flush=True)
  p.get_by_text(txt,exact=False).first.wait_for()
  if path=='/':
   p.locator('.rail .heart').first.wait_for()
   p.get_by_text('Wellness',exact=True).first.wait_for()
   directory = p.get_by_role("navigation", name="Shop by category")
   expect(directory.get_by_role("link", name="Hair care", exact=True)).to_have_attribute("href", "/lk/categories/hair")
   previous = p.get_by_label("Previous products")
   following = p.get_by_label("Next products")
   expect(previous).to_be_disabled()
   following.click()
   expect(following).to_be_disabled()
   previous.click()
   expect(previous).to_be_disabled()
   p.get_by_label("Next campaign").click()
   p.locator('.campaign a[href$=shaving-gel-earth]').wait_for(state='attached')
   p.locator('.rail .heart').first.click()
   p.reload()
   p.locator('.rail .heart[aria-pressed=true]').first.wait_for()
   p.get_by_label("Favourites",exact=True).click()
   p.locator('dialog .heart').click()
   p.get_by_text("Tap the heart",exact=False).wait_for()
   p.keyboard.press("Escape")
   p.get_by_role("button",name="Search",exact=True).click()
   expect(p.get_by_label("Search products")).to_be_focused()
   p.get_by_label("Search products").fill("   ")
   p.get_by_label("Search products").press("Enter")
   expect(p.get_by_role("dialog", name="Search")).to_be_visible()
   p.get_by_label("Search products").fill("Bayrum")
   p.get_by_label("Search products").press("Enter")
   p.get_by_text("1 product found",exact=False).wait_for()
  if path=='/lk/store':
   print('count',p.locator('main a[href*="/products/"]').count())
   assert p.locator('main a[href*="/products/"]').count()==20
   expect(p.locator(".catalog-tools [role=status]")).to_have_text("20 products")
   first = p.locator(".catalog-card a").first
   original = first.get_attribute("href")
   p.get_by_label("Sort products").select_option("-title")
   expect(first).not_to_have_attribute("href", original, timeout=15000)
   p.get_by_role("link", name="Shave gels", exact=True).click()
   expect(p.locator(".catalog-bar [role=status]")).to_have_text("2 products")
   p.get_by_role("checkbox",name="500ml").check()
   ceiling=p.get_by_role("spinbutton",name="Up to LKR")
   ceiling.fill("500")
   expect(p.locator(".catalog-bar [role=status]")).to_have_text("0 products")
   ceiling.fill("600")
   p.get_by_label("Sort products").select_option("low")
   p.reload()
   expect(p.locator(".catalog-card")).to_have_count(2)
   expect(first.locator(".catalog-price")).to_contain_text("585.00")
   p.locator('.catalog-card a[href*="/products/shaving-gel-earth"]').click()
   expect(p.get_by_role("radio",name="500ml")).to_be_checked()
   p.go_back()
   p.get_by_role("button",name="Clear all").click()
   expect(p.locator(".catalog-bar [role=status]")).to_have_text("20 products")
  if path=='/lk/categories/hair':
   expect(p.locator(".catalog-tools a[aria-current=page]")).to_have_text("Hair care")
  if path.startswith('/product/'):
   p.get_by_text('Wellness',exact=True).first.wait_for()
   p.wait_for_timeout(700)
   for size,price in [('500ml','585.00'),('1L','1,050.00'),('300ml','385.00')]:
    p.get_by_text(size,exact=True).first.click()
    p.get_by_text(price,exact=False).first.wait_for()
    print(size,p.locator('a[href*="daraz.lk"]').first.get_attribute('href',timeout=3500)[:84])
   expect(p.get_by_text('Ingredients',exact=True)).to_have_count(0)
  if path=='/gallery':p.wait_for_timeout(1200)
 p.set_viewport_size({"width":390,"height":844})
 for path in ['/lk','/lk/store','/lk/products/shaving-gel-earth']:
  p.goto(base+path,wait_until="domcontentloaded")
  p.wait_for_timeout(1200)
  assert p.evaluate('document.documentElement.scrollWidth')<=390
  if path=='/lk':
   p.get_by_role("button", name="Earth", exact=True).click()
   expect(p.locator(".campaign a")).to_have_attribute("href", "/lk/products/shaving-gel-earth")
   p.get_by_label("Menu",exact=True).click()
   p.locator("dialog a[href='/lk/account']").wait_for()
   p.keyboard.press("Escape")
  if path=='/lk/store':
   p.get_by_role("button",name="Filters").click()
   p.get_by_role("checkbox",name="Hair tonics").check()
   p.get_by_role("button",name="Show 5 products").click()
   expect(p.locator(".catalog-card")).to_have_count(5)
   expect(p.locator("#filters")).to_be_hidden()
  print(path,p.evaluate('document.documentElement.scrollWidth'))
 # Isolate simulated Store API failures from the real response checks above.
 if base.startswith(("http://127.0.0.1:", "http://localhost:")):
  preview = b.new_page(viewport={"width":320,"height":740}, reduced_motion="reduce")
  preview.route("https://www.googletagmanager.com/**", lambda route: route.fulfill(content_type="application/javascript",body=""))
  preview.set_default_timeout(15000)
  endpoint = "**/commerce/store/products?*"
  preview.route(endpoint, lambda route: route.fulfill(status=503, json={"message":"Offline"}))
  # The first products come with the page, so change the order to make the browser ask for a list.
  preview.goto(base+"/lk/store",wait_until="networkidle")
  preview.locator(".catalog-card").first.wait_for()
  preview.get_by_label("Sort products").select_option("-title")
  preview.get_by_text("Loading products…").wait_for()
  retry = preview.get_by_role("button", name="Try again")
  retry.wait_for()
  preview.unroute(endpoint)
  preview.route(endpoint, lambda route: route.fulfill(json={"products":[],"count":0,"limit":24,"offset":0}))
  retry.click()
  preview.get_by_text("No products found.").wait_for()
  assert preview.evaluate("document.documentElement.scrollWidth <= innerWidth")
  preview.unroute(endpoint)
  preview.get_by_label("Sort products").select_option("-created_at")
  preview.locator(".catalog-card").first.wait_for()
  print("Loading, error, retry, empty and recovery states passed")
  # Exercise quick add and the smallest cart layout using isolated store responses.
  preview.unroute(endpoint)
  variant = {"id":"variant_preview", "title":"500ml", "manage_inventory":True, "inventory_quantity":2,
             "calculated_price":{"calculated_amount":585,"original_amount":585,"currency_code":"lkr"}}
  product = {"id":"prod_preview","title":"Newsis Shaving Gel Earth","handle":"shaving-gel-earth","variants":[variant]}
  preview.route(endpoint, lambda route: route.fulfill(json={"products":[product],"count":1,"limit":24,"offset":0}))
  cart = {"id":"cart_preview","currency_code":"lkr","items":[],"promotions":[],"total":0,"subtotal":0,
          "item_subtotal":0,"tax_total":0,"shipping_total":0,"discount_total":0}
  requests=[]
  def cart_api(route):
   if route.request.method=="POST" and "/line-items" in route.request.url:
    data=route.request.post_data_json
    requests.append(data)
    if len(requests)==1:
     return route.fulfill(status=409,json={"message":"Stock changed"})
    quantity=data["quantity"]
    amount=585*quantity
    cart.update(total=amount,subtotal=amount,item_subtotal=amount,items=[
     {"id":"item_preview","product_title":product["title"],"title":product["title"],"variant_title":"500ml",
      "variant_id":variant["id"],"unit_price":585,"quantity":quantity,"total":amount,"original_total":amount}])
   route.fulfill(json={"cart":cart})
  preview.route("**/commerce/store/carts**", cart_api)
  preview.goto(base+"/lk/store",wait_until="networkidle")
  preview.get_by_label("Sort products").select_option("-title")
  expect(preview.locator(".catalog-card")).to_have_count(1)
  add=preview.get_by_role("button", name="Add to cart",exact=True)
  add.click()
  expect(preview.get_by_role("alert")).to_contain_text("Couldn’t add")
  expect(preview.get_by_label("Cart, 0 items")).to_be_visible()
  add.click()
  bag=preview.get_by_role("dialog",name="Shopping Cart")
  expect(bag).to_contain_text("500ml")
  expect(bag).to_contain_text("585.00")
  assert bag.evaluate("el => el.scrollWidth <= el.clientWidth")
  bag.get_by_role("link",name="Go to cart").click()
  expect(preview.locator(".cart-line")).to_contain_text("585.00")
  expect(bag).to_be_hidden()
  preview.locator(".cart-line").get_by_role("button",name="Increase quantity").click()
  expect(preview.locator(".cart-summary")).to_contain_text("1,170.00")
  assert preview.evaluate("document.documentElement.scrollWidth <= innerWidth")
  assert [x["quantity"] for x in requests]==[1,1,2]
  assert requests[1]["variant_id"]==variant["id"]
  print("Stock error, retry, quick add and 320px cart checks passed")
  preview.close()
 print('browser errors',errors[:10])
 b.close()
 assert not errors, errors[:10]
