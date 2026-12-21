const assert = require("node:assert/strict")
const { config, default: notify } = require(process.cwd()+"/src/subscribers/transactional-mail")
const Provider = require(process.cwd()+"/src/modules/newsis-email").default.services[0]
const { ContainerRegistrationKeys } = require("@medusajs/framework/utils")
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
async function test() {
  for (const name of config.event) {
    const data = {...row, entity_type:"email", code:"dummy", entity_id:row.email, actor_type:"customer"}
    const before = sent.length
    await notify({event:{name,data},container})
    await notify({event:{name,data:{...data,no_notification:true}},container})
    assert.equal(sent.length,before+1,name)
  }
  console.log(sent.length,"mail events verified with network disabled")
}
test().catch(e=>{console.error(e);process.exitCode=1})
