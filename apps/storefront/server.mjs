import { serve } from "@hono/node-server"
import { serveStatic } from "@hono/node-server/serve-static"
import { Hono } from "hono"
import { config } from "dotenv"
import start from "./dist/server/server.js"
import { begin, emit, enabled, route } from "./telemetry.ts"

config({ path: [".env.local", ".env"], quiet: true })
const origin = new URL(process.env.VITE_MEDUSA_BACKEND_URL || "https://api.newsis.lk").origin
const app = new Hono()
if (enabled) {
  let budget = 120
  setInterval(() => { budget = 120 }, 1000).unref()
  app.post("/_signal", async c => {
    const length = Number(c.req.header("content-length"))
    if (budget <= 0 || !(length > 0 && length <= 96) ||
        c.req.header("sec-fetch-site") !== "same-origin" ||
        c.req.header("origin") !== (c.req.header("host") === "newsis.lk"
          ? "https://newsis.lk" : new URL(c.req.url).origin)) return c.body(null, 403)
    budget--
    try {
      const [op, value] = await c.req.json()
      const errors = ["exception","image","rejection","network","hydration"]
      if (![...errors,"lcp","inp","cls","cache_hit","cache_miss"].includes(op) ||
          !Number.isFinite(value) || value < 0 || value > 600000) return c.body(null, 400)
      emit("storefront", op, errors.includes(op) ? 500 : 200, value)
      return c.body(null, 204)
    } catch { return c.body(null, 400) }
  })
  app.use("*", async (c, next) => {
    const span = begin(c.req.header("traceparent"))
    c.set("telemetry", span)
    await next()
    const path = c.req.path
    if (c.res.status < 400 && /(^\/(assets\/|health$)|\.[a-z0-9]{2,6}$)/i.test(path)) return
    emit("storefront", route(path, path.startsWith("/commerce/") ? "proxy" : "ssr"),
      c.res.status, 0, span)
  })
}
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
app.get("/lk/products", c=>c.redirect("/lk/store"+new URL(c.req.url).search,301))
app.get("/product/:handle", c=>c.redirect("/lk/products/"+encodeURIComponent(c.req.param("handle")),301))
for(const [old,page] of Object.entries({gallery:"gallery",tips:"blog",about:"about",contact:"contact",products:"store"}))
  app.get("/"+old, c=>c.redirect("/lk/"+page,301))
app.all("/commerce/*", async c => {
  const target = new URL(c.req.url)
  const path = target.pathname.slice("/commerce".length)
  if (!/^\/(store\/|auth\/customer\/)/.test(path)) return c.notFound()
  const headers = new Headers()
  const span = c.get("telemetry")
  if (span) headers.set("traceparent", span.context)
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
