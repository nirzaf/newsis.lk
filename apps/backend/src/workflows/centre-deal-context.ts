import { updateCartPromotionsWorkflow } from "@medusajs/medusa/core-flows"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { dealContext } from "../lib/centre-deal-checkout"

updateCartPromotionsWorkflow.hooks.setPromotionContext(async ({ cart, action, promo_codes }, { container }) => {
  // Missing optional marketing state must never enable a gated discount or
  // prevent ordinary carts and independent native promotions from working.
  const context = await dealContext(container, cart, action, promo_codes).catch(() => ({}))
  return new StepResponse(context)
})
