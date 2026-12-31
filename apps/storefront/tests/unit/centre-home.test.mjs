import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { createElement as h } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterContextProvider } from "@tanstack/react-router"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createServer } from "vite"

let vite, Home, CentreContext, CartProvider, defaultDocument, products, categoryOptions, model, router, queryKeys

before(async () => {
  const src = new URL("../../src", import.meta.url).pathname
  vite = await createServer({
    configFile: false, root: new URL("../..", import.meta.url).pathname, resolve: { alias: { "@": src } },
    server: { middlewareMode: true, watch: null, hmr: false, ws: false }, appType: "custom", logLevel: "error",
    optimizeDeps: { noDiscovery: true }, esbuild: { jsx: "automatic" },
  })
  const load = path => vite.ssrLoadModule("/src/" + path)
  Home = (await load("pages/home.tsx")).default
  CentreContext = (await load("lib/centre/context.tsx")).CentreContext
  CartProvider = (await load("lib/context/cart.tsx")).CartProvider
  defaultDocument = (await load("lib/centre/types.ts")).defaultDocument
  model = await load("components/centre-home/model.ts")
  queryKeys = (await load("lib/utils/query-keys.ts")).queryKeys
  products = await load("lib/hooks/use-products.ts")
  categoryOptions = (await load("lib/hooks/use-categories.ts")).categoryOptions
  const root = createRootRoute({ loader: () => ({}) })
  const country = createRoute({ path: "$countryCode", getParentRoute: () => root })
  const route = createRoute({
    path: "/", getParentRoute: () => country,
    loader: () => ({ countryCode: "lk", region: { id: "region" } }),
  })
  router = createRouter({
    history: createMemoryHistory({ initialEntries: ["/lk"] }),
    routeTree: root.addChildren([country.addChildren([route])]),
  })
  await router.load()
})
after(() => vite?.close())

function render(document, seed = [], now = Date.parse("2027-02-01T00:00:00Z")) {
  const client = new QueryClient()
  client.setQueryData(categoryOptions().queryKey, [
    { id: "one", handle: "hair", name: "Hair" },
    { id: "two", handle: "skin", name: "Skin" },
    { id: "three", handle: "sub", name: "Sub", parent_category_id: "two" },
  ])
  client.setQueryData(queryKeys.collections.list("id,title,handle", { limit: 8 }), [
    { id: "sale", title: "A sample collection", handle: "sample" },
  ])
  for (const [params, items] of seed) {
    client.setQueryData(products.productsInfiniteQueryOptions(params).queryKey, {
      pageParams: [1], pages: [{ products: items, count: items.length, next_page: null }],
    })
  }
  const reading = { snapshot: { document, now, revision: 1 }, started: 0 }
  const html = renderToStaticMarkup(h(RouterContextProvider, { router },
    h(QueryClientProvider, { client }, h(CentreContext.Provider, { value: reading }, h(CartProvider, null, h(Home))))))
  client.clear()
  return html
}

function ordered(html, ...labels) {
  let position = -1
  for (const label of labels) {
    const next = html.indexOf(label, position + 1)
    assert.ok(next > position, "Missing or out of order: " + label)
    position = next
  }
}

const hair = { id: "a", title: "Sample tonic", handle: "tonic", variants: [] }
const skin = { id: "b", title: "Sample lotion", handle: "lotion", variants: [] }

test("the five original blocks render in order with the loader's prefetched product query", () => {
  const doc = defaultDocument()
  const html = render(doc, [[products.homeProductsQuery("region"), [hair]]])
  ordered(html, 'class="boutique"', 'class="campaign"', 'href="/lk/products/rose-tonic"',
    'srcSet="/hero/rose-mobile.jpg"', 'src="/hero/rose-desktop.jpg"', "<video", "The hair care collection",
    "<h1><em>Rose</em> Hair Tonic</h1>", 'aria-label="Play animation"', 'aria-label="Next campaign"',
    'aria-label="Earth"', 'class="shop-width"', 'class="category-title"', "Shop by category", 'class="directory"',
    "Hair care", "Daily favourites", 'class="centre-products rail"', "Sample tonic", "View all products",
    'class="collections"', "Hair Care", "Skin Care", 'class="editorial"', "The Newsis Journal",
    "Everyday grooming", 'href="/lk/blog"', "Read the guides")
  assert.equal(html.match(/class="shop-width"/g).length, 1)
  assert.doesNotMatch(html, /Special offers|Flash sales|Start slideshow|Pause slideshow|categories\/sub|Loading products/)
  assert.equal(model.videoSource(doc.heroes[0], true), "/hero/rose-mobile.mp4")
  assert.equal(model.videoSource(doc.heroes[0], false), "/hero/rose-desktop.mp4")
})

