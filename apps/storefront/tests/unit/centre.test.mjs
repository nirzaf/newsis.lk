import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterContextProvider } from "@tanstack/react-router"
import { createElement as h } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createServer } from "vite"

let vite, context, model, helpers, original, sdk, Offers, Announcements, Logo, useFestive, pageCache
const now = Date.parse("2027-03-05T11:45:00+05:30")
const endsAt = new Date(now + 3723000).toISOString()
const product = { productId: "p1", title: "Sample tonic", handle: "tonic", original: 500, price: 400, stock: 3, thumbnail: "/images/tonic.jpg" }
const offer = {
  id: "o", name: "Campaign", title: "Sample sale", enabled: true, flash: true, endsAt,
  locations: ["home", "header", "store", "category", "product", "cart", "checkout", "offers"],
  promotionId: "promo", productIds: ["p1"], categoryIds: ["c1"],
  deal: { code: "SAMPLE", automatic: false, label: "20% off", kind: "percentage", prices: [product] },
}
const notice = { id: "n", name: "Notice", title: "Delivery notice", enabled: true, kind: "important", dismissHours: 12 }

before(async () => {
  const root = new URL("../..", import.meta.url).pathname
  vite = await createServer({
    root, configFile: false, resolve: { alias: { "@": root + "src" } },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom", logLevel: "error",
    optimizeDeps: { noDiscovery: true }, esbuild: { jsx: "automatic" },
    plugins: [{
      name: "test-terminal",
      resolveId: id => id === "virtual:terminal" ? id : null,
      load: id => id === "virtual:terminal" ? "export const terminal = console" : null,
    }],
  })
  const load = path => vite.ssrLoadModule("/src/" + path)
  context = await load("lib/centre/context.tsx")
  model = await load("lib/centre/presentation.ts")
  helpers = await load("lib/centre/snapshot.ts")
  original = (await load("lib/centre/types.ts")).defaultDocument
  sdk = (await load("lib/utils/sdk.ts")).sdk
  Offers = (await load("components/centre-offers.tsx")).default
  Announcements = (await load("components/centre-announcements.tsx")).default
  Logo = (await load("components/centre-logo.tsx")).Logo
  useFestive = (await load("lib/hooks/use-festive.ts")).useFestive
  pageCache = (await load("lib/seo/head.ts")).pageCache
})
after(() => vite?.close())

const reading = document => ({ snapshot: { now, revision: 3, document: { ...original(), ...document } }, started: 0 })

async function render(document, component, props = {}, rootSettings = {}) {
  const root = createRootRoute({ loader: () => rootSettings })
  const route = createRoute({ path: "$countryCode", getParentRoute: () => root })
  const router = createRouter({ history: createMemoryHistory({ initialEntries: ["/lk"] }), routeTree: root.addChildren([route]) })
  await router.load()
  const client = new QueryClient()
  try {
    return renderToStaticMarkup(h(RouterContextProvider, { router }, h(QueryClientProvider, { client },
      h(context.CentreContext.Provider, { value: reading(document) }, h(component, props)))))
  } finally {
    client.clear()
  }
}

test("one SDK request supplies the shared snapshot and an outage removes all claims", async t => {
  const client = new QueryClient()
  const snapshot = reading({ offers: [offer] }).snapshot
  const request = t.mock.method(sdk.client, "fetch", async (url, init) => {
    assert.equal(url, "/store/storefront")
    assert.equal(init.cache, "no-store")
    assert.equal(init.method, "GET")
    return snapshot
  })
  const query = context.centreQuery
  const results = await Promise.all([client.ensureQueryData(query), client.ensureQueryData(query)])
  assert.equal(request.mock.callCount(), 1)
  assert.equal(results[0].snapshot, snapshot)
  request.mock.mockImplementation(async () => { throw new Error("unavailable") })
  await client.invalidateQueries({ queryKey: query.queryKey })
  const result = await client.fetchQuery(query)
  assert.deepEqual(result.snapshot.document, original())
  assert.equal(result.snapshot.revision, -1)
  client.clear()
})

test("the preview bridge accepts only the exact admin parent, message type and valid document", () => {
  const parent = {}
  const origin = "https://admin.newsis.lk"
  const snapshot = reading({}).snapshot
  const event = { origin, source: parent, data: { type: "newsis-preview", snapshot } }
  assert.equal(helpers.previewSnapshot(event, parent, origin), snapshot)
  for (const patch of [{ source: {} }, { origin: origin + ".example" }, { origin: "http://localhost:9000" },
    { data: { type: "newsis-ready", snapshot } }, { data: { type: "newsis-preview", snapshot: { ...snapshot, document: {} } } }]) {
    assert.equal(helpers.previewSnapshot({ ...event, ...patch }, parent, origin), undefined)
  }
})

