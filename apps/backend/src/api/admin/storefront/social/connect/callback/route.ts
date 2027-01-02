import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { access } from "../../../../../../lib/centre"
import {
  exchangeCode, listPages, oauthConfig, storePendingPages, verifyState,
} from "../../../../../../lib/social-connection"

// Facebook redirects the manager's browser here after approval. The admin
// session cookie authenticates the request; signed state prevents CSRF.
// Always lands back on the Social Posting tab with a plain result flag.
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const back = (result: string) => res.redirect(`/app/storefront?area=social&social=${result}`)
  try {
    const { actor } = await access(req, "publish")
    const config = oauthConfig()
    const code = typeof req.query.code === "string" ? req.query.code : ""
    const state = typeof req.query.state === "string" ? req.query.state : ""
    if (!config.tokenKey || !code || !verifyState(config.tokenKey, state, actor))
      return back("error")
    const { userToken, expiresAt } = await exchangeCode(config, code)
    const pages = await listPages(config, userToken)
    const result = await storePendingPages(req.scope, actor, config, userToken, expiresAt, pages)
    return back(result.pending ? "pick-page" : "connected")
  } catch (error) {
    console.warn("Facebook connect failed", error instanceof Error ? error.message : "unknown error")
    return back("error")
  }
}
