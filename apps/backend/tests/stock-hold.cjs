// Run with cwd .medusa/server. Capture the registered hook without starting Medusa or a network.
const assert = require("node:assert/strict")
const test = require("node:test")
const { completeCartWorkflow } = require("@medusajs/medusa/core-flows")
let reserve, release
const register = completeCartWorkflow.hooks.validate
try {
  completeCartWorkflow.hooks.validate = (run, undo) => { reserve = run; release = undo }
  require(process.cwd() + "/src/workflows/hooks/newsis-inventory")
} finally {
  completeCartWorkflow.hooks.validate = register
}
const cart = { id: "cart_test", currency_code: "lkr", items: [{ variant_sku: "item", quantity: 1 }] }
const run = () => reserve({ cart }, {})
const accepted = () => new Response(null, { status: 200, headers: { "Content-Length": "0" } })

test("a proxy success page or asynchronous response cannot confirm a stock hold", async t => {
  for (const response of [new Response("<html>Login</html>"), new Response(null, { status: 202 })]) {
    t.mock.method(global, "fetch", async () => response)
    await assert.rejects(run(), /Stock verification is unavailable/)
    await assert.rejects(release({ cart: cart.id, lease: "attempt" }), /Unable to release/)
    t.mock.restoreAll()
  }
})

test("only a confirmed hold can proceed and compensation releases that exact lease", async t => {
  const calls = []
  t.mock.method(global, "fetch", async (url, options) => {
    calls.push([url.split("/").pop(), JSON.parse(options.body)])
    return accepted()
  })
  const step = await run()
  await release(step.compensateInput)
  assert.equal(calls.length, 2)
  const [action, { lines, ...hold }] = calls[0]
  assert.equal(action, "reserve")
  assert.equal(hold.cart, cart.id)
  assert.ok(hold.lease)
  assert.deepEqual(lines, [{ sku: "item", quantity: 1 }])
  assert.deepEqual(calls[1], ["release", hold])
})

test("409, outage and committed cart paths stay distinct", async t => {
  const fetch = t.mock.method(global, "fetch", async () => new Response(null, { status: 409 }))
  await assert.rejects(run(), /Stock has changed/)
  fetch.mock.mockImplementation(async () => { throw new Error("lost response") })
  await assert.rejects(run(), /Stock verification is unavailable/)
  await reserve({ cart: { ...cart, completed_at: new Date() } }, {})
  assert.equal(fetch.mock.calls.length, 2)
})
