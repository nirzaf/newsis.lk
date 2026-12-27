import { serve } from "@hono/node-server"
import { serveStatic } from "@hono/node-server/serve-static"
import { Hono } from "hono"
import { config } from "dotenv"
import start from "./dist/server/server.js"

config({ path: [".env.local", ".env"], quiet: true })
const origin = new URL(process.env.VITE_MEDUSA_BACKEND_URL || "https://api.newsis.lk").origin
const app = new Hono()
app.use("*", async(c,next)=>{
  const url=new URL(c.req.url)
  if(url.hostname==="www.newsis.lk" || (url.hostname==="newsis.lk" && c.req.header("x-forwarded-proto")==="http"))return c.redirect("https://newsis.lk"+url.pathname+url.search,308)
  // One permanent address per page: lower-case country code, no trailing slash.
  if((c.req.method==="GET" || c.req.method==="HEAD") && !url.pathname.startsWith("/commerce/")){
    const path=("/"+url.pathname.split("/").filter(Boolean).join("/")).replace(/^\/[a-z]{2}(?=\/|$)/i,code=>code.toLowerCase())
    if(path!==url.pathname)return c.redirect(path+url.search,308)
  }
  await next()
})
app.get("/product/:handle", c=>c.redirect("/lk/products/"+encodeURIComponent(c.req.param("handle")),301))
for(const [old,page] of Object.entries({gallery:"gallery",tips:"blog",about:"about",contact:"contact",products:"store"}))
  app.get("/"+old, c=>c.redirect("/lk/"+page,301))
app.all("/commerce/*", async c => {
  const target = new URL(c.req.url)
  const path = target.pathname.slice("/commerce".length)
  if (!/^\/(store\/|auth\/customer\/)/.test(path)) return c.notFound()
  const headers = new Headers()
  for (const key of ["authorization", "content-type", "x-publishable-api-key", "x-medusa-locale", "idempotency-key"]) {
    const value = c.req.header(key)
    if (value) headers.set(key, value)
  }
  if (c.req.method === "GET" && /^\/store\/orders\/[^/]+$/.test(path)) {
    const proof = c.req.header("x-newsis-checkout")
    if (proof) headers.set("x-newsis-checkout", proof)
  }
  const res = await fetch(origin + path + target.search, {
    method: c.req.method, headers, body: c.req.raw.body, duplex: "half",
    redirect: "manual", signal: AbortSignal.timeout(30000)
  })
  return new Response(res.body, {
    status: res.status,
    headers: { "content-type": res.headers.get("content-type") || "application/json", "cache-control": "no-store" }
  })
})
// Build output under /assets has a content hash in its name, so a changed file has a new address.
app.use("/assets/*", serveStatic({root:"./dist/client", onFound:(_,c)=>c.header("Cache-Control","public, max-age=31536000, immutable")}))
app.use("*", serveStatic({root:"./dist/client"}))
app.use("/assets/*",serveStatic({root:process.env.LEGACY_PUBLIC || "../../public"}))
app.get("/assets/*", c=>c.notFound())
app.all("*", c => start.fetch(c.req.raw))
serve({ fetch: app.fetch, hostname: process.env.HOST || "127.0.0.1", port: Number(process.env.PORT || 5176) })
