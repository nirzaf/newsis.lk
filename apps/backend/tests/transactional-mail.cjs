const assert = require("node:assert/strict")
const { config, default: notify } = require(process.cwd()+"/src/subscribers/transactional-mail")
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
const row = {id:"1", amount:23, order_id:"1", currency_code:"lkr",display_id:1, token:"sample", email:"test@example.invalid"}
const db = () => Object.assign([row], {
  where(){return this}, whereNull(){return this}, join(){return this}, select(){return this},
  orderBy(){return this}, first(){return row}, pluck(){return ["Tracking"]}
})
const container = {resolve(key){return key===ContainerRegistrationKeys.PG_CONNECTION ? db : {createNotifications:n=>provider.send(n)}}}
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
  for (const name of config.event) {
    const data = {...row, entity_type:"email", code:"dummy", entity_id:row.email, actor_type:"customer"}
    const before = sent.length
    await notify({event:{name,data},container})
    await notify({event:{name,data:{...data,no_notification:true}},container})
    assert.equal(sent.length,before+1,name)
  }
  await checkCustomerRecovery()
  console.log(sent.length,"mail events verified with network disabled")
}
test().catch(e=>{console.error(e);process.exitCode=1})
