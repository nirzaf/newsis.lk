// Isolated disposable Medusa only. Run with the same fixture as centre-http.cjs.
// Never create a payment session, submit checkout, or access ERP.
const assert = require("node:assert/strict")
const { isDeepStrictEqual: same } = require("node:util")
const { randomUUID } = require("node:crypto")
const fixture = require(process.argv[2])
const base = "http://localhost:9000"
const keys = {}
let stage
async function call(role, path, data, status = 200, method = data ? "POST" : "GET") {
  const res = await fetch(base + path, {
    method, redirect: "error", signal: AbortSignal.timeout(12000),
    headers: { "content-type": "application/json", ...(role === "store" ? { "x-publishable-api-key": fixture.pub } :
      keys[role] ? { authorization: "Bearer " + keys[role] } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  })
  if (res.status !== status) throw Error(stage + " expected HTTP " + status + ", got " + res.status)
  const result = await res.json()
  if (res.ok && path.includes("/storefront")) assert.match(res.headers.get("cache-control") || "", /no-store/)
  return result
}

async function test() {
  stage = "role setup"
  for (const role of ["manager", "viewer", "editor", "outside"]) {
    keys[role] = (await call(null, "/auth/user/emailpass", { email: role + "@centre.invalid", password: fixture.password })).token
  }
  const admin = "/admin/storefront"
  const read = () => call("manager", admin)
  const publicView = () => call("store", "/store/storefront")
  const before = await read()
  assert.ok(!before.scheduledAt, "A scheduled release is pending")
  console.log("Initial revision", before.revision)
  const code = "LOCAL" + randomUUID().slice(0, 8).toUpperCase()
  const common = { name: "Isolated cart test", code, automatic: true, flash: true, kind: "percentage", value: 20,
    productIds: [fixture.product], startsAt: new Date(Date.now() - 60000).toISOString(),
    endsAt: new Date(Date.now() + 120000).toISOString(), maxQuantity: 1, purchaseLimit: 2, limit: 3 }
  stage = "permissions"
  await call(null, admin + "/deals", null, 401)
  for (const role of ["editor", "viewer", "outside"]) await call(role, admin + "/deals", common, 403)
  await call("manager", admin + "/deals", { ...common, value: 101 }, 400)
  console.log("PASS unauthorized access and invalid percentage rejected")
  stage = "create isolated cart"
  const { cart } = await call("store", "/store/carts", { region_id: fixture.region, items: [{ variant_id: fixture.variant, quantity: 1 }] })
  const price = Number(cart.items[0].unit_price)
  assert.ok(price > 0 && Number(cart.discount_total) === 0)
  const url = "/store/carts/" + encodeURIComponent(cart.id)
  const refresh = async (codes = []) => (await call("store", url + "/promotions", { promo_codes: codes })).cart
  const quantity = async n => (await call("store", url + "/line-items/" + encodeURIComponent(cart.items[0].id), { quantity: n })).cart
  let current = before
  const change = async (action, document) => {
    current = await call("manager", admin, { action, document, revision: current.revision, reason: "Isolated cart verification" })
  }
  const promotions = []
  async function create(data) {
    const { deal } = await call("manager", admin + "/deals", data, 201)
    promotions.push(deal.id)
    assert.ok(deal.managed && deal.code === data.code && deal.startsAt === data.startsAt && deal.endsAt === data.endsAt)
    assert.deepEqual(deal.productIds, [fixture.product])
    return { id: data.code, name: data.name, title: data.name, enabled: true, promotionId: deal.id, productIds: deal.productIds,
      startsAt: deal.startsAt, endsAt: deal.endsAt, flash: true, locations: ["offers"] }
  }
  try {
    stage = "create linked campaign"
    const endsAt = new Date(Date.now() + 18000).toISOString()
    const automatic = await create({ ...common, endsAt })
    const manual = await create({ ...common, code: code + "C", endsAt, automatic: false, value: 10 })
    stage = "promotion lookup"
    const options = await call("viewer", admin + "/deals?q=" + code)
    assert.ok(promotions.every(id => options.deals.some(d => d.id === id)))
    await call("manager", admin + "/deals", common, 400)
    const doc = structuredClone(before.live)
    doc.offers.push(automatic, manual)
    const find = snap => snap.document.offers.find(o => o.id === code)
    stage = "unpublished gating"
    assert.ok(!find(await publicView()))
    assert.equal(Number((await refresh([manual.id])).discount_total), 0)
    const preview = find(await call("manager", admin + "/preview", { document: doc }))
    assert.equal(preview?.deal?.value, 20)
    assert.equal(preview.deal.prices?.[0]?.original, price)
    assert.equal(preview.deal.prices[0].price, price * 0.8)
    console.log("PASS native creation, lookup, duplicate rejection, draft isolation and preview prices")
    stage = "publish"
    await change("publish", doc)
    const live = find(await publicView())
    assert.equal(live?.deal?.prices?.[0]?.price, price * 0.8)
    assert.ok(live.deal.automatic)
    stage = "automatic discount"
    const discounted = await refresh()
    assert.equal(Number(discounted.discount_total), price * 0.2)
    assert.equal(Number(discounted.total), Number(cart.total) - price * 0.2)
    assert.equal(discounted.items[0].unit_price, cart.items[0].unit_price)
    console.log("PASS live automatic 20%, LKR", price, "to", discounted.total, "base price unchanged")
    stage = "coupon stacking"
    const coupon = await refresh([manual.id])
    assert.equal(Number(coupon.discount_total), price * 0.1)
    assert.equal(coupon.promotions.length, 1)
    assert.equal(coupon.promotions[0].code, manual.id)
    const removed = await call("store", url + "/promotions", { promo_codes: [manual.id] }, 200, "DELETE")
    assert.equal(Number(removed.cart.discount_total), price * 0.2)
    stage = "quantity caps"
    assert.equal(Number((await quantity(2)).discount_total), price * 0.2)
    assert.equal(Number((await quantity(3)).discount_total), 0)
    assert.equal(Number((await quantity(1)).discount_total), price * 0.2)
    console.log("PASS coupon replaces automatic, removal restores automatic, unit and purchase caps")
    stage = "expiration"
    await new Promise(resolve => setTimeout(resolve, Math.max(0, Date.parse(endsAt) - Date.now() + 250)))
    assert.ok(!find(await publicView()))
    const expired = await refresh([manual.id])
    assert.equal(Number(expired.discount_total), 0)
    assert.equal(Number(expired.total), Number(cart.total))
    assert.equal(expired.promotions.length, 0)
    console.log("PASS expired offers removed, existing cart repriced, expired coupon rejected")
  } finally {
    const failedStage = stage
    stage = "restore original live and draft"
    const latest = await read()
    assert.equal(latest.revision, current.revision, "Concurrent revision detected")
    if (!same(current.live, before.live)) await change("publish", before.live)
    if (!same(current.draft, before.draft)) await change("save", before.draft)
    const after = await read()
    assert.ok(same(after.draft, before.draft) && same(after.live, before.live), "Document mismatch")
    console.log("RESTORED original live and draft, verified revision", after.revision)
    stage = "deactivate isolated test promotions"
    for (const id of promotions) await call("manager", "/admin/promotions/" + encodeURIComponent(id), { status: "inactive" })
    console.log("INACTIVE isolated test promotions", promotions.length)
    stage = failedStage
  }
}
test().catch(error => {
  console.error("FAIL", stage, error.message.startsWith(stage + " expected HTTP") ? error.message :
    error.code === "ERR_ASSERTION" && typeof error.expected === "number" && (typeof error.actual === "number" || error.actual == null)
      ? "expected " + error.expected + " got " + error.actual : error.cause?.code || error.name,
    error.stack?.split("\n").filter(x => x.includes("centre-deals-http.cjs")).slice(-2))
  process.exitCode = 1
})
