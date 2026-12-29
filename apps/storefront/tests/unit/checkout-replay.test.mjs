import assert from "node:assert/strict"
import test from "node:test"
import { createServer } from "vite"

test("checkout acknowledgement is scoped to its own cart and survives storage failures", async t => {
  const root = new URL("../..", import.meta.url).pathname
  const vite = await createServer({
    root, configFile: false, resolve: { alias: { "@": root + "/src" } },
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    appType: "custom", optimizeDeps: { noDiscovery: true },
  })
  t.after(() => vite.close())
  const { finishCheckout, receiptHeaders, CART_KEY } = await vite.ssrLoadModule("/src/lib/utils/cart.ts")
  const storage = new Map()
  const memory = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  }
  for (const [key, value] of Object.entries({
    window: {}, document: { cookie: "" }, localStorage: memory, sessionStorage: { ...memory },
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key])
  }
  await t.test("late response does not erase another cart", () => {
    storage.set(CART_KEY, "cart_new")
    document.cookie = CART_KEY + "=cart_new"
    finishCheckout("order_old", "cart_old")
    assert.equal(storage.get(CART_KEY), "cart_new")
    assert.equal(document.cookie, CART_KEY + "=cart_new")
    assert.deepEqual(receiptHeaders("order_old"), { "x-newsis-checkout": "cart_old" })
  })
  await t.test("an incomplete response never clears a cart", () => {
    storage.set(CART_KEY, "cart_new")
    assert.throws(() => finishCheckout("", "cart_new"), /confirm/i)
    assert.equal(storage.get(CART_KEY), "cart_new")
  })
  await t.test("normal confirmation and duplicate clear only the completed cart", () => {
    storage.set(CART_KEY, "cart_done")
    document.cookie = CART_KEY + "=cart_done"
    finishCheckout("order_done", "cart_done")
    finishCheckout("order_done", "cart_done")
    assert.equal(storage.has(CART_KEY), false)
    assert.match(document.cookie, /max-age=0/)
    assert.deepEqual(receiptHeaders("order_other"), {})
    storage.set("medusa_auth_token", "synthetic")
    assert.deepEqual(receiptHeaders("order_done"), {})
  })
  await t.test("storage denied after submit does not invite another checkout or disclose proof", () => {
    memory.getItem = () => { throw new Error("storage denied") }
    document.cookie = CART_KEY + "=cart_done"
    finishCheckout("order_done", "cart_done")
    assert.deepEqual(receiptHeaders("order_done"), {})
    assert.match(document.cookie, /max-age=0/)
  })
})
