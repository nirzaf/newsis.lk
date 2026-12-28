import assert from "node:assert/strict"
import test from "node:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createServer } from "vite"
import { deliveryStatus, paymentStatus } from "../../src/lib/utils/order.ts"

test("checkout, review and order details use the COD payment label", async t => {
  const root = new URL("../..", import.meta.url).pathname
  const vite = await createServer({
    root, configFile: false, resolve: { alias: { "@": root + "/src" } },
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    appType: "custom", optimizeDeps: { noDiscovery: true }, esbuild: { jsx: "automatic" },
  })
  t.after(() => vite.close())
  const { default: Option } = await vite.ssrLoadModule("/src/components/payment-container.tsx")
  const { default: Summary } = await vite.ssrLoadModule("/src/components/payment-method-info.tsx")
  for (const [id, label] of [["pp_system_default", "COD payment"], ["pp_stripe_stripe", "Credit card"]]) {
    const option = createElement(Option, { paymentProviderId: id, selectedPaymentOptionId: id })
    const summary = createElement(Summary, { provider_id: id })
    for (const component of [option, summary]) {
      assert.ok(renderToStaticMarkup(component).includes(`>${label}<`))
    }
  }
})

test("A manual order stays unpaid until capture, independent of delivery", () => {
  const order = { status: "pending", payment_status: "authorized", fulfillment_status: "fulfilled" }
  assert.equal(paymentStatus(order), "Awaiting payment confirmation")
  assert.equal(deliveryStatus(order), "Preparing for dispatch")
  assert.equal(paymentStatus({ ...order, payment_status: "captured" }), "Paid")
  assert.equal(paymentStatus({ ...order, payment_status: "partially_captured" }), "Partially paid")
  assert.equal(paymentStatus({ ...order, payment_status: "refunded" }), "Refunded")
})

test("Dispatch, partial delivery and completed delivery are distinct", () => {
  for (const [fulfillment_status, message] of Object.entries({
    not_fulfilled: "Awaiting fulfilment", partially_fulfilled: "Partially prepared",
    partially_shipped: "Partially dispatched", shipped: "Dispatched",
    partially_delivered: "Partially delivered", delivered: "Delivered"
  })) {
    assert.equal(deliveryStatus({ status: "pending", fulfillment_status }), message)
  }
  assert.equal(deliveryStatus({status: "canceled", fulfillment_status: "not_fulfilled"}), "Order cancelled")
  assert.equal(deliveryStatus({status: "completed"}), "Delivery status unavailable")
  assert.equal(paymentStatus({}), "Payment status unavailable")
})
