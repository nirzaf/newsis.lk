const assert = require("node:assert/strict")
// Substitute only the read workflow. Exercise the real subscriber, layout and provider.
const flows = require.resolve("@medusajs/medusa/core-flows")
require(flows)
const original = require.cache[flows].exports
require.cache[flows].exports = { getOrderDetailWorkflow: () => ({
  async run({ input }) {
    assert.equal(input.order_id, row.id)
    for (const field of ["customer.has_account", "customer.email", "items.quantity", "items.total",
      "shipping_methods.name", "no_notification", "is_draft_order", "total"]) assert.ok(input.fields.includes(field))
    return {result: order}
  },
}) }
const { config, default: notify } = require(process.cwd()+"/src/subscribers/transactional-mail")
require.cache[flows].exports = original
const Provider = require(process.cwd()+"/src/modules/newsis-email").default.services[0]
const { ContainerRegistrationKeys, Modules } = require("@medusajs/framework/utils")
const provider = new Provider()
const sent = []
global.fetch = async (url, req) => {
  const data = JSON.parse(req.body)
  assert.equal(data.to, "test@example.invalid")
  assert.ok(data.content.html && data.content.text && data.content.subject && data.key)
  sent.push(data)
  return Response.json({id:"mock"})
}
const row = {id:"1", amount:23, order_id:"1", currency_code:"lkr",display_id:1, token:"sample", email:"test@example.invalid",
  first_name:"Alex & Co", created_at:"2026-12-24T20:05:00Z"}
