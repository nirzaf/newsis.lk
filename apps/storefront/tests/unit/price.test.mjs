import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { createServer } from "vite"

let vite, formatPrice
before(async () => {
  const root = new URL("../..", import.meta.url).pathname
  vite = await createServer({
    configFile: false, root, resolve: { alias: { "@": root + "/src" } },
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true },
  })
  formatPrice = (await vite.ssrLoadModule("/src/lib/utils/price.ts")).formatPrice
})
after(() => vite?.close())

test("a list of different prices reuses one formatter without reusing amounts", t => {
  const baseline = new Intl.NumberFormat("en-US", { style: "currency", currency: "LKR" })
  const constructor = t.mock.method(Intl, "NumberFormat")
  for (const amount of [0, 8.5, 350, 999.95, 1450, -125]) {
    assert.equal(formatPrice({ amount, currency_code: "lkr" }), baseline.format(amount))
  }
  assert.equal(constructor.mock.callCount(), 1)
})

test("locale, currency and fraction digit changes retain native formatting and validation", () => {
  for (const [locale, currency, min, max] of [
    ["en-US", "lkr"], ["de-DE", "lkr"], ["de-DE", "EUR"], ["en-US", "JPY"],
    ["en-US", "lkr", 0, 0], ["en-US", "lkr", 0, 3], ["en-US", "lkr", 3, 3], ["en-US", "lkr"],
  ]) {
    const options = { minimumFractionDigits: min, maximumFractionDigits: max }
    const expected = new Intl.NumberFormat(locale, { style: "currency", currency, ...options })
    for (const amount of [1250, 1250.567]) {
      assert.equal(formatPrice({ amount, currency_code: currency, locale, ...options }), expected.format(amount))
    }
  }
  assert.equal(formatPrice({ amount: 8.5, currency_code: " " }), "8.5")
  assert.throws(() => formatPrice({ amount: 1, currency_code: "lkr", maximumFractionDigits: NaN }), RangeError)
})
