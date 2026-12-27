// Exercise the compiled order guard with synthetic, already-authenticated identities.
const assert = require("node:assert/strict")
const { requireOrderOwner } = require(process.cwd() + "/src/lib/order-owner")
const { config } = require(process.cwd() + "/src/subscribers/erp-sync")
const { MedusaError } = require("@medusajs/framework/utils")

async function test() {
  for (const event of ["customer.created", "customer.updated"]) {
    assert.ok(!config.event.includes(event))
  }
  assert.ok(config.event.includes("order.placed"))
  const order = { id: "order_1", customer_id: "owner", customer: { has_account: true }, cart: { id: "cart_one" } }
  const scope = { resolve: () => ({ graph: async ({ filters }) => {
    assert.equal(filters.id, order.id)
    return { data: [order] }
  } }) }
  const read = (actor, proof) => requireOrderOwner({
    scope, params: { id: order.id }, auth_context: actor && { actor_id: actor },
    headers: { "x-newsis-checkout": proof },
  }, { setHeader: (key, value) => {
    assert.equal(key, "Cache-Control")
    assert.match(value, /no-store/)
  } }, () => true)
  const denied = (...args) => assert.rejects(read(...args), { type: MedusaError.Types.NOT_FOUND })
  assert.equal(await read("owner"), true)
  await denied("other")
  await denied()
  await denied(undefined, order.cart.id)
  order.customer.has_account = false
  await denied()
  await denied(undefined, "cart_two")
  await denied("other", order.cart.id)
  assert.equal(await read(undefined, order.cart.id), true)
  order.is_draft_order = true
  await denied("owner")
  await denied(undefined, order.cart.id)
  console.log("Registration, owner, guest, unrelated account and draft isolation passed")
}
test().catch(err => { console.error(err); process.exitCode = 1 })
