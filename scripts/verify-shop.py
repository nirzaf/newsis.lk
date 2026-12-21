from playwright.sync_api import sync_playwright
import sys,os
base=sys.argv[1]
with sync_playwright() as w:
 b=w.chromium.launch(channel="chrome")
 p=b.new_page(viewport={"width":1280,"height":830})
 p.set_default_timeout(26000)
 errors=[]
 p.on("pageerror",lambda e:errors.append(str(e)[:150]))
 p.on("response",lambda r:errors.append((r.status,r.url.split('?')[0][:100])) if r.status>=400 else None)
 for path,txt in [('/','Daily care'),('/lk/store','Bayrum'),('/product/shaving-gel-earth','300ml'),('/lk/categories/hair','Castor'),('/lk/search?q=Bayrum','1 product found'),('/lk/account','Welcome back to Newsis'),('/lk/cart','Your cart is empty'),('/tips','Perfect Shave'),('/gallery','After Shave')]:
  r=p.goto(base+path,wait_until="domcontentloaded")
  print(path,r.status,p.url,flush=True)
  p.get_by_text(txt,exact=False).first.wait_for()
  if path=='/':
   p.locator('.rail .heart').first.wait_for()
   p.get_by_text('Wellness',exact=True).first.wait_for()
   p.get_by_label("Next campaign").click()
   p.locator('.campaign a[href$=shaving-gel-earth]').wait_for(state='attached')
   p.locator('.rail .heart').first.click()
   p.reload()
   p.locator('.rail .heart[aria-pressed=true]').first.wait_for()
   p.get_by_label("Favourites",exact=True).click()
   p.locator('dialog .heart').click()
   p.get_by_text("Tap the heart",exact=False).wait_for()
   p.keyboard.press("Escape")
   p.get_by_label("Search",exact=True).click()
   p.get_by_label("Search products").fill("Bayrum")
   p.get_by_label("Search products").press("Enter")
   p.get_by_text("1 product found",exact=False).wait_for()
  if path=='/lk/store':
   print('count',p.locator('main a[href*="/products/"]').count())
   assert p.locator('main a[href*="/products/"]').count()==20
  if path.startswith('/product/'):
   p.get_by_text('Wellness',exact=True).first.wait_for()
   p.wait_for_timeout(700)
   for size,price in [('500ml','585.00'),('1L','1,050.00'),('300ml','385.00')]:
    p.get_by_text(size,exact=True).first.click()
    p.get_by_text(price,exact=False).first.wait_for()
    print(size,p.locator('a[href*="daraz.lk"]').first.get_attribute('href',timeout=3500)[:84])
   p.get_by_text('Ingredients',exact=True).first.click()
   p.get_by_text('Glycerin',exact=True).first.wait_for()
  if path=='/gallery':p.wait_for_timeout(1200)
 p.set_viewport_size({"width":390,"height":844})
 for path in ['/lk','/lk/store','/lk/products/shaving-gel-earth']:
  p.goto(base+path,wait_until="domcontentloaded")
  p.wait_for_timeout(1200)
  assert p.evaluate('document.documentElement.scrollWidth')<=390
  if path=='/lk':
   p.get_by_label("Menu",exact=True).click()
   p.locator("dialog a[href='/lk/account']").wait_for()
   p.keyboard.press("Escape")
  print(path,p.evaluate('document.documentElement.scrollWidth'))
 print('browser errors',errors[:10])
 b.close()
 assert not errors, errors[:10]
