import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { access } from "../../../../../lib/centre"
import { mediaDeleteQuery, mediaQuery, type MediaEditBody } from "../../../../../lib/centre-media"
import { mediaWorkflow } from "../../../../../lib/centre-media-library"

export async function POST(req: AuthenticatedMedusaRequest<MediaEditBody>, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const { actor } = await access(req, "edit")
  const { result } = await mediaWorkflow(req.scope).run({
    input: { action: "edit", id: req.params.id, actor, details: req.validatedBody },
  })
  res.json({ asset: result })
}

export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const { actor } = await access(req, "publish")
  const { revision } = mediaQuery(mediaDeleteQuery, req.query)
  await mediaWorkflow(req.scope).run({ input: { action: "delete", id: req.params.id, revision, actor } })
  res.json({ id: req.params.id, deleted: true })
}
