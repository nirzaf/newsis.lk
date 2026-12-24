import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { createServer } from "vite"

let vite
const load = path => vite.ssrLoadModule("/src/lib/" + path)
before(async () => {
  const src = new URL("../../src", import.meta.url).pathname
  vite = await createServer({
    configFile: false, root: new URL("../..", import.meta.url).pathname, resolve: { alias: { "@": src } },
    server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true },
  })
})
after(() => vite.close())

test("a barcode needs a known length and a right check digit", async () => {
  const { validGtin } = await load("catalog/product.ts")
  for (const code of ["4006381333931", "96385074", "036000291452", " 4006381333931 "]) assert.equal(validGtin(code), code.trim())
  for (const code of ["4006381333932", "12345", "N078", "", null, undefined]) assert.equal(validGtin(code), undefined)
})

test("long descriptions end at a word", async () => {
  const { describe } = await load("seo/head.ts")
  assert.equal(describe("  Short\n text. ", "x"), "Short text.")
  assert.equal(describe("", "Fallback"), "Fallback")
  const long = describe("Hair tonic with a long description, ".repeat(10), "x")
  assert.ok(long.length <= 160 && /\w…$/.test(long), long)
})

test("structured data cannot close its script element", async () => {
  const { serializeJsonLd } = await load("seo/structured-data.ts")
  const name = '</script><script>alert("x")</script>\u2028'
  const json = serializeJsonLd([{ "@type": "Product", name }])
  assert.ok(!json.includes("<") && !json.includes("\u2028"))
  assert.equal(JSON.parse(json)["@graph"][0].name, name)
})

test("a listing address has one meaning", async () => {
  const { readListing, listingQuery, pageUrl } = await load("catalog/listing.ts")
  assert.deepEqual(readListing({}), { sort: "title", filtered: false, priceSort: false, page: 1, clean: true })
  assert.equal(readListing({ page: 3 }).page, 3)
  assert.equal(readListing({ page: "3" }).page, 3)
  for (const page of ["x", 0, -1, 1.5, "", null, 1]) assert.equal(readListing({ page }).page, 1)
  assert.equal(readListing({ page: 3, type: "gels" }).page, 1)
  assert.equal(readListing({ sort: "unknown" }).clean, true)
  assert.equal(readListing({ sort: "-title" }).clean, false)
  assert.equal(readListing({ max: 0 }).filtered, true)
  // The server reads parsed values and the browser reads text. Both must lead to one request.
  assert.deepEqual(listingQuery({ regionId: "r", search: { page: 2, sort: "-title" } }), listingQuery({ regionId: "r", search: { page: "2", sort: "-title" } }))
  assert.equal(pageUrl("/lk/store", 1), "/lk/store")
  assert.equal(pageUrl("/lk/store", 2), "/lk/store?page=2")
})

test("hreflang appears only when a page has real versions", async () => {
  const { buildHead } = await load("seo/head.ts")
  const head = countryCodes => buildHead({ siteUrl: "https://newsis.lk", title: "T", description: "D", canonical: "https://newsis.lk/lk/store", countryCodes, path: "/store" })
    .links.filter(link => link.rel === "alternate").map(link => link.href)
  assert.deepEqual(head(["lk"]), [])
  assert.deepEqual(head(["lk", "ae"]), ["https://newsis.lk/lk/store", "https://newsis.lk/ae/store"])
})

test("the sitemap takes its dates from the catalogue and leaves out empty lists", async () => {
  const { sitemapEntries, renderSitemap } = await load("seo/sitemap.ts")
  const entries = sitemapEntries({
    origin: "https://newsis.lk", countryCode: "lk", collections: [],
    categories: [{ id: "a", handle: "hair", updated_at: "2026-01-01T00:00:00Z" }, { id: "b", handle: "empty", updated_at: "2026-01-01T00:00:00Z" }],
    products: [{ handle: "one", updated_at: "2026-02-01T00:00:00Z", categories: [{ id: "a" }] }, { handle: "two&", updated_at: "not a date", categories: [] }],
  })
  const date = path => entries.find(entry => entry.loc.endsWith(path))?.lastmod
  assert.equal(date("/categories/hair"), "2026-02-01T00:00:00.000Z")
  assert.equal(date("/products/two&"), undefined)
  assert.equal(date("/lk/blog"), undefined)
  assert.ok(!entries.some(entry => entry.loc.includes("empty")))
  assert.ok(renderSitemap(entries).includes("two&#38;"))
})

test("a product without a price or a policy publishes neither", async () => {
  const { toCatalogProduct } = await load("catalog/product.ts")
  const { productData } = await load("seo/structured-data.ts")
  const product = toCatalogProduct({
    id: "p", handle: "h", title: "Newsis Test", description: null, images: [], options: [],
    metadata: { benefits: "One benefit", ingredients: "Hidden", erp_template: "Hidden" }, variants: [{ id: "v", title: "200ml", manage_inventory: true, inventory_quantity: 0 }],
  }, "https://newsis.lk/lk/products/h")
  assert.ok(!JSON.stringify(product).includes("Hidden"))
  assert.deepEqual(product.benefits, ["One benefit"])
  const data = JSON.parse(JSON.stringify(productData(product, "https://newsis.lk")))
  for (const key of ["offers", "sku", "gtin", "image", "category"]) assert.ok(!(key in data), key)
})
