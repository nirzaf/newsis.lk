// Run from a patched v1.6.0 source checkout using Bun.
import assert from "node:assert/strict"
import { join } from "node:path"
const root = process.cwd()
const {NAMES,...config} = await import(join(root,"packages/cli/src/config.ts"))
const { getEventsFromPayload } = await import(join(root,"packages/otel/processors/index.ts"))
const { sanitizeExplorerQuery } = await import(join(root,"packages/telemetry/explorer/index.ts"))
const { zCreateDashboard } = await import(join(root,"packages/durable-workspaces/zod/dashboards.ts"))
const { zCreateAlertRule } = await import(join(root,"packages/durable-workspaces/zod/alerts.ts"))
const names = new Set()
const routes = []
for (const [key,fn] of Object.entries(config)) if(key.endsWith("WranglerConfig")) {
  const obj = (fn as Function)({domain:"newsis.lk",appHost:"logs.newsis.lk",retentionContainer:true,retentionDays:30})
  assert(!obj.workers_dev && obj.name.startsWith("newsisloglane-"))
  for(const limit of obj.ratelimits || []) assert(limit.namespace_id.startsWith("22937780"))
  names.add(obj.name)
  for(const route of obj.routes || []) routes.push(route.pattern)
}
assert.equal(names.size,6)
assert.deepEqual(routes.sort(),["events.newsis.lk","logs.newsis.lk","otel-grpc.newsis.lk","otel.newsis.lk"])
for(const [key,name] of Object.entries(NAMES)) {
  if(!["namespace","table"].includes(key)) assert(String(name).startsWith("newsisloglane"),key)
}
console.log("Verified isolated resources",names.size,routes)
for(const kind of ["logs","traces","metrics"]) {
  const payload = await Bun.file(join(process.argv[2],kind+".pb")).bytes()
  const entries = await getEventsFromPayload({slug:"newsis-staging",settings:{scrub:true}},"application/x-protobuf",payload,kind)
  assert(entries.length > 0)
  assert(!JSON.stringify(entries).includes("PRIVATE-CANARY"))
  console.log(kind,entries.length,Object.keys(entries[0]._source || {}))
}
const spec=await Bun.file(join(process.argv[2],"library.json")).json()
const { zCreateDataset } = await import(join(root,"packages/durable-workspaces/zod/datasets.ts"))
const { ruleProblems, sanitizeRules } = await import(join(root,"packages/telemetry/datasets/index.ts"))
const settings=zCreateDataset.parse(spec.dataset)
const rules=sanitizeRules(settings.rules)
assert.equal(rules.length,1)
assert.deepEqual(ruleProblems(rules),[])
function verify(q) {
  const clean=sanitizeExplorerQuery(q)
  assert.deepEqual(clean.datasets,q.datasets)
  assert.equal(clean.filters.length,q.filters.length)
  assert.equal(clean.calculations.length,q.calculations.length)
}
for(const d of spec.dashboards) {
  zCreateDashboard.parse(d)
  for (const w of d.widgets) verify(w.query)
}
for(const a of spec.rules) {
  zCreateAlertRule.parse(a)
  verify(a.query)
}
console.log("Validated dashboards and rules",spec.dashboards.length,spec.rules.length)
