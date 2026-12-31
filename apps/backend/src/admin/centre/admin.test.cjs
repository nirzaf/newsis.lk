// From apps/backend: node -r ts-node/register/transpile-only --test src/admin/centre/admin.test.cjs
const test = require("node:test")
const assert = require("node:assert/strict")
const { defaultDocument, originalTokens } = require("../../centre/types")
const { changeSchema, documentSchema, previewSchema } = require("../../centre/schema")
const { initial, published } = require("../../centre/schedule")
const { create, differences, forRequest, fromColombo, groups, paletteErrors, reorder, rows, seasonalTheme, seasons,
  same, status, toColombo, upsert, validate } = require("./model")

const now = Date.parse("2026-12-27T12:00:00Z")
const at = offset => new Date(now + offset).toISOString()

test("Colombo calendar input crosses the UTC day boundary and clears cleanly", () => {
  assert.equal(fromColombo("2027-01-01T00:00"), "2026-12-31T18:30:00.000Z")
  assert.equal(toColombo("2026-12-31T18:30:00.000Z"), "2027-01-01T00:00")
  assert.equal(fromColombo(""), undefined)
  assert.equal(toColombo(), "")
})

test("the seven editors create server-compatible records and preserve the default sections", () => {
  let doc = defaultDocument()
  for (const group of groups) {
    const record = create(group)
    record.name = group
    if ("title" in record) record.title = group
    if (group === "flash") Object.assign(record, { startsAt: at(-1), endsAt: at(1) })
    assert.deepEqual(validate(record, group), [])
    doc = upsert(doc, group, record)
    assert.equal(rows(doc, group).at(-1), record)
  }
  assert.ok(doc.sections.some(s => s.id === "tips"))
  assert.equal(doc.heroes[0].original, "rose")
  doc.offers[0].deal = { label: "Untrusted" }
  const document = forRequest(doc)
  assert.ok(!("deal" in document.offers[0]))
  assert.equal(documentSchema.safeParse(doc).success, false)
  assert.equal(previewSchema.safeParse({ document }).success, true)
  assert.equal(changeSchema.safeParse({ action: "save", revision: 1, document }).success, true)
})

test("reordering preserves archived rows, unrelated offers and the prior revision", () => {
  const doc = defaultDocument()
  const original = structuredClone(doc)
  assert.equal(same({ name: "A", id: "1" }, { id: "1", name: "A" }), true)
  const ordered = reorder(doc, "heroes", "earth", "rose")
  assert.deepEqual(differences(doc, ordered), ["Hero banner"])
  assert.deepEqual(doc, original)
  assert.equal(ordered.heroes[0].id, "earth")
  assert.equal(published({ ...initial(), live: ordered }, now).document.heroes[0].id, "earth")
  const mixed = { ...doc, offers: ["one", "two", "three", "four"].map((id, i) => ({
    id, name: id, enabled: true, archived: i === 2, flash: i === 1, title: id,
  })) }
  assert.deepEqual(reorder(mixed, "offers", "one", "four").offers.map(o => o.id), ["four","two","three","one"])
  assert.equal(reorder(mixed, "offers", "one", "two"), mixed)
  assert.equal(reorder(mixed, "offers", "one", "three"), mixed)
})

test("seasonal, priority and boundary status match the server snapshot", () => {
  const doc = defaultDocument()
  doc.themes = ["fallback","event"].map(id => ({ id, name: id, enabled: true, tokens: {} }))
  doc.seasonals = [
    { id: "low", name: "Low", enabled: true },
    { id: "high", name: "High", enabled: true, priority: 1, startsAt: at(0), endsAt: at(60000), themeId: "event" },
  ]
  doc.heroes[0].seasonalId = "high"
  for (const time of [now - 1, now, now + 59999, now + 60000]) {
    const live = published({ ...initial(), live: doc }, time).document
    for (const group of ["seasonals","themes","heroes"]) {
      assert.deepEqual(doc[group].filter(r => status(r, doc, time) === "Published"), live[group])
    }
  }
  assert.equal(status(doc.themes[1], doc, now - 1), "Scheduled")
  assert.equal(status(doc.heroes[0], doc, now + 60000), "Expired")
  doc.seasonalEnabled = false
  assert.equal(status(doc.heroes[0], doc, now), "Paused")
})

test("preset palettes are accessible and scoped to their campaign", () => {
  for (const preset of seasons.filter(s => s !== "Custom")) {
    const theme = seasonalTheme(preset, "season", "palette")
    const doc = { ...defaultDocument(), themes: [theme], seasonals: [
      { id: "season", enabled: true, name: preset, themeId: theme.id, startsAt: at(0), endsAt: at(60) },
    ] }
    assert.deepEqual(paletteErrors(theme), [])
    assert.equal(documentSchema.safeParse(doc).success, true)
    assert.deepEqual(published({ ...initial(), live: doc }, now).document.themes, [theme])
    assert.deepEqual(published({ ...initial(), live: doc }, now + 60).document.themes, [])
  }
})

