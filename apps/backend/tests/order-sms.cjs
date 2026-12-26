// Run against the compiled Medusa server, with no network.
const assert = require("node:assert/strict")
const { orderSms, requestSmsBody } = require(process.cwd() + "/src/lib/order-sms")
const { GET } = require(process.cwd() + "/src/api/admin/orders/[id]/confirmation-sms/route")
const { ContainerRegistrationKeys } = require("@medusajs/framework/utils")

const input = { id: "order_test", actor: "user_staff" }
const revision = "a".repeat(64)
const order = {
  id: input.id, display_id: 33, currency_code: "lkr", total: "575.00000000000000000",
  status: "pending", is_draft_order: false, shipping_address: { phone: "0770000002" },
}
const scope = {
  resolve(key) {
    assert.equal(key, ContainerRegistrationKeys.QUERY)
    return { graph: async ({ entity, fields, filters }) => {
      assert.equal(entity, "order")
      assert.ok(fields.includes("shipping_address.phone"))
      assert.deepEqual(filters, { id: input.id })
      return { data: [order] }
    } }
  },
}

async function test() {
  let calls = 0
  const failed = { state: "Failed", attempts: 1, updated: "2026-12-26 19:01:23",
    suffix: "0002", revision, block: null }
  let reply = failed
  let code = 200
  let last
  global.fetch = async (url, opts) => {
    calls++
    assert.equal(url, "https://portal.newsis.lk/api/method/newsis_field_sales.order_sms.confirmation")
    assert.equal(opts.headers.Authorization, "token test-only")
    assert.equal(opts.redirect, "error")
    last = JSON.parse(opts.body)
    return Response.json({ message: { ...reply, mobile: order.shipping_address.phone, provider_uid: "private" } },
      { status: code })
  }
  for (const bad of [{}, { revision: "invalid" }, { revision, phone: "override" },
    { revision, actor: "user_another" }, { revision, message: "custom" }]) {
    assert.equal(requestSmsBody.safeParse(bad).success, false)
  }
  assert.deepEqual(requestSmsBody.parse({ revision }), { revision })
  const res = { setHeader: (k, v) => assert.deepEqual([k, v], ["Cache-Control", "private, no-store"]) }
  for (const type of ["customer", "api-key"]) {
    await assert.rejects(GET({ scope, auth_context: { actor_type: type, actor_id: "key" } }, res), /Staff/)
  }
  delete process.env.NEWSIS_SMS_ERP_TOKEN
  assert.equal((await orderSms(scope, input)).state, "Disabled")
  await assert.rejects(orderSms(scope, { ...input, revision }))
  process.env.NEWSIS_SMS_ERP_TOKEN = "test-only"
  for (const [field, value] of [["is_draft_order", true], ["status", "canceled"], ["currency_code", "usd"]]) {
    const old = order[field]
    order[field] = value
    await assert.rejects(orderSms(scope, { ...input, revision }))
    order[field] = old
  }
  assert.equal(calls, 0)
  let result
  await GET({ scope, params: { id: input.id }, auth_context: { actor_type: "user", actor_id: input.actor } },
    { ...res, json: data => { result = data } })
  assert.deepEqual(result, failed)
  assert.deepEqual(last, { order_id: input.id, actor: input.actor, status: order.status,
    display_id: "33", total: order.total, phone: order.shipping_address.phone })
  for (const state of ["Pending", "Sending", "Review", "Delivered", "Accepted"]) {
    reply = { ...failed, state }
    assert.equal((await orderSms(scope, input)).revision, null)
  }
  reply = { ...failed, block: "permission" }
  assert.equal((await orderSms(scope, input)).revision, null)
  reply = { ...failed, state: "Pending", revision: null }
  assert.deepEqual(await orderSms(scope, { ...input, revision }), reply)
  assert.equal(last.revision, revision)
  reply = { ...failed, suffix: order.shipping_address.phone }
  await assert.rejects(orderSms(scope, input), /Could not confirm/)
  code = 409
  await assert.rejects(orderSms(scope, { ...input, revision }), /Refresh/)
  code = 403
  await assert.rejects(orderSms(scope, { ...input, revision }), /denied/)
  code = 503
  await assert.rejects(orderSms(scope, { ...input, revision }), /Could not confirm/)
  console.log("Order SMS staff permissions, order checks, redaction and retry contracts passed")
}

test().catch(error => { console.error(error); process.exitCode = 1 })
