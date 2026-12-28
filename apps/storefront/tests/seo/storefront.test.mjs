// Checks what a crawler receives from a built storefront. Build it with VITE_MEDUSA_BACKEND_URL=http://127.0.0.1:9100.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { after, before, describe, test } from "node:test"
import { setTimeout as wait } from "node:timers/promises"
import { categories, startMockStore } from "./mock-store.mjs"
import { checkPage, locations, read } from "./page.mjs"

const SITE = "https://newsis.lk"
const backend = "http://127.0.0.1:9100"
const origin = process.env.STOREFRONT_URL || "http://127.0.0.1:5190"
let mock, shop, catalogue

const get = (path, options) => read(origin + path, options)
const control = (path, body = {}) => fetch(`${backend}/test/${path}`, { method: "POST", body: JSON.stringify(body) })
const money = amount => "LKR " + amount.toLocaleString("en-US", { minimumFractionDigits: 2 })
const productPath = product => "/lk/products/" + product.handle
const inCategory = handle => catalogue.filter(product => product.categories[0].handle === handle)

before(async () => {
  mock = await startMockStore(9100)
  if (!process.env.STOREFRONT_URL) shop = spawn(process.execPath, ["server.mjs"], {
    cwd: new URL("../..", import.meta.url), stdio: "inherit",
    env: { ...process.env, PORT: new URL(origin).port, VITE_MEDUSA_BACKEND_URL: backend },
  })
  for (let attempt = 0; ; attempt++) {
    const up = await fetch(origin + "/health").then(response => response.ok, () => false)
    if (up) break
    assert.ok(attempt < 60, "The storefront did not start")
    await wait(250)
  }
  catalogue = (await (await fetch(backend + "/store/products?limit=100&fields=*variants,*categories,%2Bmetadata,variants.inventory_quantity")).json()).products
})
after(() => {
  shop?.kill()
  mock?.server.close()
  mock?.server.closeAllConnections()
})

