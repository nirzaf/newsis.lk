// From apps/backend: node -r ts-node/register/transpile-only --test tests/centre-deals.cjs
// Use the installed Medusa calculation engine with in-memory catalogue/DB reads.
// No connection to a running store, ERP, payment provider or database.
const assert = require("node:assert/strict")
const test = require("node:test")
const path = require("node:path")
const root = process.cwd() + "/src/"
const { dealBody, nativeDeal, prepareDeal, linkError, gate } = require(root + "lib/centre-deal-rules")
const { enrichOffers } = require(root + "lib/centre-deals")
const { dealContext, validateCentreDeals, withinPurchaseLimit } = require(root + "lib/centre-deal-checkout")
const { GET, POST } = require(root + "api/admin/storefront/deals/route")
const { defaultDocument } = require(root + "centre/types")
const { createCentreDeal } = require(root + "workflows/centre-deal-create")
const { Modules, ContainerRegistrationKeys } = require("@medusajs/framework/utils")
const promotionRoot = path.dirname(require.resolve("@medusajs/promotion"))
const engine = require(promotionRoot + "/services/promotion-module.js").default.prototype
const { validateApplicationMethodAttributes } = require(promotionRoot + "/utils/validations/application-method.js")

const time = Date.now()
const when = offset => new Date(time + offset).toISOString()
const input = { name: "Test", code: "SAVE20", kind: "percentage", value: 20, automatic: true,
  productIds: ["prod_sample"], flash: true, startsAt: when(-600000), endsAt: when(600000) }
function promotion(patch = {}) {
  const dto = nativeDeal(dealBody.parse({ ...input, ...patch }), "user_test", "sc_test", "reg_test")
  validateApplicationMethodAttributes(dto.application_method, dto)
  const m = dto.application_method
  for (const rule of [...dto.rules, ...m.target_rules, ...(m.buy_rules || [])])
    rule.values = rule.values.map(value => ({ value }))
  return { ...dto, id: "promo_" + dto.code, used: 0, campaign_id: "procamp_test" }
}
const item = (id = "i", qty = 1, prod = "prod_sample") => ({ id, product: { id: prod, categories: [{ id: "pcat_test" }] },
  variant_id: "variant_" + prod, quantity: qty, subtotal: qty * 149.95, original_total: qty * 149.95, is_discountable: true })
function fixture(promos = [promotion()]) {
  const live = defaultDocument()
  live.offers = promos.map(p => ({
    id: p.id, title: "Test", name: "Test", enabled: true, flash: input.flash, productIds: input.productIds,
    startsAt: p.campaign.starts_at?.toISOString(), endsAt: p.campaign.ends_at?.toISOString(), promotionId: p.id,
  }))
  const cart = { id: "cart_test", items: [item()], region: { id: "reg_test" }, sales_channel_id: "sc_test",
    currency_code: "lkr", shipping_methods: [], original_item_subtotal: 149.95 }
  const product = { id: "prod_sample", title: "Test", handle: "test", discountable: true, sales_channels: [{ id: "sc_test" }],
    categories: [{ id: "pcat_test" }], variants: [{ id: "variant_sample", manage_inventory: true,
      calculated_price: { currency_code: "lkr", calculated_amount: 149.95 } }] }
  const state = { role: "manager", stock: 7, table: true, live, cart, product, promos }
  const query = { graph: async ({ entity }) => {
    switch (entity) {
      case "store": return { data: [{ default_sales_channel_id: "sc_test" }] }
      case "region": return { data: [{ id: "reg_test", countries: [{ iso_2: "lk" }] }] }
      case "product": return { data: [product] }
      case "product_variant_inventory_items": return { data: [{ variant_id: "variant_sample", required_quantity: 2,
        inventory: { location_levels: [{ location_id: "loc_test", available_quantity: state.stock },
          { location_id: "loc_other", available_quantity: 300 }] } }] }
      case "sales_channel_locations": return { data: [{ stock_location_id: "loc_test" }] }
      case "cart": return { data: [cart] }
      default: throw Error("Unexpected read " + entity)
    }
  } }
  const service = {
    listPromotions: async ({ id, code }) => promos.filter(p => (!id || [id].flat().includes(p.id)) && (!code || [code].flat().includes(p.code))),
    computeActions(codes, context, options = {}) {
      const eligible = promos.filter(p => codes.includes(p.code) || p.is_automatic && !options.prevent_auto_promotions)
      // Only data access is substituted. Medusa evaluates the actual rules,
      // allocations, amounts, remaining budgets and line eligibility.
      const reads = { listActivePromotions_: async () => eligible, promotionService_: { list: async () => eligible } }
      const manager = { getKnex: () => ({ raw: async () => ({ rows: promos.flatMap(p => p.rules) }) }) }
      return engine.computeActions.call(reads, codes, context, options, { manager })
    },
  }
  const scope = { resolve(key) {
    if (key === Modules.PROMOTION) return service
    if (key === ContainerRegistrationKeys.QUERY) return query
    if (key === "storefrontCentre") return {
      async listStorefrontRevisions(_filters, opts) {
        assert.equal(opts.take, 1)
        if (!state.table) throw Error("Table unavailable")
        return [{ revision: 1, draft: defaultDocument(), live, scheduled: state.scheduled, scheduled_at: state.scheduledAt }]
      },
      async listStorefrontAccesses() { return [{ role: state.role }] },
    }
    throw Error("Unexpected module " + key)
  } }
  return Object.assign(state, { scope, service })
}

