import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { orderSms } from "../../../../../lib/order-sms"
import { requestOrderSms } from "../../../../../workflows/request-order-sms"

function context(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const auth = req.auth_context
  if (auth?.actor_type !== "user" || !auth.actor_id) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Staff sign-in required")
  }
  return { id: req.params.id, actor: auth.actor_id }
}

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await orderSms(req.scope, context(req, res)))
}

export async function POST(req: AuthenticatedMedusaRequest<{ revision: string }>, res: MedusaResponse) {
  const input = { ...context(req, res), revision: req.validatedBody.revision }
  const { result } = await requestOrderSms(req.scope).run({ input })
  res.status(202).json(result)
}
