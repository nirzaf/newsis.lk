// Disposable centre-fixture only. Run after centre-http.cjs.
const assert = require("node:assert/strict")
const { randomBytes, randomUUID } = require("node:crypto")
const sharp = require("sharp")
const origin = "http://localhost:9000"
async function run() {
  const password = require(process.argv[2]).password
  async function login(role) {
    const response = await fetch(origin + "/auth/user/emailpass", {
      method: "POST", redirect: "error", headers: {"content-type":"application/json"},
      body: JSON.stringify({email:role+"@centre.invalid", password}),
    })
    assert.equal(response.status, 200)
    return {authorization: "Bearer " + (await response.json()).token}
  }
  const admin = await login("admin"), viewer = await login("viewer")
  async function request(path, headers, body, status = 200) {
    const res = await fetch(origin + "/admin/" + path, {redirect:"error", method:body?"POST":"GET",headers,body})
    assert.equal(res.status, status, path + " returned " + res.status)
    return res.json()
  }
  const path = "storefront/image-settings"
  const {revision,options} = await request(path, admin)
  const post = {...admin,"content-type":"application/json"}
  const change = JSON.stringify({revision,options:{...options,maxOutputBytes:300000}})
  await request(path,{...viewer,"content-type":"application/json"},change,403)
  const updated = await request(path,post,change)
  try {
    const png = await sharp(randomBytes(1200*800*3),{raw:{width:1200,height:800,channels:3}}).png().toBuffer()
    const form = new FormData()
    form.append("files", new Blob([png],{type:"image/png"}),"native.png")
    await request("uploads",{},form,401)
    const raw = "storefront/media?name=test.png&requestId="+randomUUID()
    const headers = {...admin,"content-type":"image/png"}
    await request(raw,{...viewer,"content-type":"image/png"},png,403)
    const [{files},{asset}] = await Promise.all([request("uploads",admin,form),request(raw,headers,png,201)])
    assert.equal((await request(raw,headers,png,201)).asset.id,asset.id)
    assert.equal(files.length,1)
    for(const url of [files[0].url,asset.url,asset.thumbnail,asset.mobile].filter(Boolean)) {
      assert.equal(new URL(url).origin,origin)
      const res = await fetch(url,{redirect:"error"})
      assert.equal(res.status,200)
      const bytes = Buffer.from(await res.arrayBuffer())
      assert.ok(bytes.length <= 300000)
      const image = sharp(bytes)
      assert.equal((await image.metadata()).format,"webp")
      await image.raw().toBuffer()
      console.log(png.length,"to",bytes.length)
    }
  } finally {
    await request(path,post,JSON.stringify({revision:updated.revision,options}))
  }
}
run().catch(error => {console.error(error.message); process.exitCode=1})
