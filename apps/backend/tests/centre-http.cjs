// Isolated disposable fixture only. Never point this at a deployed service.
const assert = require("node:assert/strict")
const config = require(process.argv[2])
const origin = "http://localhost:9000"
async function test() {
  const keys = {}
  for (const role of ["admin","viewer","outside","editor","manager"]) {
    const response = await fetch(origin+"/auth/user/emailpass", {
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({email:role+"@centre.invalid",password:config.password}),
    })
    assert.equal(response.status,200,"local test credentials")
    keys[role]=(await response.json()).token
  }
  async function request(role,path="",payload,status=200) {
    const res=await fetch(origin+(role==="shop"?"/store":"/admin")+"/storefront"+path,{
      method:payload?"POST":"GET",redirect:"error",headers:{"content-type":"application/json",
        ...(role==="shop"?{"x-publishable-api-key":config.pub}:keys[role]?{authorization:"Bearer "+keys[role]}:{})},
      body:payload?JSON.stringify(payload):undefined,
    })
    const data=await res.json()
    assert.equal(res.status,status,[role,path,payload?.action,res.status,data.type,data.message?.slice(0,130)].join(" "))
    if (status===200) assert.match(res.headers.get("cache-control"),/no-store/)
    return data
  }
  await request("anonymous","",null,401)
  await request("outside","",null,403)
  let team=await request("admin","/access")
  for(const role of ["manager","viewer","editor"]) if(team.users.find(user=>user.id===config[role]).role!==role)
    team=await request("admin","/access",{revision:team.revision,subject:config[role],role})
  await request("admin","/access",{revision:team.revision,subject:config.admin,role:"viewer"},400)
  await request("manager","/access",null,403)
  await request("outside","/media",null,403)
  const product=await request("viewer","/media?source=product&q=tonic")
  assert.equal(product.canDelete,false)
  assert.equal(product.count,1)
  assert.equal(product.assets[0].url,"http://localhost:9000/static/tonic.jpg")
  const website=await request("editor","/media?source=storefront&q=Newsis%20Banner")
  assert.equal(website.count,1)
  assert.equal(website.assets[0].url,"/assets/Newsis%20Banner.jpg")
  const before=await request("viewer")
  if(before.scheduledAt) throw Error("Finish the previous local test schedule first")
  const change={revision:before.revision,action:"save",document:structuredClone(before.live)}
  change.document.heroes[0].title="Isolated preview"
  change.document.heroes[0].fallback=website.assets[0].url
  change.document.heroes[1].image=product.assets[0].url
  await request("viewer","",change,403)
  await request("editor","",{...change,action:"publish"},403)
  await request("manager","",{...change,document:{...change.document,unsafe:true}},400)
  const races=await Promise.allSettled([request("editor","",change),request("editor","",change)])
  const winners=races.filter(r=>r.status==="fulfilled")
  if(winners.length!==1)throw races.find(r=>r.status==="rejected")?.reason||Error("CAS failed")
  assert.match(races.find(r=>r.status==="rejected").reason.message,/409/)
  const saved=winners[0].value
  assert.equal(saved.revision,change.revision+1)
  assert.equal((await request("shop")).document.heroes[0].title,before.live.heroes[0].title)
  assert.equal((await request("editor","/preview",{document:saved.draft})).document.heroes[0].title,"Isolated preview")
  const next=await request("manager","",{...change,revision:saved.revision,action:"schedule",when:new Date(Date.now()+2500).toISOString()})
  await request("manager","",{...change,action:"publish",revision:next.revision},400)
  const later=await request("editor","",{action:"save",document:before.live,revision:next.revision})
  assert.equal((await request("shop")).document.heroes[0].title,before.live.heroes[0].title)
  await new Promise(resolve=>setTimeout(resolve,2600))
  const live=await request("shop")
  assert.equal(live.document.heroes[0].title,"Isolated preview")
  assert.equal(live.document.heroes[0].fallback,website.assets[0].url)
  assert.equal(live.document.heroes[1].image,product.assets[0].url)
  assert.equal(live.draft,undefined)
  const restored=await request("manager","",{action:"rollback",target:before.revision,revision:later.revision})
  assert.deepEqual(restored.draft,before.draft)
  const done=await request("manager","",{action:"publish",document:before.live,revision:restored.revision})
  assert.equal(done.history[0].actor,config.manager)
  assert.equal((await request("shop")).document.heroes[0].title,before.live.heroes[0].title)
  console.log("PASS permissions, validation, conflict, private preview, scheduled snapshot, history and rollback")
}
test().catch(e=>{console.error(e.message.slice(0,220),e.stack.split("\n").filter(row=>row.includes("centre-http.cjs")).slice(-2));process.exitCode=1})
