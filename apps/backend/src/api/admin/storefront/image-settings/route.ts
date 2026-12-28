import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { access } from "../../../../lib/centre"
import { readImageSettings, updateImageSettings, type ImageSettings } from "../../../../lib/image-settings"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const { role } = await access(req, "view")
  res.json({ ...await readImageSettings(req.scope), canManage: role === "admin" })
}

export async function POST(req: AuthenticatedMedusaRequest<ImageSettings>, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const { actor } = await access(req, "admin")
  const { result } = await updateImageSettings(req.scope).run({ input: { actor, settings: req.validatedBody } })
  res.json({ ...result, canManage: true })
}
