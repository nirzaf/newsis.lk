import type { AuthenticatedMedusaRequest, MedusaNextFunction, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

// Order IDs also appear on ERP vouchers. An ID alone cannot authorize buyer data.
export async function requireOrderOwner(
  req: AuthenticatedMedusaRequest, res: MedusaResponse, next: MedusaNextFunction,
) {
  res.setHeader("Cache-Control", "private, no-store")
  const id = req.params.id
  const actor = req.auth_context?.actor_id
  const cart = req.headers["x-newsis-checkout"]
  const deny = () => new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found")
  if (!id || (!actor && !cart)) throw deny()

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: [order] } = await query.graph({
    entity: "order",
    fields: ["id", "customer_id", "customer.has_account", "cart.id", "is_draft_order"],
    filters: { id },
  })
  if (!order || order.id !== id || order.is_draft_order) throw deny()
  if (actor) {
    if (actor !== order.customer_id) throw deny()
  } else if (!cart || cart !== order.cart?.id ||
             (order.customer_id && order.customer?.has_account !== false)) {
    throw deny()
  }
  return next()
}
