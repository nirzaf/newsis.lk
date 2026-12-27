import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { access, readState } from "../../../lib/centre"
import type { Change } from "../../../centre/schema"
import { updateStorefront } from "../../../workflows/storefront"

export async function GET(req:AuthenticatedMedusaRequest, res:MedusaResponse) {
  const {role}=await access(req,"view")
  res.json(await readState(req.scope,role))
}
export async function POST(req:AuthenticatedMedusaRequest<Change>,res:MedusaResponse) {
  const {actor,role}=await access(req,"edit")
  await updateStorefront(req.scope).run({input:{actor,change:req.validatedBody}})
  res.json(await readState(req.scope,role))
}