describe("product lists without scripts", () => {
  test("every populated list shows name, link, image text, price and stock", async () => {
    const lists = categories.filter(c => c.handle !== "empty").map(c => ["/lk/categories/" + c.handle, inCategory(c.handle)])
    lists.push(["/lk/store", catalogue], ["/lk/collections/gift-sets", catalogue.filter(p => p.collection_id)])
    for (const [path, products] of lists) {
      const page = await get(path)
      assert.equal(page.status, 200, path)
      assert.ok(!page.text.includes("Loading products"), path)
      const parents = products.slice(0, 24)
      const expected = parents.flatMap(product => product.variants.map(variant => ({
        product, variant, href: productPath(product) + (product.variants.length > 1 ? "?variant=" + variant.id : ""),
      })))
      assert.deepEqual(page.cards.map(card => card.href), expected.map(item => item.href), path)
      page.cards.forEach((card, index) => {
        const { product, variant } = expected[index]
        assert.ok(card.text.includes(variant.title), card.text)
        assert.ok(card.alt.includes(product.title), `${path}: ${card.alt}`)
        assert.ok(card.text.includes(product.title), path)
        assert.ok(card.text.includes(money(variant.calculated_price.calculated_amount)), `${path}: ${card.text}`)
        assert.ok(card.text.includes(variant.inventory_quantity > 0 ? "In stock" : "Out of stock"), card.text)
      })
      const list = page.data.find(item => item["@type"] === "CollectionPage").mainEntity
      assert.equal(list.numberOfItems, products.length + expected.length - parents.length)
      assert.deepEqual(list.itemListElement.map(item => item.url), expected.map(item => SITE + item.href))
    }
  })

  test("search lists packs independently and accepts a size", async () => {
    const all = await get("/lk/search?q=shaving%20gel")
    assert.equal(all.cards.length, 3)
    const one = await get("/lk/search?q=shaving%20gel%20500ml")
    assert.deepEqual(one.cards.map(card => card.href), ["/lk/products/shaving-gel-earth?variant=variant_shaving-gel-earth_1"])
  })

  test("a sale shows both prices", async () => {
    const { cards } = await get("/lk/categories/skin")
    const card = cards.find(item => item.href.endsWith("/sale-scrub"))
    assert.ok(card.text.includes("LKR 750.00") && card.text.includes("LKR 1,000.00"), card.text)
  })

  test("page links reach every product and each page is its own canonical", async () => {
    const first = await get("/lk/categories/hair")
    const next = "/lk/categories/hair?page=2"
    assert.match(first.main, /<a class="shop-link"[^>]*href="\/lk\/categories\/hair\?page=2"[^>]*>Load more/)
    assert.ok(first.anchors.filter(href => href === next).length >= 2)
    const second = await get(next)
    assert.deepEqual(second.canonicals, [SITE + next])
    assert.ok(second.anchors.includes("/lk/categories/hair"))
    assert.notEqual(second.titles[0], first.titles[0])
    assert.notEqual(second.meta("description")[0], first.meta("description")[0])
    assert.deepEqual(new Set([...first.cards, ...second.cards].map(card => card.href)), new Set(inCategory("hair").map(productPath)))
    assert.equal(second.data.find(item => item["@type"] === "CollectionPage").mainEntity.itemListElement[0].position, 25)
  })

  test("page numbers outside the list are not found and malformed ones fall back to the clean page", async () => {
    assert.equal((await get("/lk/categories/hair?page=3")).status, 404)
    assert.equal((await get("/lk/store?page=999999")).status, 404)
    for (const value of ["0", "1", "-2", "1.5", "abc"]) {
      const page = await get("/lk/categories/hair?page=" + value)
      assert.equal(page.status, 200, value)
      assert.deepEqual(page.canonicals, [SITE + "/lk/categories/hair"], value)
    }
  })

  test("filters and other orders are not indexed, and tracking parameters keep the clean canonical", async () => {
    for (const query of ["sort=-title", "sort=low", "type=gels", "size=300ml", "max=500", "type=gels&page=2"]) {
      const page = await get("/lk/store?" + query)
      assert.equal(page.status, 200, query)
      assert.deepEqual(page.meta("robots"), ["noindex, follow"], query)
      assert.deepEqual(page.canonicals, [], query)
    }
    for (const query of ["utm_source=test", "gclid=1", "sort=title"])
      assert.deepEqual((await get("/lk/store?" + query)).canonicals, [SITE + "/lk/store"], query)
  })

  test("an empty category stays reachable and out of the index", async () => {
    const page = await get("/lk/categories/empty")
    assert.equal(page.status, 200)
    assert.ok(page.text.includes("No products found"))
    assert.deepEqual(page.meta("robots"), ["noindex, follow"])
  })
})