test("a campaign expires at the server boundary even if next is absent, independent of the browser date", () => {
  const entry = reading({ offers: [offer] }).snapshot
  assert.equal(helpers.nextBoundary(entry), Date.parse(endsAt))
  assert.equal(helpers.nextBoundary({ ...entry, next: now + 300 }), now + 300)
  assert.equal(helpers.isSnapshot({ ...entry, now: Date.parse(endsAt) }), false)
  assert.equal(helpers.isSnapshot({ ...entry, next: now - 1 }), false)
  assert.equal(helpers.isSnapshot({ ...entry, document: { ...original(), offers: [{ ...offer, enabled: false }] } }), false)
  assert.equal(model.countdown(3723000), "01:02:03")
  assert.equal(model.countdown(86400001), "1d 00:00:01")
  assert.equal(model.countdown(-1), "00:00:00")
  const matches = [{ loaderData: { centreCache: "private, no-store" } }]
  assert.equal(pageCache({ loaderData: {}, matches })["Cache-Control"], "private, no-store")
  assert.equal(pageCache({ matches: [] })["Cache-Control"], "private, no-store")
})

test("theme tokens are fixed, bounded and reach server markup, and local links and media cannot escape", async () => {
  const theme = {
    tokens: { primary: "#123456", text: "red;background:url(https://bad.example)", footer: "#000000", extra: "#111111" },
    buttonRadius: 0, cardRadius: 999, logo: "/images/brand.png", mobileLogo: "/images/small.webp",
  }
  const styles = helpers.themeStyle(theme)
  assert.equal(styles["--plum"], "#123456")
  assert.equal(styles["--centre-buttonRadius"], "0px")
  assert.equal(styles["--centre-footer"], "#000000")
  assert.equal(styles["--centre-cardRadius"], undefined)
  assert.equal(styles["--centre-extra"], undefined)
  assert.equal(styles["--ink"], undefined)
  assert.equal(helpers.themeStyle(undefined), undefined)
  const html = await render({ themes: [theme] }, Logo, { header: true })
  assert.match(html, /<source.*small.webp/)
  assert.match(html, /src="\/images\/brand.png"/)
  for (const href of ["javascript:alert(1)", "//outside.test", "/lk/../admin", "/lk/%2e%2e/admin", "/lk/\\evil", "/lk/%00", "/lk/%zz"]) {
    assert.equal(helpers.localLink(href), undefined, href)
  }
  assert.equal(helpers.localLink("/lk/store?type=gel"), "/lk/store?type=gel")
  for (const href of ["https://api.newsis.lk.evil/static/test.png", "/commerce/store/orders", "/images/a.svg", "/images/../bad.jpg", "data:text/html,hello"]) {
    assert.equal(helpers.mediaLink(href), undefined, href)
  }
  assert.equal(helpers.mediaLink("/assets/Newsis%20Banner.jpg"), "/assets/Newsis%20Banner.jpg")
  for (const url of ["/assets/../x.jpg", "/assets/%2e%2e/x.jpg", "/assets/a%2fb.png", "/assets/private.svg", "//assets/test.jpg"]) {
    assert.equal(helpers.mediaLink(url), undefined, url)
  }
  assert.equal(helpers.mediaLink("https://api.newsis.lk/static/a.jpg"), "https://api.newsis.lk/static/a.jpg")
})

test("server-rendered flash offers display actual LKR quotes, savings, stock, countdown and code", async () => {
  const html = await render({ offers: [offer] }, Offers, { location: "home", flash: true })
  const text = html.replace(/\s+/gu, " ")
  for (const value of ["LKR 500.00", "LKR 400.00", "Save LKR 100.00 (20%)", "3 in stock", "Ends in 01:02:03",
    "Copy coupon code SAMPLE", 'href="/lk/products/tonic"', 'aria-roledescription="carousel"']) assert.ok(text.includes(value), value)
  const conditional = { ...offer, deal: { ...offer.deal, automatic: true, prices: undefined, label: "Minimum subtotal LKR 2000" } }
  const limited = await render({ offers: [conditional] }, Offers, { location: "checkout" })
  assert.match(limited, /Minimum subtotal LKR 2000/)
  assert.doesNotMatch(limited, /SAMPLE|in stock|centre-prices|Save LKR/)
  assert.equal(await render({ offers: [{ ...offer, deal: undefined }] }, Offers, { location: "home" }), "")
})

