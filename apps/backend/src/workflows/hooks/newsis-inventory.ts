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
  emit("medusa", "inventory", response.status, 0, span)
  return response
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
  const response = await stock("reserve", { ...hold, lines }).catch(() => null)
  if (!response?.ok) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED,
      response?.status === 409 ? "Stock has changed. Review your cart." :
      "Stock verification is unavailable. Please try again shortly.")
  }
  return new StepResponse(undefined, hold)
}, async (hold: Hold | null) => {
  if (hold && !(await stock("release", hold)).ok) throw Error("Unable to release checkout hold")
})