test("strict inputs reject unsafe prices, reversed dates, oversized limits and injected state", () => {
  for (const patch of [{ kind: "percentage", value: 101 }, { value: 0 }, { value: 5.123 }, { value: NaN },
    { limit: -1 }, { maxQuantity: 3, purchaseLimit: 2 }, { code: "bad code" }, { startsAt: input.endsAt },
    { endsAt: undefined }, { productIds: [] }, { productIds: ["prod_1/../../users"] }, { metadata: {} }, { actor: "user_admin" }])
    assert.equal(dealBody.safeParse({ ...input, ...patch }).success, false)
  assert.equal(createCentreDeal.getName(), "newsis-create-deal")
})
test("admin route permissions and response projection", async () => {
  const f = fixture(), req = { scope: f.scope, validatedQuery: {}, auth_context: { actor_id: "staff", actor_type: "user" } }
  const res = { setHeader: (k, v) => assert.deepEqual([k, v], ["Cache-Control", "private, no-store"]),
    json: body => { assert.equal(body.deals[0].code, "SAVE20"); assert.equal("metadata" in body.deals[0], false) } }
  for (const role of ["editor", "viewer", "none"]) {
    f.role = role
    await assert.rejects(POST(req, res), /access/)
    if (role !== "none") await GET(req, res)
    else await assert.rejects(GET(req, res), /access/)
  }
  f.role = "admin"
  req.auth_context.actor_type = "customer"
  await assert.rejects(POST(req, res), /access/)
  await assert.rejects(GET(req, res), /access/)
})
test("workflow validates catalogue, duplicate code, campaign and customer-facing price", async () => {
  const f = fixture([])
  const d = await prepareDeal(f.scope, { ...input, budget: 500 }, "staff")
  assert.equal(d.campaign.ends_at.toISOString(), input.endsAt)
  assert.equal(d.campaign.budget.type, "spend")
  assert.equal(d.application_method.currency_code, "lkr")
  assert.equal(d.metadata.created_by, "staff")
  f.product.discountable = false
  await assert.rejects(prepareDeal(f.scope, input, "staff"), /discountable/)
  f.promos.push(promotion())
  await assert.rejects(prepareDeal(f.scope, input, "staff"), /already exists/)
})
test("single-unit offer prices use native amounts and real channel availability", async () => {
  const f = fixture()
  const [result] = await enrichOffers(f.scope, f.live.offers, time, false)
  assert.deepEqual(result.deal.prices[0], { productId: "prod_sample", title: "Test", handle: "test",
    original: 149.95, price: 119.96, stock: 3 })
  assert.equal(f.live.offers[0].deal, undefined)
  f.product.variants.push({ calculated_price: { currency_code: "lkr", calculated_amount: 150 } })
  assert.equal((await enrichOffers(f.scope, f.live.offers, time, false))[0].deal.prices, undefined)
  f.product.variants.pop()
  f.stock = 0
  assert.equal((await enrichOffers(f.scope, f.live.offers, time, false))[0].deal.prices, undefined)
  f.stock = 5
  f.promos[0].rules.push({ attribute: "customer.groups.id", operator: "in", values: [{ value: "cusgroup_test" }] })
  assert.equal((await enrichOffers(f.scope, f.live.offers, time, false))[0].deal.prices, undefined)
})
test("dates are inclusive at start and exclusive at end, and forged deal data is discarded", async () => {
  const f = fixture(), offer = f.live.offers[0]
  const display = at => enrichOffers(f.scope, [offer], at, false)
  assert.equal((await display(Date.parse(input.startsAt))).length, 1)
  assert.equal((await display(Date.parse(input.startsAt) - 1)).length, 0)
  assert.equal((await display(Date.parse(input.endsAt))).length, 0)
  assert.equal((await enrichOffers(f.scope, [offer], Date.parse(input.startsAt) - 1, true)).length, 1)
  offer.productIds = ["prod_other"]
  await assert.rejects(enrichOffers(f.scope, [offer], time, true), /categories/)
  assert.deepEqual(await display(time), [])
  offer.promotionId = undefined
  await assert.rejects(enrichOffers(f.scope, [offer], time, true), /Link/)
  offer.flash = false
  offer.deal = { code: "FORGED" }
  assert.equal((await display(time))[0].deal, undefined)
})
test("native calculation on eligible items, including fractional price, unrelated lines, quotas and fixed amount", async () => {
  for (const [kind, value, expected] of [["percentage", 20, 29.99], ["fixed", 30.25, 30.25]]) {
    const f = fixture([promotion({ kind, value, maxQuantity: 1, purchaseLimit: 3 })])
    f.cart.items = [item("a", 2), item("b", 1), item("c", 40, "prod_other")]
    const context = await dealContext(f.scope, f.cart, "add", [])
    assert.equal(context[gate], input.code)
    assert.deepEqual(await f.service.computeActions([input.code], f.cart), [])
    const adds = await f.service.computeActions([], { ...f.cart, ...context })
    assert.equal(adds.length, 1)
    assert.equal(Number(adds[0].amount), expected)
    f.cart.items.push(item("d"))
    assert.equal(withinPurchaseLimit(f.promos[0], f.cart), false)
    assert.deepEqual(await dealContext(f.scope, f.cart, "add", []), {})
  }
})
test("group, minimum, category, channel, season, and schedule are enforced", async () => {
  const f = fixture([promotion({ groupId: "cusgroup_selected", minimum: 150, categoryIds: ["pcat_test"] })])
  const offer = f.live.offers[0]
  offer.categoryIds = ["pcat_test"]
  const check = async () => (await dealContext(f.scope, f.cart, "add", []))[gate]
  assert.equal(await check(), undefined)
  f.cart.customer = { id: "cust_test", groups: [{ id: "cusgroup_selected" }] }
  assert.equal(await check(), undefined)
  f.cart.original_item_subtotal = 150
  assert.equal(await check(), input.code)
  f.cart.sales_channel_id = "sc_other"
  assert.equal(await check(), undefined)
  f.cart.sales_channel_id = "sc_test"
  offer.seasonalId = "eid"
  assert.equal(await check(), undefined)
  f.live.seasonals.push({ id: "eid", enabled: true })
  assert.equal(await check(), input.code)
  f.scheduled = defaultDocument()
  f.scheduledAt = new Date(time)
  assert.equal(await check(), undefined)
})
test("native buy-get and free shipping compute real line adjustments", async () => {
  const f = fixture([promotion({ kind: "buyget", flash: false, value: 100, buyProductIds: ["prod_buy"], buyQuantity: 2, getQuantity: 1 })])
  f.live.offers[0].flash = false
  const run = async () => f.service.computeActions([], { ...f.cart, ...await dealContext(f.scope, f.cart, "add", []) })
  assert.deepEqual(await run(), [])
  f.cart.items.push(item("b", 2, "prod_buy"))
  const [reward] = await run()
  assert.equal(Number(reward.amount), 149.95)
  f.promos[0] = promotion({ kind: "shipping", value: undefined, flash: false })
  f.cart.shipping_methods = [{ id: "sm_test", subtotal: 90, original_total: 90 }]
  const [shipping] = await run()
  assert.equal(shipping.action, "addShippingMethodAdjustment")
  assert.equal(Number(shipping.amount), 90)
})
test("coupon takes priority, removing it restores the automatic discount, other native discounts win", async () => {
  const f = fixture([promotion(), promotion({ code: "COUPON", automatic: false })])
  assert.equal((await dealContext(f.scope, f.cart, "add", ["COUPON"]))[gate], "COUPON")
  assert.equal((await dealContext(f.scope, f.cart, "remove", ["COUPON"]))[gate], input.code)
  const external = promotion({ code: "OUTSIDE" })
  external.metadata = {}
  external.rules = []
  f.promos.push(external)
  assert.deepEqual(await dealContext(f.scope, f.cart, "add", ["COUPON"]), {})
})
test("checkout rejects stale, over-limit, stacked, altered or unpublished adjustments", async () => {
  const f = fixture([promotion({ limit: 1, purchaseLimit: 2 })])
  const p = f.promos[0]
  const adjustments = f.cart.items[0].adjustments = [{ id: "adj", code: p.code, promotion_id: p.id, amount: 29.99 }]
  const check = () => validateCentreDeals(f.scope, f.cart)
  await check()
  adjustments.push({ id: "other", code: "OTHER", amount: 1 })
  await assert.rejects(check(), /expired/)
  adjustments.pop()
  adjustments[0].amount = 30
  await assert.rejects(check(), /expired/)
  adjustments[0].amount = 29.99
  f.cart.items.push(item("split", 2))
  await assert.rejects(check(), /expired/)
  f.cart.items.pop()
  p.used = 1
  assert.match(linkError(p, f.live.offers[0], time), /budget/)
  await assert.rejects(check(), /expired/)
  p.used = 0
  p.campaign.ends_at = new Date(time - 50)
  await assert.rejects(check(), /expired/)
  p.campaign.ends_at = new Date(input.endsAt)
  f.live.offers[0].enabled = false
  await assert.rejects(check(), /expired/)
})
test("missing Centre tables leave regular carts usable and fail closed for managed adjustments", async () => {
  const f = fixture()
  f.table = false
  await validateCentreDeals(f.scope, f.cart)
  assert.deepEqual(await dealContext(f.scope, f.cart, "add", []), {})
  f.cart.items[0].adjustments = [{ code: input.code, amount: 29.99, promotion_id: f.promos[0].id }]
  await assert.rejects(validateCentreDeals(f.scope, f.cart), /expired/)
  f.promos[0].rules = []
  f.promos[0].metadata = null
  await validateCentreDeals(f.scope, f.cart)
})