describe("one catalogue in every format", () => {
  test("page, structured data and Markdown agree with the store for every product", async () => {
    await Promise.all(catalogue.map(async product => {
      const [page, markdown] = await Promise.all([get(productPath(product)), get(productPath(product) + ".md")])
      assert.deepEqual(page.headings, [product.title + " \u2013 " + product.variants[0].title])
      const data = page.data.find(item => item["@type"].startsWith("Product"))
      const offers = (data.hasVariant ?? [data]).map(item => ({ sku: item.sku, ...item.offers }))
      assert.equal(offers.length, product.variants.length)
      product.variants.forEach((variant, index) => {
        const { calculated_amount: price, original_amount: original } = variant.calculated_price
        const stock = variant.inventory_quantity > 0
        assert.equal(offers[index].sku, variant.sku)
        assert.equal(offers[index].price, price.toFixed(2))
        assert.equal(offers[index].priceCurrency, "LKR")
        assert.equal(offers[index].availability, `https://schema.org/${stock ? "InStock" : "OutOfStock"}`)
        assert.equal(offers[index].priceSpecification?.price, original > price ? original.toFixed(2) : undefined)
        const row = markdown.html.split("\n").find(line => line.includes(variant.id))
        for (const value of [variant.title, variant.sku, money(price), stock ? "In stock" : "Out of stock"]) assert.ok(row.includes(value), `${row}: ${value}`)
      })
      // Every value a shopper can open on the page is in the response before any click.
      for (const value of [product.metadata.benefits[0], product.metadata.howToUse, product.metadata.marketingDetails]) {
        assert.ok(page.text.includes(value.replace(/\s+/g, " ")), value)
        assert.ok(markdown.html.includes(value), value)
      }
    }))
  })

  test("a product page links to its category, related products and guides", async () => {
    const page = await get("/lk/products/shaving-gel-earth")
    assert.ok(page.anchors.includes("/lk/categories/shave"))
    assert.ok(page.anchors.includes("/lk/blog#the-perfect-shave"))
    assert.equal(new Set(page.anchors.filter(href => href.startsWith("/lk/products/") && !href.includes("shaving-gel-earth"))).size, 4)
    const tonic = await get("/lk/products/hair-tonic-05")
    assert.deepEqual(tonic.anchors.filter(href => /^\/lk\/products\//.test(href)).filter((href, index, all) => all.indexOf(href) === index),
      ["06", "07", "08", "09"].map(number => "/lk/products/hair-tonic-" + number), "Related products come from the same category")
    assert.deepEqual(page.data.find(item => item["@type"] === "BreadcrumbList").itemListElement.map(item => item.name),
      ["Home", "All products", "Shaving", "Newsis Shaving Gel Earth"])
    assert.ok((await get("/lk/blog")).anchors.includes("/lk/products/shaving-gel-earth"))
  })

  test("sizes are variants of one canonical product", async () => {
    const path = "/lk/products/shaving-gel-earth"
    const page = await get(path + "?variant=variant_shaving-gel-earth_1")
    assert.deepEqual(page.canonicals, [SITE + path])
    const group = page.data.find(item => item["@type"] === "ProductGroup")
    for (const variant of catalogue.find(p => p.handle === "shaving-gel-earth").variants) {
      const detail = await get(path + "?variant=" + variant.id)
      assert.deepEqual(detail.headings, ["Newsis Shaving Gel Earth \u2013 " + variant.title])
      assert.ok(detail.main.includes('name="variant_id" value="' + variant.id + '"'))
      assert.ok(!detail.text.includes("Select Size"))
      assert.equal(detail.images.find(img => img.alt?.includes("Shaving Gel Earth"))?.src, variant.thumbnail)
      const others = detail.anchors.filter(link => link.startsWith(path + "?variant="))
      assert.equal(new Set(others).size, 2)
      assert.ok(!others.includes(path + "?variant=" + variant.id))
    }
    assert.deepEqual(group.variesBy, ["https://schema.org/size"])
    assert.deepEqual(group.hasVariant.map(item => item.size), ["300ml", "500ml", "1L"])
  })

  test("only a valid barcode is published", async () => {
    const data = async handle => (await get("/lk/products/" + handle)).data.find(item => item["@type"] === "Product")
    assert.equal((await data("after-shave")).gtin, "4006381333931")
    assert.equal((await data("sale-scrub")).gtin, undefined)
  })

  test("text from the ERP cannot become markup, and internal fields stay private", async () => {
    for (const path of ["/lk/products/beard-oil", "/lk/categories/beard", "/lk/store", "/lk", "/lk/products/beard-oil.md", "/llms.txt"]) {
      const { html } = await get(path)
      if (!/\.(md|txt)$/.test(path)) assert.ok(!html.includes("</script><b>"), path)
      assert.ok(!html.includes("INTERNAL"), path)
    }
  })

  test("Markdown is a copy and does not compete with the page", async () => {
    const copy = await get("/lk/products/after-shave.md")
    assert.equal(copy.headers.get("x-robots-tag"), "noindex")
    assert.match(copy.headers.get("content-type"), /^text\/markdown/)
    assert.ok(copy.html.includes(`Canonical URL: ${SITE}/lk/products/after-shave\n`))
    const negotiated = await get("/lk/products/after-shave", { headers: { Accept: "text/markdown" } })
    assert.match(negotiated.headers.get("content-type"), /^text\/markdown/)
    assert.equal(negotiated.headers.get("x-robots-tag"), null)
    assert.match(negotiated.headers.get("vary"), /accept/i)
  })
})

describe("discovery", () => {
  test("the sitemap lists every canonical page once, and each one is complete", async () => {
    const sitemap = await get("/sitemap.xml")
    assert.match(sitemap.headers.get("content-type"), /^application\/xml/)
    const urls = locations(sitemap.html)
    assert.equal(new Set(urls).size, urls.length)
    const paths = urls.map(url => url.replace(SITE, ""))
    for (const path of ["/lk", "/lk/store", "/lk/blog", "/lk/gallery", "/lk/about", "/lk/contact", "/lk/shipping", "/lk/returns", "/lk/faq",
      "/lk/categories/hair", "/lk/categories/shave", "/lk/collections/gift-sets", ...catalogue.map(productPath)]) assert.ok(paths.includes(path), path)
    for (const path of paths) assert.ok(!/\?|cart|checkout|account|search|our-story|empty/.test(path), path)
    const pages = await Promise.all(paths.map(path => get(path)))
    const problems = pages.flatMap((page, index) => checkPage(page, urls[index]).map(problem => `${paths[index]}: ${problem}`))
    assert.deepEqual(problems, [])
    for (const field of [page => page.titles[0], page => page.meta("description")[0]]) {
      const values = pages.map(field)
      assert.deepEqual(values.filter((value, index) => values.indexOf(value) !== index), [])
    }
    // Header and footer links must work without scripts on every page.
    for (const page of pages) assert.ok(page.anchors.includes("/lk/categories/hair"))
  })

  test("robots.txt points to the sitemap and lets crawlers read noindex", async () => {
    const { html, status } = await get("/robots.txt")
    assert.equal(status, 200)
    assert.ok(html.includes(`Sitemap: ${SITE}/sitemap.xml`))
    for (const path of ["cart", "checkout", "account", "order/"]) assert.ok(!html.includes(`Disallow: /*/${path}\n`), path)
    assert.ok(!html.includes("/commerce"))
  })

  test("llms.txt describes the real shop", async () => {
    const { html, status, headers } = await get("/llms.txt")
    assert.equal(status, 200)
    assert.match(headers.get("content-type"), /^text\/plain/)
    assert.ok(html.includes("NEWSIS is a Sri Lankan personal care and grooming brand."))
    assert.ok(!/cloth/i.test(html))
    const links = [...html.matchAll(/\]\((\S+)\)/g)].map(([, link]) => link)
    for (const path of ["/lk", "/lk/store", "/lk/blog", "/lk/gallery", "/lk/about", "/lk/contact", "/lk/shipping", "/lk/returns", "/lk/faq", "/sitemap.xml",
      ...catalogue.map(productPath), "/lk/categories/hair"]) assert.ok(links.includes(SITE + path), path)
    const statuses = await Promise.all(links.map(async link => [(await get(link.replace(SITE, ""))).status, link]))
    assert.deepEqual(statuses.filter(([code]) => code !== 200), [])
  })

  test("private pages cannot be indexed or stored", async () => {
    for (const path of ["/lk/cart", "/lk/checkout?step=addresses", "/lk/account", "/lk/account/orders"]) {
      const page = await get(path)
      assert.equal(page.headers.get("x-robots-tag"), "noindex, nofollow", path)
      assert.equal(page.headers.get("cache-control"), "private, no-store", path)
      assert.deepEqual(page.meta("robots"), ["noindex, nofollow"], path)
    }
    const search = await get("/lk/search?q=gel")
    assert.deepEqual(search.meta("robots"), ["noindex, follow"])
  })

  test("public pages set no cookies and allow only a short shared cache", async () => {
    for (const path of ["/lk", "/lk/store", "/lk/categories/hair", "/lk/products/after-shave", "/lk/blog"]) {
      const { headers } = await get(path)
      assert.equal(headers.get("set-cookie"), null, path)
      assert.equal(headers.get("cache-control"), "public, max-age=0, s-maxage=60, stale-while-revalidate=60", path)
    }
  })

  test("other spellings lead to one address", async () => {
    for (const [from, status, to] of [
      ["/lk/products", 301, "/lk/store"], ["/lk/products?page=2", 301, "/lk/store?page=2"],
      ["/lk/store/", 308, "/lk/store"], ["/LK/store", 308, "/lk/store"], ["/lk/categories/hair/?page=2", 308, "/lk/categories/hair?page=2"],
      ["//example.com/", 308, "/example.com"], ["/product/after-shave", 301, "/lk/products/after-shave"], ["/tips", 301, "/lk/blog"],
    ]) {
      const response = await get(from)
      assert.equal(response.status, status, from)
      const target = new URL(response.headers.get("location"), origin)
      assert.equal(target.origin, new URL(origin).origin, from)
      assert.equal(target.pathname + target.search, to, from)
    }
    assert.deepEqual((await get("/lk/our-story")).canonicals, [SITE + "/lk/about"])
  })

  test("missing pages answer 404 and say so", async () => {
    for (const path of ["/lk/products/none", "/lk/categories/none", "/lk/collections/none", "/zz/store", "/lk/none"]) {
      const page = await get(path)
      assert.equal(page.status, 404, path)
      assert.match(page.titles[0], /^Page not found/, path)
      assert.deepEqual(page.canonicals, [], path)
      assert.equal(page.headers.get("cache-control"), "private, no-store", path)
    }
    assert.equal((await get("/lk/products/none.md")).status, 404)
  })
})

