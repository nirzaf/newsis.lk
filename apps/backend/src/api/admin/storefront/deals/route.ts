import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { access } from "../../../../lib/centre"
import { dealOption, type DealQuery } from "../../../../lib/centre-deals"
import { relations, type DealInput } from "../../../../lib/centre-deal-rules"
import { createCentreDeal } from "../../../../workflows/centre-deal-create"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await access(req, "view")
  res.setHeader("Cache-Control", "private, no-store")
  const { q, id } = req.validatedQuery as DealQuery
  const promotions = await req.scope.resolve(Modules.PROMOTION).listPromotions(
    id ? { id } : { status: ["active"], ...(q ? { q } : {}) },
    { relations, take: 50, order: { code: "ASC" } }
  )
  res.json({ deals: promotions.map(dealOption) })
}

export async function POST(req: AuthenticatedMedusaRequest<DealInput>, res: MedusaResponse) {
  const { actor } = await access(req, "publish")
  res.setHeader("Cache-Control", "private, no-store")
  const { result } = await createCentreDeal(req.scope).run({ input: { actor, deal: req.validatedBody } })
  res.status(201).json({ deal: dealOption(result[0]) })
}
