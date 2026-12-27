import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { access,listAccess } from "../../../../lib/centre"
import { updateAccess } from "../../../../workflows/storefront"
import type { Grant } from "../../../../centre/schema"
export async function GET(req:AuthenticatedMedusaRequest,res:MedusaResponse) {
  const {actor}=await access(req,"admin")
  res.json({actor,...await listAccess(req.scope)})
}
export async function POST(req:AuthenticatedMedusaRequest<Grant>,res:MedusaResponse) {
  const {actor}=await access(req,"admin")
  await updateAccess(req.scope).run({input:{actor,grant:req.validatedBody}})
  res.json({actor,...await listAccess(req.scope)})
}