test("Earth can move first or be the only banner, and the journal can precede the full-width hero", () => {
  const doc = defaultDocument()
  doc.heroes[0].enabled = false
  doc.sections = [doc.sections[4], doc.sections[0], doc.sections[1]]
  const html = render(doc)
  ordered(html, "The Newsis Journal", 'data-slide="earth"', 'href="/lk/products/shaving-gel-earth"',
    "/images/earth.jpg", "<h1><em>Earth</em> Shaving Gel</h1>", "Shop by category")
  assert.doesNotMatch(html, /Rose|<video|Previous campaign|Next campaign|class="dots"|Daily favourites/)
  doc.heroes = []
  assert.doesNotMatch(render(doc), /class="campaign"/)
})

test("seasonal decorations follow the server snapshot and the off switch", () => {
  const doc = defaultDocument()
  const christmas = Date.parse("2026-12-25T10:30:00Z")
  assert.match(render(doc, [], christmas), /festive-sky.*Merry Christmas/)
  assert.match(render(doc, [], Date.parse("2026-12-31T14:00:00Z")), /festive-sky.*Happy New Year 2027/)
  doc.seasonalEnabled = false
  assert.doesNotMatch(render(doc, [], christmas), /festive-sky|Merry Christmas/)
})

test("managed media, links, alignment and copy render without raw HTML or external redirects", () => {
  const doc = defaultDocument()
  doc.sections = [doc.sections[0]]
  doc.heroes = [{
    enabled: true, id: "custom", title: "A & B", subtitle: "A selection", badge: "New", alt: "A display",
    image: "/images/product.jpg", mobileImage: "/images/portrait.jpg", video: "/hero/video.webm",
    poster: "/images/still.jpg", mobilePlayback: false, align: "right", position: "bottom",
    focalX: 12, focalY: 34, overlay: "#522044", opacity: 25, transition: "slide",
    description: "<script>blocked()</script>", categoryIds: ["two"], cta: "Browse",
  }]
  const html = render(doc)
  for (const expected of ["--hero-focus:12% 34%", 'data-align="right"', 'data-position="bottom"',
    'data-transition="slide"', 'href="/lk/categories/skin"', "opacity:0.25", 'poster="/images/still.jpg"',
    'srcSet="/images/portrait.jpg"', "A &amp; B", "&lt;script&gt;", "Browse"]) assert.ok(html.includes(expected), expected)
  assert.doesNotMatch(html, /<script>|rose-desktop|autoplay/i)
  doc.heroes[0].href = "https://example.org"
  doc.heroes[0].image = "https://example.org/image.png"
  doc.heroes[0].background = "url(https://example.org/image.png)"
  assert.doesNotMatch(render(doc), /example\.org|<a |Browse/)
  for (const url of ["javascript:alert(1)", "//example.org", "/lk/../admin", "/lk/\\example.org", "/lkit"]) {
    assert.equal(model.destination(url, "/lk"), undefined)
  }
  assert.equal(model.destination("/lk/store?sort=title", "/ae"), "/ae/store?sort=title")
})

test("mobile visibility, video choice and horizontal-only swipes", () => {
  const { visible, videoSource, swipe } = model
  const [rose, earth] = defaultDocument().heroes
  const slides = [rose, { ...earth, mobile: false }, { ...rose, archived: true }, { ...earth, enabled: false }]
  assert.deepEqual(visible(slides, true), [rose])
  assert.equal(visible(slides, false).length, 2)
  assert.equal(videoSource({ ...rose, mobilePlayback: false }, true), undefined)
  assert.equal(videoSource({ ...rose, mobileVideo: "" }, true), rose.video)
  assert.equal(videoSource({ ...rose, mobileVideo: "", mobilePlayback: undefined }, true), undefined)
  assert.equal(videoSource({ ...rose, video: "javascript:alert(1)" }, false), undefined)
  assert.deepEqual([[46, 2], [-85, 30], [80, 81], [45, 0]].map(([x,y]) => swipe(x,y)), [1, -1, 0, 0])
})

test("product selections respect rank, visibility, region, limits and the selected layout", () => {
  const doc = defaultDocument()
  const curated = { id: "picked", kind: "bestsellers", title: "Customer favourites", enabled: true,
    layout: "grid", categoryIds: ["one"], productIds: ["missing", "b", "b", "a"], limit: 1 }
  const query = model.shelfQuery(curated, "region")
  assert.equal(query.region_id, "region")
  assert.deepEqual(query.query_params.category_id, ["one"])
  assert.deepEqual(query.query_params.id, curated.productIds)
  doc.sections = [curated]
  const html = render(doc, [[query, [hair, skin]]])
  ordered(html, "Customer favourites", 'class="centre-grid"', "Sample lotion")
  assert.doesNotMatch(html, /Sample tonic/)
  doc.sections = [{ ...curated, productIds: [] }]
  assert.doesNotMatch(render(doc), /Customer favourites/)
  const latest = { ...curated, kind: "new", title: "New arrivals", layout: "carousel" }
  const newest = model.shelfQuery(latest, "region")
  assert.equal(newest.query_params.order, "-created_at")
  doc.sections = [latest]
  ordered(render(doc, [[newest, [hair, skin]]]), "New arrivals", 'class="centre-products rail"', "Sample tonic")
})