test("colours, destinations, incomplete notices and missing flash dates get useful errors", () => {
  const theme = create("themes")
  assert.deepEqual(paletteErrors(theme), [])
  for (const [key, value] of Object.entries(originalTokens)) {
    const sample = { ...theme, tokens: { [key]: value.toUpperCase() } }
    assert.deepEqual(paletteErrors(sample), [])
    assert.deepEqual(paletteErrors({ ...theme, tokens: { [key]: undefined } }), [])
  }
  for (const tokens of [{ primary: "#bad" }, { button: "#FFFFFF" }, { muted: "#eeeeee" }]) {
    const item = { ...theme, tokens }
    assert.ok(paletteErrors(item).length)
    assert.equal(documentSchema.safeParse({ ...defaultDocument(), themes: [item] }).success, false)
  }
  const hero = defaultDocument().heroes[0]
  for (const href of ["//elsewhere", "/lk/../admin", "/lk/%2F%2Fevil", "https://elsewhere", "/lk/%"]) {
    assert.ok(validate({ ...hero, href }, "heroes").length)
  }
  assert.deepEqual(validate({ ...hero, href: "/lk?search=test" }, "heroes"), [])
  assert.ok(validate(create("flash"), "flash").some(message => message.includes("dates")))
  const alert = { ...create("announcements"), desktop: false, mobile: false, style: "countdown" }
  assert.ok(validate(alert, "announcements").some(message => message.includes("device")))
  assert.ok(validate(alert, "announcements").some(message => message.includes("countdown")))
})

// Static rendering exercises actual Medusa UI modules and router without any network requests.
global.__BACKEND_URL__ = "http://localhost:9000"
require.extensions[".css"] = () => {}
const { previewOrigin, previewReady } = require("./client")
const { createElement } = require("react")
const { renderToStaticMarkup } = require("react-dom/server")
const { createMemoryRouter, RouterProvider } = require("react-router-dom")
const { QueryClient, QueryClientProvider } = require("@tanstack/react-query")
const { default: Page } = require("../routes/storefront/page")

test("preview is bound to the exact configured origin, frame and message type", () => {
  const source = {}
  const origin = previewOrigin("https://admin.newsis.lk")
  assert.equal(origin, "https://newsis.lk")
  assert.equal(previewOrigin("http://localhost:9000"), "http://localhost:5194")
  assert.equal(previewOrigin("https://admin.newsis.lk.example"), undefined)
  const event = { source, origin, data: { type: "newsis-ready" } }
  assert.equal(previewReady(event, origin, source), true)
  assert.equal(previewReady(event, origin, {}), false)
  assert.equal(previewReady(event, undefined, source), false)
  assert.equal(previewReady({ ...event, origin: origin + ".example" }, origin, source), false)
  assert.equal(previewReady({ ...event, data: { type: "newsis-preview" } }, origin, source), false)
})

function render(area, role) {
  const client = new QueryClient()
  const state = { ...initial(), role, now, history: [] }
  client.setQueryData(["storefront-centre","state"], state)
  const router = createMemoryRouter([{ path: "/", Component: Page }], { initialEntries: ["/?area=" + area] })
  try {
    return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(RouterProvider, { router })))
  } finally {
    router.dispose()
    client.clear()
  }
}

test("all 11 routes render with shared components and role-specific actions", () => {
  global.window = { location: { origin: "http://localhost:9000" } }
  try {
    for (const area of [...groups, "history", "overview", "preview", "media"]) {
      const html = render(area, "admin")
      assert.match(html, /aria-current="page"/)
      assert.doesNotMatch(html, /Unexpected Application Error/)
      assert.equal(html.includes("Team access"), area === "overview")
    }
    assert.match(render("overview", "admin"), /Rose Hair Tonic/)
    assert.doesNotMatch(render("overview", "manager"), /Team access/)
    assert.match(render("preview", "manager"), /Publish now/)
    assert.doesNotMatch(render("preview", "editor"), /Publish now/)
    assert.doesNotMatch(render("heroes", "viewer"), /Save draft|New hero banner/)
    assert.match(render("heroes", "editor"), /New hero banner/)
    assert.match(render("preview", "editor"), /src="http:\/\/localhost:5194\/lk\?storefrontPreview=1"/)
  } finally {
    delete global.window
  }
})

test("offer editor keeps existing offers opted out and saves the pop-up flag without changing eligibility", () => {
  const item = {...create("offers"),name:"Test",title:"Test",promotionId:"promo",productIds:["rose"]}
  assert.notEqual(item.popup,true)
  const original = upsert(defaultDocument(),"offers",item)
  const changed = upsert(original,"offers",{...item,popup:true})
  assert.deepEqual(differences(original,changed),["Promotional offer"])
  const stored = forRequest(changed).offers[0]
  assert.equal(stored.popup,true)
  assert.equal(stored.promotionId,"promo")
  assert.deepEqual(stored.productIds,["rose"])
  assert.equal(documentSchema.safeParse(forRequest(changed)).success,true)
  assert.equal(documentSchema.safeParse(forRequest(upsert(changed,"offers",{...stored,popup:undefined}))).success,true)
})