test("only applicable products, categories, locations and flash sections receive an offer", () => {
  const selected = options => model.placedOffers([offer], options).length
  for (const location of offer.locations) assert.equal(selected({ location, productId: "p1", categoryIds: ["c1"] }), 1, location)
  assert.equal(selected({ location: "home", flash: false }), 0)
  assert.equal(selected({ location: "category", categoryIds: ["other"] }), 0)
  assert.equal(selected({ location: "product", productId: "other" }), 0)
  assert.equal(model.pageLocation("/lk/categories/hair"), "category")
  assert.equal(model.pageLocation("/lk/offers"), "offers")
  assert.equal(model.pageLocation("/lk/account"), undefined)
})

test("important notices outrank promotions and guest/customer messages wait for resolved audience", async () => {
  const customer = { ...notice, id: "customer", audience: "customer", title: "Members only" }
  const targeted = { ...notice, id: "cart", locations: ["cart"], title: "Cart only" }
  const doc = { offers: [{ ...offer, priority: 100 }], announcements: [notice, customer, targeted] }
  const html = await render(doc, Announcements)
  assert.ok(html.includes("Sample sale") && html.indexOf("Delivery notice") < html.indexOf("Sample sale"))
  assert.match(html, /Dismiss announcement/)
  assert.doesNotMatch(html, /Members only|Cart only/)
  assert.deepEqual(model.notices(doc.announcements, [], "cart", true).map(item => item.id), ["n", "customer", "cart"])
})

test("the global and legacy region switches override seasonal decorations", async () => {
  const Effect = () => h("span", null, useFestive() ?? "off")
  const doc = { seasonals: [{ effect: "christmas" }] }
  assert.equal(await render(doc, Effect), "<span>christmas</span>")
  assert.equal(await render(doc, Effect, {}, { festiveDisabled: true }), "<span>off</span>")
  assert.equal(await render({ ...doc, seasonalEnabled: false }, Effect), "<span>off</span>")
  assert.equal(await render({}, Effect, {}, { festivePreview: "newyear" }), "<span>newyear</span>")
})

test("the actual root loader keeps previews private and never allows SSR caches past a scheduled switch", async t => {
  const root = (await vite.ssrLoadModule("/src/routes/__root.tsx")).Route.options
  const client = new QueryClient()
  client.setQueryData(["regions"], [{ metadata: { festive_theme: "off" } }])
  const entry = reading({})
  const request = t.mock.method(sdk.client, "fetch", async () => entry.snapshot)
  const load = search => root.loader({ context: { queryClient: client }, location: { search } })
  const preview = await load({ storefrontPreview: 1 })
  assert.equal(preview.festiveDisabled, true)
  assert.equal(preview.preview, true)
  const headers = root.headers({ loaderData: preview })
  assert.equal(headers["X-Robots-Tag"], "noindex, nofollow")
  assert.equal(headers["Cache-Control"], "private, no-store")
  assert.equal(headers["Content-Security-Policy"], "frame-ancestors " + context.adminOrigin)
  const ordinary = await load({})
  assert.equal(ordinary.preview, false)
  assert.equal(request.mock.callCount(), 1)
  assert.match(ordinary.centreCache, /s-maxage=15/)
  client.setQueryData(context.centreQuery.queryKey, { ...entry, snapshot: { ...entry.snapshot, next: now + 50 } })
  const scheduled = await load({})
  assert.equal(root.headers({ loaderData: scheduled })["Cache-Control"], "private, no-store")
  assert.equal(pageCache({ matches: [{ loaderData: scheduled }], loaderData: {} })["Cache-Control"], "private, no-store")
  client.clear()
})

