import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { acknowledge, acknowledgement, claim } from "../../../lib/catalogue-queue"
import { catalogueAccess } from "../../../lib/catalogue-access"

// No browser, forwarded request or staff token can claim a job.
async function privateWorker(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.setHeader("Cache-Control", "private, no-store")
  const auth = req.auth_context
  const deny = () => new MedusaError(MedusaError.Types.FORBIDDEN, "Private catalogue worker required.")
  if (req.get("host") !== "medusa-app-1:9000" || req.get("x-forwarded-proto") || auth?.actor_type !== "api-key") throw deny()
  const key = await req.scope.resolve(Modules.API_KEY).retrieveApiKey(auth.actor_id)
  if (key.type !== "secret" || key.title !== "ERPNext catalog sync" || key.revoked_at) throw deny()
}

export async function POST(req:AuthenticatedMedusaRequest,res:MedusaResponse) {
  await privateWorker(req,res)
  if ((req.body as {action?:string})?.action === "claim") {
    res.json({ job: await claim(actor => catalogueAccess(req.scope,actor)) })
    return
  }
  const input = acknowledgement.safeParse(req.body)
  if (!input.success) throw new MedusaError(MedusaError.Types.INVALID_DATA,"Invalid catalogue acknowledgement.")
  await acknowledge(input.data)
  res.json({ received:true })
}
