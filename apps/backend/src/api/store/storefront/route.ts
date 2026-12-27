import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { readPublic } from "../../../lib/centre-public"

// Never cache a promotion across a publication, pause, campaign boundary or stock change.
// The SSR loader shares this single snapshot with the hydrated client.
export async function GET(req:MedusaRequest,res:MedusaResponse) {
  res.setHeader("Cache-Control","no-store")
  res.json(await readPublic(req.scope))
}
