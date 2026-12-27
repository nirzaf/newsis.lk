import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { z } from "@medusajs/framework/zod"
import type { previewSchema } from "../../../../centre/schema"
import { initial } from "../../../../centre/schedule"
import { access, publicSnapshot } from "../../../../lib/centre"
export async function POST(req:AuthenticatedMedusaRequest<z.infer<typeof previewSchema>>,res:MedusaResponse) {
  await access(req,"view")
  const {document,when}=req.validatedBody
  res.json(await publicSnapshot(req.scope,{...initial(),live:document},when ? Date.parse(when) : Date.now()))
}