test("selected categories, seasonal products and product-only hero destinations use real catalogue handles", () => {
  const doc = defaultDocument()
  doc.heroes = [{ ...doc.heroes[0], href: "", productIds: ["a"] }]
  doc.sections[1].categoryIds = ["three", "one"]
  doc.sections[1].limit = 1
  doc.seasonals = [{ id: "season", enabled: true, productIds: ["b"] }]
  const html = render(doc, [
    [{ region_id: "region", query_params: { id: ["a"], limit: 1, fields: "id,handle" } }, [hair]],
    [model.shelfQuery({ ...doc.sections[2], productIds: ["b"] }, "region"), [skin]],
  ])
  ordered(html, 'href="/lk/products/tonic"', 'class="directory"', 'href="/lk/categories/sub"',
    "Daily favourites", "Sample lotion", "Featured collections")
  assert.doesNotMatch(html, /Hair care|Sample tonic/)
})

test("gallery, newsletter, testimonial and media blocks use configured content and real destinations", () => {
  const doc = defaultDocument()
  const item = (kind, props) => ({ kind, id: kind, title: kind, enabled: true, ...props })
  doc.sections = [
    item("gallery", { images: ["/images/a.jpg", "/images/b.jpg"], layout: "carousel", limit: 1 }),
    item("newsletter", { href: "/lk/contact", cta: "Email our team" }),
    item("testimonials", { subtitle: "A customer", description: "Sample quotation" }),
    item("video", { video: "/hero/film.webm", poster: "/images/frame.jpg", alt: "Watch the film" }),
    item("image", { image: "/images/banner.jpg", href: "/lk/store", cta: "Shop the range" }),
    item("collections", { categoryIds: ["one"] }),
  ]
  const html = render(doc)
  ordered(html, "centre-gallery rail", 'src="/images/a.jpg"', 'href="/lk/contact"', "Email our team",
    "<blockquote>Sample quotation</blockquote>", "A customer", "<video controls", 'src="/hero/film.webm"',
    'poster="/images/frame.jpg"', 'src="/images/banner.jpg"', "Shop the range", "Hair Care")
  assert.doesNotMatch(html, /images\/b.jpg|Subscribed!|mailto:/)
  doc.sections = [item("newsletter", {})]
  assert.match(render(doc), /mailto:info@newsis.lk/)
})

test("only eligible homepage offers appear and flash uses the server clock", () => {
  const doc = defaultDocument()
  doc.sections = doc.sections.slice(-2)
  const offer = { enabled: true, id: "promo", title: "On the homepage", locations: ["home"], flash: false, image: "/images/promo.jpg", alt: "Full promotional artwork" }
  doc.offers = [offer, { ...offer, id: "cart", title: "Only on cart", locations: ["cart"] },
    { ...offer, id: "missing", title: "Missing promotion", promotionId: "promo" },
    { ...offer, id: "flash", title: "Timed offer", flash: true, endsAt: "2027-02-01T01:00:00Z",
      deal: { automatic: true, label: "Test rule", kind: "other", code: "" } }]
  const html = render(doc)
  ordered(html, "Special offers", "On the homepage", "Flash sales", "Timed offer", "01:00:00")
  assert.doesNotMatch(html, /Only on cart|Missing promotion/)
  assert.match(html, /<img[^>]*src="\/images\/promo.jpg"[^>]*alt="Full promotional artwork"[^>]*width="720"[^>]*height="480"/)
})

test("a configured still is available before hydration and motion can be disabled by the theme", () => {
  const doc = defaultDocument()
  doc.heroes[0].fallback = "/images/fallback.jpg"
  doc.heroes[0].transition = "slide"
  doc.heroes[0].badge = "Edited collection"
  doc.heroes[0].duration = 8
  const html = render(doc, [], Date.parse("2026-12-25T00:00:00Z"))
  ordered(html, 'data-transition="slide"', 'media="(prefers-reduced-motion: reduce)"',
    'srcSet="/images/fallback.jpg"', 'media="(max-width: 760px)"', "Edited collection")
  assert.doesNotMatch(html, /Merry Christmas|autoPlay|autoplay/)
  doc.themes = [{ enabled: true, motion: false, tokens: {} }]
  const staticPage = render(doc)
  ordered(staticPage, 'data-transition="none"', 'src="/images/fallback.jpg"')
  assert.doesNotMatch(staticPage, /Pause slideshow|autoPlay|autoplay/)
})

test("Medusa collections use their public handles, and a missing product shelf keeps the page usable", () => {
  const doc = defaultDocument()
  doc.sections = [
    { id: "ranges", kind: "collections", enabled: true, title: "Our ranges", layout: "carousel" },
    doc.sections[2], doc.sections[4],
  ]
  const html = render(doc, [[products.homeProductsQuery("region"), []]])
  ordered(html, "Our ranges", 'class="directory rail"', 'href="/lk/collections/sample"', "A sample collection",
    "Daily favourites", "No featured products available.", 'href="/lk/store"', "Everyday grooming")
})