const fixture = {
  ...row, customer_id:"customer", customer:{id:"customer",has_account:true,email:row.email},
  status:"pending", payment_status:"authorized", fulfillment_status:"not_fulfilled",
  total:1500, item_total:1150, shipping_total:350, discount_total:50, tax_total:10,
  items:[{id:"item1",product_title:"A & B <sample>",variant_title:"350 ml",quantity:2,total:1150}],
  shipping_methods:[{name:"Postal"}], shipping_address:{city:"Kandy",address_1:"PRIVATE_STREET"},
}
let order = fixture
const db = () => Object.assign([row], {
  where(){return this}, whereNull(){return this}, join(){return this}, select(){return this},
  orderBy(){return this}, first(){return row}, pluck(){return ["Tracking"]}
})
const container = {resolve(key){return key===ContainerRegistrationKeys.PG_CONNECTION ? db : {createNotifications:n=>{
  assert.ok(!/^(auth|invite)\./.test(n.template))
  assert.equal(n.provider_data.key, n.idempotency_key)
  return provider.send(n)
}}}}
async function checkCustomerRecovery() {
  const { routes } = require(process.cwd()+"/src/api/middlewares").default
  const base = "/auth/customer/emailpass"
  const address = "First_Last+10%@example.invalid"
  const lower = address.toLowerCase()
  for (const path of [base, base + "/register", base + "/reset-password"]) {
    const field = path.endsWith("/reset-password") ? "identifier" : "email"
    const route = routes.find(r => r.matcher === path)
    assert.deepEqual(route.methods, ["POST"])
    for (const candidates of [[], [address], [address, lower], ["unrelated@example.invalid"]]) {
      const scope = {resolve(key) {
        assert.equal(key, Modules.CUSTOMER)
        return {async listCustomers(filters, options) {
          assert.equal(filters.has_account, true)
          assert.equal(filters.email.$ilike, "first\\_last+10\\%@example.invalid")
          assert.deepEqual(options, { select: ["email"], take: 2 })
          return candidates.map(email => ({email}))
        }}
      }}
      const body = {[field]: " " + lower + " "}
      const request = {body, validatedBody: {...body}, scope}
      let next = 0
      await route.middlewares[0](request, {}, () => next++)
      assert.equal(next, 1)
      const expected = candidates.length === 1 && candidates[0] === address ? address : lower
      assert.equal(body[field], expected)
      assert.equal(request.validatedBody[field], expected)
    }
  }
  const message = sent.find(m => m.content.subject === "Reset your Newsis password")
  const link = "https://newsis.lk/lk/account#reset=" + row.token
  assert.ok(message.content.text.includes(link) && message.content.html.includes(link))
  const before = sent.length
  await notify({event:{name:"auth.password_reset",data:{actor_type:"customer",entity_id:row.email}},container})
  assert.equal(sent.length, before)
}
async function test() {
  assert.equal(config.event.length, 22)
  for (const name of config.event) {
    const data = {...row, entity_type:"email", code:"dummy", entity_id:row.email, actor_type:"customer",
      expires_at:"2099-01-01T00:00:00Z", actions:[{action:"ITEM_UPDATE",internal_note:"PRIVATE_NOTE"}]}
    const before = sent.length
    await notify({event:{name,data},container})
    await notify({event:{name,data:{...data,no_notification:true}},container})
    assert.equal(sent.length,before+1,name)
    const {subject, text, html} = sent.at(-1).content
    assert.doesNotMatch(subject, /dummy|sample|example\.invalid/)
    assert.ok(Buffer.byteLength(html) < 50000)
    assert.ok(html.includes('name="viewport"'))
    for (const part of [text, html]) {
      assert.doesNotMatch(part, /PRIVATE_|undefined|NaN/)
      if (/^(order[.-]|payment\.|shipment\.|delivery\.)/.test(name)) {
        assert.ok(part.includes("Order #1") && part.includes("/lk/account/orders/1"))
        if (name === "order.transfer_requested") {
          assert.doesNotMatch(part, /Kandy|350 ml|LKR/)
          continue
        }
        for (const value of ["25 Dec 2026","Authorised","Postal · Kandy","350 ml","LKR 1,150.00",
          "LKR 350.00","LKR 1,500.00","LKR 50.00","LKR 10.00"]) assert.ok(part.includes(value),name+" "+value)
        assert.ok(html.includes("2 × A &amp; B &lt;sample&gt;"))
        if (name === "order-edit.canceled") assert.match(part, /did not cancel your order.*Item update/s)
        if (name === "order.canceled") assert.match(part, /Your order has been cancelled/)
        if (name.startsWith("payment.")) assert.ok(part.includes("LKR 23.00"))
        if (["shipment.created","delivery.created"].includes(name)) assert.ok(part.includes("Tracking number"))
      }
      if (name.startsWith("invite.")) assert.ok(part.includes("https://admin.newsis.lk/app/invite?token=sample"))
      if (name === "auth.verification_requested") assert.match(part, /dummy.*2099/s)
      if (name === "customer.created") assert.ok(html.includes("Hello Alex &amp; Co,"))
    }
  }
  await checkCustomerRecovery()
  const deliver = (name, data=row) => notify({event:{name,data},container})
  await deliver("order-edit.canceled", {order_id:row.id,actions:[
    {action:"ITEM_UPDATE",details:{reference_id:"item1",quantity:3}},
    {action:"ITEM_UPDATE",details:{reference_id:"unrelated",quantity:500}},
  ]})
  assert.match(sent.at(-1).content.text,/Requested quantity: 3 × A & B.*2 × A & B/s)
  assert.doesNotMatch(sent.at(-1).content.text,/500 ×/)
  order = {...fixture, items:[...fixture.items,{id:"item2",title:"Other parcel",quantity:1,total:1}],
    fulfillments:[{id:row.id,items:[{line_item_id:"item1"}]}]}
  await deliver("shipment.created")
  assert.match(sent.at(-1).content.text,/In this shipment: A & B <sample>\n/)
  const before = sent.length
  for (const changes of [{is_draft_order:true},{no_notification:true},{email:null},{id:"other"}]) {
    order = {...fixture,...changes}
    await deliver("order.placed")
  }
  await deliver("auth.verification_requested",{entity_type:"email",entity_id:row.email,code:"old",expires_at:"2000-01-01"})
  row.expires_at = "2000-01-01"
  await deliver("invite.resent")
  assert.equal(sent.length,before)
  for (const customer of [null,{...fixture.customer,has_account:false},{...fixture.customer,id:"other"},
      {...fixture.customer,email:"other@example.invalid"}]) {
    order = {...fixture,customer,shipping_total:0,total:1150}
    await deliver("order.placed")
    const {text,html}=sent.at(-1).content
    for(const part of [text,html]){
      assert.match(part,/mailto:info@newsis.lk\?subject=NEWSIS%20Order%20%231/)
      assert.match(part,/Free/)
      assert.doesNotMatch(part,/account\/orders|other@example/)
    }
  }
  order = {...fixture,items:Array(200).fill({...fixture.items[0],product_title:"<script>".repeat(100)})}
  await deliver("order.placed")
  const {key,content}=sent.at(-1)
  assert.match(content.text,/188 more order lines/)
  assert.ok(Buffer.byteLength(content.html) < 50000)
  assert.doesNotMatch(content.html,/<script>/)
  await deliver("order.placed")
  assert.equal(sent.at(-1).key,key)
  await deliver("auth.password_reset",{actor_type:"user",entity_id:row.email,token:"test&value#"})
  assert.match(sent.at(-1).content.html,/admin.newsis.lk\/app\/reset-password\?token=test%26value%23/)
  console.log(config.event.length,"mail events and privacy, retry, recovery and size checks verified with network disabled")
}
test().catch(e=>{console.error(e);process.exitCode=1})
