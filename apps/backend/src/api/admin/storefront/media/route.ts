import { createHash } from "node:crypto"
import { getImageOptions } from "../../../../lib/image-settings"
import { withImageSlot } from "../../../../lib/image-slots"
import { open } from "node:fs/promises"
import { join } from "node:path"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { access } from "../../../../lib/centre"
import { mediaListQuery, mediaQuery, mediaUploadQuery } from "../../../../lib/centre-media"
import { listMedia, mediaWorkflow } from "../../../../lib/centre-media-library"
import { invalid, uploadLimit, withMediaDirectory } from "../../../../lib/centre-media-processing"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const { role } = await access(req, "view")
  const result = await listMedia(req.scope, mediaQuery(mediaListQuery, req.query))
  res.json({ ...result, canDelete: role === "admin" || role === "manager" })
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const { actor } = await access(req, "edit")
  const { name, requestId } = mediaQuery(mediaUploadQuery, req.query)
  const mime = req.get("content-type") ?? ""
  const limit = uploadLimit(name, mime, await getImageOptions(req.scope))
  const declared = Number(req.get("content-length"))
  if (declared > limit) invalid("The file exceeds the upload size limit.")

  // One raw file per request. Stream to a private directory, never into the
  // public volume, audit body, or workflow payload. Enforce the limit even on chunked requests.
  const asset = await withImageSlot(() => withMediaDirectory(async directory => {
    const digest = createHash("sha256").update(JSON.stringify([name, mime]))
    const file = await open(join(directory, "source"), "wx", 0o600)
    let size = 0
    try {
      for await (const chunk of req) {
        size += chunk.length
        if (size > limit) invalid("The file exceeds the upload size limit.")
        digest.update(chunk)
        await file.writeFile(chunk)
      }
    } finally {
      await file.close()
    }
    if (!size || (Number.isFinite(declared) && declared !== size)) invalid("The upload is incomplete.")
    const { result } = await mediaWorkflow(req.scope).run({
      input: { action: "upload", directory, name, mime, actor, requestId, digest: digest.digest("hex") },
    })
    return result
  }))
  res.status(201).json({ asset })
}