test("manager POST invokes the native creation workflow and emits promotion.created", async () => {
  const { createMedusaContainer } = require("@medusajs/framework/utils")
  const { asValue } = require("@medusajs/framework/awilix")
  const f = fixture([])
  const scope = createMedusaContainer()
  const events = [], created = []
  scope.register({
    [Modules.EVENT_BUS]: asValue({
      emit: async rows => events.push(...rows.map(row => row.name)),
      releaseGroupedEvents: async () => {}, clearGroupedEvents: async () => {},
    }),
    [ContainerRegistrationKeys.QUERY]: asValue(f.scope.resolve(ContainerRegistrationKeys.QUERY)),
    storefrontCentre: asValue(f.scope.resolve("storefrontCentre")),
    [Modules.PROMOTION]: asValue({ ...f.service, createPromotions: async rows => {
      created.push(...rows)
      return [promotion()]
    } }),
  })
  const req = { scope, validatedBody: dealBody.parse(input), auth_context: { actor_id: "user_test", actor_type: "user" } }
  let response
  await POST(req, { setHeader() {}, status(n) { assert.equal(n, 201); return this }, json(body) { response = body } })
  assert.deepEqual(events, ["promotion.created"])
  assert.equal(created.length, 1)
  assert.equal(created[0].metadata.created_by, "user_test")
  assert.equal(created[0].rules.find(r => r.attribute === gate).values[0], input.code)
  assert.deepEqual(created[0].application_method.target_rules[0].values, input.productIds)
  assert.equal(new Date(created[0].campaign.starts_at).toISOString(), input.startsAt)
  assert.equal(response.deal.id, "promo_SAVE20")
  assert.deepEqual(response.deal.productIds, input.productIds)
  assert.equal(response.deal.startsAt, input.startsAt)
})

test("fixed discount can be capped across all eligible units in an order",async()=>{
  const f=fixture([promotion({kind:"fixed",value:60,perOrder:true})])
  f.cart.items=[item("a",2),item("b",1)]
  const context=await dealContext(f.scope,f.cart,"add",[])
  const adds=await f.service.computeActions([],{...f.cart,...context})
  assert.equal(adds.reduce((total,line)=>total+Number(line.amount),0),60)
  assert.equal(dealBody.safeParse({...input,perOrder:true}).success,false)
  assert.equal(dealBody.safeParse({...input,kind:"fixed",perOrder:true,maxQuantity:2}).success,false)
})
