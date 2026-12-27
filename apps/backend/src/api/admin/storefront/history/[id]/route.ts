import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { access, readVersion } from "../../../../../lib/centre"
export async function GET(req:AuthenticatedMedusaRequest,res:MedusaResponse) {
  await access(req,"view")
  if(!/^\d{1,9}$/.test(req.params.id)) return res.status(400).json({message:"Invalid revision."})
  const {draft,live}=await readVersion(req.scope,Number(req.params.id))
  res.json({draft,live})
}