// These change the test shop, so they come last.
describe("changes in the shop", () => {
  test("a new price, a sold-out product and a removed product appear within a minute", async () => {
    const seen = async () => {
      const [page, copy, list, gone] = await Promise.all(
        ["/lk/products/hair-tonic-02", "/lk/products/hair-tonic-02.md", "/lk/categories/hair", "/lk/products/hair-tonic-03"].map(path => get(path)))
      const card = list.cards.find(item => item.href.endsWith("/hair-tonic-02")).text
      const { offers } = page.data.find(item => item["@type"] === "Product")
      return offers.price === "999.00" && offers.availability.endsWith("OutOfStock") && copy.html.includes("LKR 999.00")
        && card.includes("LKR 999.00") && card.includes("Out of stock")
        && gone.status === 404 && !list.cards.some(item => item.href.endsWith("/hair-tonic-03"))
    }
    assert.equal(await seen(), false)
    await control("product", { handle: "hair-tonic-02", price: 999, stock: 0 })
    await control("product", { handle: "hair-tonic-03", remove: true })
    const changed = Date.now()
    while (!await seen()) {
      assert.ok(Date.now() - changed < 60_000, "Old catalogue data is still shown after a minute")
      await wait(1000)
    }
  })

  test("an outage is an error, not a missing or empty page", async () => {
    await control("fail", { paths: ["/store/products"] })
    // These lists and products have not been read yet, so nothing is cached for them.
    for (const path of ["/lk/store?sort=-created_at", "/lk/products/never-read"]) {
      const page = await get(path)
      assert.equal(page.status, 500, path)
      assert.equal(page.headers.get("cache-control"), "private, no-store", path)
    }
    const copy = await get("/lk/products/never-read.md")
    assert.equal(copy.status, 503)
    assert.ok(copy.headers.get("retry-after"))
    await control("fail", { paths: [] })
    assert.equal((await get("/lk/products/never-read")).status, 404)
  })
})