test("TanStack renders the theme and offers in the first HTML and excludes analytics from preview", async () => {
  const { RouterProvider } = await import("@tanstack/react-router")
  const { Route: root } = await vite.ssrLoadModule("/src/routes/__root.tsx")
  const { default: Page } = await vite.ssrLoadModule("/src/pages/offers.tsx")
  const queryClient = new QueryClient()
  queryClient.setQueryData(["regions"], [{ metadata: {} }])
  queryClient.setQueryData(context.centreQuery.queryKey, reading({
    themes: [{ tokens: { primary: "#aa55cc" } }],
    announcements: [notice],
    offers: [offer],
  }))
  const route = createRoute({ path: "$countryCode/offers", getParentRoute: () => root, component: Page })
  const router = createRouter({
    context: { queryClient }, history: createMemoryHistory({ initialEntries: ["/lk/offers?storefrontPreview=1"] }),
    routeTree: root.addChildren([route]),
  })
  await router.load()
  try {
    const html = renderToStaticMarkup(h(RouterProvider, { router }))
    assert.match(html, /--plum:#aa55cc/)
    assert.match(html, /Delivery notice/)
    assert.match(html, /<h1>Offers<\/h1>/)
    assert.match(html, /Sample sale/)
    assert.doesNotMatch(html, /googletagmanager/)
    assert.equal(router.state.matches[0].headers["Cache-Control"], "private, no-store")
  } finally {
    queryClient.clear()
  }
})

test("the home loader prefetches configured shelves, seasonal picks, CTA targets and collections for SSR", async t => {
  const { Route } = await vite.ssrLoadModule("/src/routes/$countryCode/index.tsx")
  const { CartProvider } = await vite.ssrLoadModule("/src/lib/context/cart.tsx")
  const { categoryOptions } = await vite.ssrLoadModule("/src/lib/hooks/use-categories.ts")
  const calls = []
  t.mock.method(sdk.client, "fetch", async (url, init) => {
    calls.push([url, init.query])
    if (url === "/store/collections") return { collections: [{ id: "co", title: "Sample collection", handle: "gifts" }] }
    assert.equal(url, "/store/products")
    const id = init.query.id?.[0] || (init.query.order ? "newest" : "daily")
    return { products: [{ id, title: "Product " + id, handle: "item-" + id, variants: [] }], count: 1 }
  })

  async function loadHome(doc, region) {
    const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, retry: false } } })
    queryClient.setQueryData(["regions"], [{ id: region, countries: [{ iso_2: "lk" }] }])
    queryClient.setQueryData(["region", "lk"], { id: region })
    queryClient.setQueryData(categoryOptions().queryKey, [])
    queryClient.setQueryData(context.centreQuery.queryKey, reading(doc))
    const root = createRootRoute({ loader: () => ({}) })
    const country = createRoute({ path: "$countryCode", getParentRoute: () => root })
    const route = createRoute({ path: "/", getParentRoute: () => country, loader: Route.options.loader })
    const router = createRouter({
      context: { queryClient }, history: createMemoryHistory({ initialEntries: ["/lk"] }),
      routeTree: root.addChildren([country.addChildren([route])]),
    })
    await router.load()
    try {
      return renderToStaticMarkup(h(RouterContextProvider, { router }, h(QueryClientProvider, { client: queryClient },
        h(context.CentreContext.Provider, { value: reading(doc) }, h(CartProvider, null, h(Route.options.component))))))
    } finally {
      queryClient.clear()
    }
  }

  const doc = original()
  assert.match(await loadHome(doc, "reg_default"), /Product daily/)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][1].limit, 8)
  calls.length = 0
  doc.heroes = [{ ...doc.heroes[0], href: "", productIds: ["link"] }]
  doc.seasonals = [{ enabled: true, productIds: ["seasonal"] }]
  const block = (kind, extra = {}) => ({ kind, id: kind, title: kind, enabled: true, ...extra })
  doc.sections.push(block("new", { limit: 3 }), block("collections", { limit: 4 }),
    block("bestsellers", { productIds: ["picked"] }), block("featured", { id: "extra", productIds: ["picked"] }),
    block("new", { id: "off", enabled: false, limit: 7 }))
  const html = await loadHome(doc, "reg_configured")
  for (const value of ["Product newest", "Product seasonal", "Product picked", "Sample collection",
    'href="/lk/collections/gifts"', 'href="/lk/products/item-link"']) assert.ok(html.includes(value), value)
  assert.doesNotMatch(html, /Loading products|Loading collections|Product daily/)
  assert.equal(calls.length, 5, "four distinct product requests and one collection query")
  assert.equal(calls.find(([path]) => path === "/store/collections")[1].limit, 4)
  assert.equal(calls.find(([,query]) => query.order === "-created_at")[1].limit, 3)
  for (const [url, query] of calls) if (url === "/store/products") assert.equal(query.region_id, "reg_configured")
})

test("dismissals are scoped to the message content and exact expiry, independent of other publications", () => {
  const saved = { [notice.id]: { content: JSON.stringify(notice), until: now + 1000 } }
  assert.equal(model.isDismissed(notice, saved, now), true)
  assert.equal(model.isDismissed({ ...notice, title: "Updated information" }, saved, now), false)
  assert.equal(model.isDismissed({ ...notice, id: "different" }, saved, now), false)
  assert.equal(model.isDismissed(notice, saved, now + 1000), false)
})

