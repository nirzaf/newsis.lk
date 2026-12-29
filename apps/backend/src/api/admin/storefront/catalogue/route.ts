import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { catalogueAccess } from "../../../../lib/catalogue-access"
import { entry, status, submit } from "../../../../lib/catalogue-queue"

async function user(req:AuthenticatedMedusaRequest) {
  const auth = req.auth_context
  if (auth?.actor_type !== "user" || !auth.actor_id) throw new MedusaError(MedusaError.Types.FORBIDDEN,"Staff sign-in required.")
  await catalogueAccess(req.scope, auth.actor_id)
  return auth.actor_id
}

export async function GET(req:AuthenticatedMedusaRequest,res:MedusaResponse) {
  const actor = await user(req)
  const id = z.uuid().safeParse(req.query.requestId)
  if (!id.success) throw new MedusaError(MedusaError.Types.INVALID_DATA,"Invalid catalogue request ID.")
  res.json(await status(actor,id.data))
}

export async function POST(req:AuthenticatedMedusaRequest,res:MedusaResponse) {
  const actor = await user(req)
  const parsed = entry.safeParse(req.body)
  if (!parsed.success) throw new MedusaError(MedusaError.Types.INVALID_DATA,"Check the product fields, price and image size.")
  const input = parsed.data
  let code:string|undefined
  if (input.id) {
    const item = await req.scope.resolve(Modules.PRODUCT).retrieveProduct(input.id,{select:["id","metadata"]})
    const key = item.metadata?.erp_template
    if (!key || typeof key !== "string" || (input.product && input.product.code !== key))
      throw new MedusaError(MedusaError.Types.CONFLICT,"Check this product’s ERPNext link before editing.")
    code = key
  }
  res.status(202).json(await submit(actor,input,code))
}
