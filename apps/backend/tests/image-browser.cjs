// Local disposable fixture only. Uses the existing Field Sales Playwright installation.
const { chromium } = require("@playwright/test")
const { randomBytes } = require("node:crypto")
const sharp = require("sharp")
const assert = require("node:assert/strict")
const origin = "http://localhost:9000"
async function run() {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(25000)
    const errors = []
    page.on("pageerror", error => errors.push(error.name))
    const ids = []
    await page.route("**/*", route => {
      const req = route.request(), url = new URL(req.url())
      if (url.origin !== origin) return route.abort()
      if (url.pathname === "/admin/storefront/media" && req.method() === "POST") {
        ids.push(url.searchParams.get("requestId"))
        if (ids.length === 2) return route.fulfill({status:503,json:{message:"Temporary error"}})
      }
      return route.continue()
    })
    await page.goto(origin+"/app/login")
    await page.getByRole("textbox",{name:"Email"}).fill("admin@centre.invalid")
    await page.locator('input[type=password]').fill(require(process.argv[2]).password)
    await page.getByRole("button",{name:"Continue with Email"}).click()
    await page.waitForURL(url => !url.pathname.includes("login"))
    await page.getByText("Storefront",{exact:true}).first().click()
    await page.getByText("Media Library",{exact:true}).first().click()
    await page.getByRole("button",{name:"Image settings"}).click()
    await page.getByText("Restore defaults").click()
    await page.getByRole("button",{name:"Cancel"}).click()
    const buffer = await sharp(randomBytes(1200*800*3),{raw:{width:1200,height:800,channels:3}}).png().toBuffer()
    await page.getByLabel("Upload media files").setInputFiles(["first.png","second.png"].map(name=>({name,buffer,mimeType:"image/png"})))
    await page.getByRole("button",{name:"Retry second.png"}).click()
    const results = page.getByLabel("Upload results")
    await results.getByText(/Saved successfully/).nth(1).waitFor()
    assert.equal(ids.length,3)
    assert.ok(ids[1] && ids[1]===ids[2] && ids[0]!==ids[1])
    assert.match(await results.innerText(),/smaller/)
    await results.locator("img").evaluateAll(images=>Promise.all(images.map(i=>i.decode())))
    await page.locator(".sfm-drop").evaluate((el,bytes)=>{
      const dataTransfer=new DataTransfer()
      dataTransfer.items.add(new File([new Uint8Array(bytes)],"drop.png",{type:"image/png"}))
      el.dispatchEvent(new DragEvent("drop",{bubbles:true,dataTransfer}))
    },[...await sharp(buffer).resize(100).png().toBuffer()])
    await results.getByText("drop.png").waitFor()
    await results.getByText(/Saved successfully/).waitFor()
    assert.deepEqual(errors,[])
    console.log("PASS settings, upload, isolated retry, previews and drop")
  } finally { await browser.close() }
}
run().catch(error=>{console.error(error.message.split("\n")[0]);process.exitCode=1})