test("sales rails render public ERP catalogue thumbnails without broadening the artwork policy", async () => {
  const thumbnail = "https://erp.newsis.lk/files/tonic%20bottle.jpg"
  const prices = [{ ...product, thumbnail }, ...[
    "https://erp.newsis.lk/private/files/bottle.jpg",
    "https://erp.newsis.lk.example.com/files/other.png",
    "https://erp.newsis.lk/files/%2E%2E/private/test.jpg",
    "https://erp.newsis.lk/files/a.svg", "javascript:alert(1)",
  ].map((thumbnail, i) => ({ ...product, productId: String(i), thumbnail }))]
  const html = await render({offers:[{...offer, deal:{...offer.deal, prices}}]}, Offers, {location:"home"})
  assert.ok(html.includes('src="' + thumbnail + '"'))
  assert.equal(html.match(/<img /g)?.length, 1)
  assert.equal(helpers.mediaLink(thumbnail), undefined)
})

test("popup opt-in, schedule, priority, mobile restriction and link safety", async () => {
  const { popupCandidate, popupEligiblePath } = await vite.ssrLoadModule("/src/lib/centre/popup.ts")
  const legacy = { ...offer, flash:false }
  assert.equal(popupCandidate([legacy], now, false), undefined)
  const enabled = { ...legacy, popup:true, endsAt }
  const disabled = { ...enabled, id:"disabled", enabled:false, priority:100 }
  const future = { ...enabled, id:"future", startsAt:endsAt, priority:100 }
  const inactive = { ...enabled, id:"inactive", deal:undefined, priority:100 }
  const desktop = { ...enabled, id:"desktop", mobile:false, priority:10 }
  const archived = { ...enabled, id:"archived", archived:true, priority:100 }
  assert.equal(popupCandidate([enabled,disabled,future,inactive,desktop,archived],now,false).id,"desktop")
  assert.equal(popupCandidate([desktop,enabled],now,true).id,"o")
  assert.equal(popupCandidate([enabled],Date.parse(endsAt),false),undefined)
  assert.equal(popupCandidate([{ ...enabled, flash:true, endsAt:undefined }],now,false),undefined)
  assert.equal(popupCandidate([{ ...enabled, id:"tie", featured:true },enabled],now,false).id,"tie")
  for (const path of ["/lk/cart", "/lk/checkout", "/lk/account", "/lk/store", "/lk/offers", "/lk/products/rose"]) assert.equal(popupEligiblePath(path),false,path)
  assert.equal(popupEligiblePath("/lk"),true)
  assert.equal(popupEligiblePath("/lk/"),true)
  assert.equal(model.destination({...enabled,href:"https://bad.example"},"/lk"),"/lk/products/tonic")
  assert.equal(helpers.isSnapshot(reading({offers:[enabled]}).snapshot),true)
  assert.equal(helpers.isSnapshot(reading({offers:[{...enabled,popup:"true"}]}).snapshot),false)
  const Popup = (await vite.ssrLoadModule("/src/components/centre-popup.tsx")).default
  assert.equal(await render({offers:[enabled]},Popup),"")
})

test("popup once-per-Colombo-day cap tolerates denied storage and uses a session fallback", async () => {
  const {popupDay,popupDayKey,seenPopup,rememberPopup} = await vite.ssrLoadModule("/src/lib/centre/popup.ts")
  const midday = popupDay(Date.parse("2026-12-31T12:00:00Z"))
  assert.equal(popupDay(Date.parse("2026-12-31T18:29:59Z")),midday)
  assert.equal(popupDay(Date.parse("2026-12-31T18:30:00Z")),midday+1)
  const denied = () => { throw Error("denied") }
  const data = new Map()
  const memoryStorage = () => ({getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)})
  assert.equal(seenPopup(midday,[denied,memoryStorage]),false)
  rememberPopup(midday,[denied,memoryStorage])
  assert.equal(data.get(popupDayKey),String(midday))
  assert.equal(seenPopup(midday,[denied,memoryStorage]),true)
  assert.equal(seenPopup(midday+1,[denied,memoryStorage]),false)
  assert.doesNotThrow(()=>rememberPopup(midday,[denied,denied]))
  assert.equal(seenPopup(midday,[denied,denied],midday),true)
})
