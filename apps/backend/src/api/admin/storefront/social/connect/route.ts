import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { access } from "../../../../../lib/centre"
import {
  connectUrl, disconnect, finalizeConnection, oauthConfig, oauthReady, signState,
} from "../../../../../lib/social-connection"

// GET: start the one-click flow. Returns the Facebook dialog URL for the
// admin to open; state is signed and bound to this admin actor.
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { actor } = await access(req, "publish")
  res.setHeader("Cache-Control", "private, no-store")
  const config = oauthConfig()
  if (!oauthReady(config)) {
    res.status(503).json({ error: "Facebook connection is not set up on the server yet. " +
      "A developer must set NEWSIS_META_APP_ID and NEWSIS_META_APP_SECRET once (see docs/social-posting.md)." })
    return
  }
  res.json({ url: connectUrl(config, signState(config.tokenKey!, actor)) })
}

// POST { pageId } picks a Page when the account manages several.
// DELETE disconnects and deletes the stored tokens.
export async function POST(req: AuthenticatedMedusaRequest<{ pageId?: string }>, res: MedusaResponse) {
  const { actor } = await access(req, "publish")
  res.setHeader("Cache-Control", "private, no-store")
  const pageId = (req.body as { pageId?: string })?.pageId
  if (!pageId) { res.status(400).json({ error: "Choose a Facebook Page." }); return }
  await finalizeConnection(req.scope, actor, oauthConfig(), pageId)
  res.json({ ok: true })
}

export async function DELETE(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await access(req, "publish")
  res.setHeader("Cache-Control", "private, no-store")
  await disconnect(req.scope)
  res.json({ ok: true })
}
