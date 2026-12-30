import { completeCartWorkflow } from "@medusajs/medusa/core-flows"
import { MedusaError } from "@medusajs/framework/utils"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { validateCentreDeals } from "../../lib/centre-deal-checkout"
import { begin, emit } from "../../lib/telemetry"

type Hold = { cart: string; lease: string }

async function stock(path: string, body: object) {
  const span = begin()
  const response = await fetch("http://newsis-checkout-stock:3110/" + path, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
    headers: { "Content-Type": "application/json", ...(span ? { traceparent: span.context } : {}) },
    body: JSON.stringify(body),
  }).catch(error => {
    emit("medusa", "inventory", 503, 0, span)
    throw error
  })
  // checkout.py acknowledges a committed hold or release with an empty 200.
  // A proxy's login page or an accepted-but-pending response proves neither.
  const status = response.status === 200 && response.headers.get("content-length") === "0"
    ? 200 : response.status === 409 ? 409 : 503
  emit("medusa", "inventory", status, 0, span)
  return status
}

// The private ERP bridge serializes competing carts. Medusa still performs
// its native reservation and compensates this lease on checkout failure.
completeCartWorkflow.hooks.validate(async ({ cart }, { container }) => {
  if (cart.completed_at) return new StepResponse(undefined, null)
  await validateCentreDeals(container, cart)
  const lines = cart.items.map(item => ({
    sku: item.variant_sku, quantity: Number(item.quantity),
  }))
  const lease = crypto.randomUUID()
  const hold = { cart: cart.id, lease }
  const status = await stock("reserve", { ...hold, lines }).catch(() => 503)
  if (status !== 200) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED,
      status === 409 ? "Stock has changed. Review your cart." :
      "Stock verification is unavailable. Please try again shortly.")
  }
  return new StepResponse(undefined, hold)
}, async (hold: Hold | null) => {
  if (hold && await stock("release", hold) !== 200) throw Error("Unable to release checkout hold")
})
