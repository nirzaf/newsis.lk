import { validateAndTransformBody, validateAndTransformQuery, type MiddlewareRoute } from "@medusajs/framework/http"
import type { MedusaContainer, PromotionDTO } from "@medusajs/framework/types"
import { calculateAdjustmentAmountFromPromotion, ContainerRegistrationKeys, getVariantAvailability,
  MathBN, Modules, QueryContext } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import type { Deal, Offer } from "../centre/types"
import { active, dealBody, describe, gate, invalid, linkError, managed, market, relations, targetIds, values } from "./centre-deal-rules"

export const dealQuery = z.strictObject({
  q: z.string().trim().max(50).optional(), id: z.string().regex(/^promo_[a-zA-Z0-9_-]{1,100}$/).optional(),
})
export type DealQuery = z.infer<typeof dealQuery>
const matcher = "/admin/storefront/deals"
export const dealRoutes: MiddlewareRoute[] = [
  { matcher, method: "GET", middlewares: [validateAndTransformQuery(dealQuery, { defaults: [], isList: true })] },
  { matcher, method: "POST", middlewares: [validateAndTransformBody(dealBody)] },
]

export function dealOption(p: PromotionDTO) {
  const iso = (date?: Date) => date ? new Date(date).toISOString() : undefined
  return { id: p.id, ...describe(p), ...targetIds(p), managed: !!managed(p), status: p.status,
    campaign: p.campaign?.name, startsAt: iso(p.campaign?.starts_at), endsAt: iso(p.campaign?.ends_at) }
}
export type DealOption = ReturnType<typeof dealOption>

type Price = NonNullable<Deal["prices"]>[number]
type Product = {
  id: string; handle: string; title: string; thumbnail?: string | null; discountable: boolean
  categories?: { id: string }[]; sales_channels?: { id: string }[]
  variants?: {
    id: string; manage_inventory: boolean; allow_backorder: boolean
    calculated_price?: { calculated_amount?: number; currency_code?: string; is_calculated_price_tax_inclusive?: boolean }
  }[]
}

function predictable(p: PromotionDTO) {
  const m = p.application_method, budget = p.campaign?.budget
  return p.type === "standard" && m?.target_type === "items" &&
    !(m.type === "fixed" && m.allocation === "across") && (m.line_item_min_quantity ?? 1) === 1 &&
    (!budget || budget.type === "usage" || budget.type === "spend") &&
    (p.rules ?? []).every(r => [gate, "sales_channel_id", "region.id", "currency_code"].includes(r.attribute ?? "") &&
      (r.operator === "eq" || r.operator === "in"))
}

// Only quote an unambiguous, eligible single unit. Orders, bundles, group
// prices, thresholds and other context-dependent rules get descriptive copy.
function quote(p: PromotionDTO, row: Product, availability: Record<string, { availability: number | null }>): Price | undefined {
  const { productIds, categoryIds } = targetIds(p)
  if (!row.discountable || !row.handle || !row.variants?.length ||
    (productIds.length && !productIds.includes(row.id)) ||
    (categoryIds.length && !row.categories?.some(c => categoryIds.includes(c.id)))) return
  const original = Number(row.variants[0].calculated_price?.calculated_amount)
  if (!Number.isFinite(original) || original <= 0 || row.variants.some(v =>
    v.calculated_price?.currency_code !== "lkr" || Number(v.calculated_price.calculated_amount) !== original ||
    (p.application_method?.type === "fixed" && !!p.is_tax_inclusive !== !!v.calculated_price.is_calculated_price_tax_inclusive))) return
  const available = row.variants.filter(v => !v.manage_inventory || v.allow_backorder || Number(availability[v.id]?.availability) > 0)
  if (!available.length) return
  const single = row.variants.length === 1 ? available[0] : undefined
  const stock = single?.manage_inventory && !single.allow_backorder ? availability[single.id]?.availability : undefined
  const m = p.application_method!
  const saving = calculateAdjustmentAmountFromPromotion({ quantity: 1, subtotal: original, original_total: original },
    { ...m, allocation: m.allocation === "once" ? "each" : m.allocation, applied_value: 0, is_tax_inclusive: !!p.is_tax_inclusive }, original)
  const budget = p.campaign?.budget
  if (budget?.type === "spend" && budget.limit && MathBN.gt(MathBN.add(budget.used ?? 0, saving), budget.limit)) return
  const price = Number(MathBN.sub(original, saving))
  if (!Number.isFinite(price) || price < 0 || price >= original) return
  return { productId: row.id, title: row.title, handle: row.handle, original, price,
    ...(row.thumbnail ? { thumbnail: row.thumbnail } : {}), ...(stock != null && Number.isSafeInteger(stock) ? { stock } : {}) }
}

async function addPrices(scope: MedusaContainer, entries: { offer: Offer; promotion: PromotionDTO }[]) {
  const eligible = entries.filter(({ offer, promotion }) =>
    (offer.productIds?.length || offer.categoryIds?.length) && predictable(promotion))
  if (!eligible.length) return
  const { channel, region } = await market(scope)
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const ids = [...new Set(eligible.flatMap(({ offer }) => offer.productIds ?? []))]
  const categories = [...new Set(eligible.flatMap(({ offer }) => offer.productIds?.length ? [] : offer.categoryIds ?? []))]
  const fetchProducts = async (filters: object) => {
    const result = await query.graph({
      entity: "product", fields: ["id", "handle", "title", "thumbnail", "discountable", "categories.id",
        "sales_channels.id", "variants.id", "variants.manage_inventory", "variants.allow_backorder", "variants.calculated_price.*"],
      filters: { ...filters, status: "published", discountable: true },
      pagination: { take: 120, order: { id: "ASC" } },
      context: { variants: { calculated_price: QueryContext({ region_id: region, currency_code: "lkr", quantity: 1 }) } },
    })
    return result.data as Product[]
  }
  const batches = await Promise.all([
    ids.length ? fetchProducts({ id: ids }) : [],
    categories.length ? fetchProducts({ categories: { id: categories } }) : [],
  ])
  const products = [...new Map(batches.flat().filter(p => p.sales_channels?.some(c => c.id === channel)).map(p => [p.id, p])).values()]
  const variantIds = products.flatMap(p => (p.variants ?? []).filter(v => v.manage_inventory).map(v => v.id))
  const stock = variantIds.length ? await getVariantAvailability(query, { variant_ids: variantIds, sales_channel_id: channel }) : {}
  const context: Record<string, string> = { sales_channel_id: channel, "region.id": region, currency_code: "lkr" }
  for (const { offer, promotion } of eligible) {
    if (promotion.rules?.some(r => r.attribute !== gate && !values(r).includes(context[r.attribute!]))) continue
    const prices = products.flatMap(row => quote(promotion, row, stock) ?? []).slice(0, 20)
    if (prices.length) offer.deal!.prices = prices
  }
}

export async function enrichOffers(scope: MedusaContainer, offers: Offer[], now: number, strict: boolean): Promise<Offer[]> {
  const ids = [...new Set(offers.flatMap(o => o.promotionId && o.enabled && !o.archived ? [o.promotionId] : []))]
  const promotions = ids.length ? await scope.resolve(Modules.PROMOTION)
    .listPromotions({ id: ids }, { relations, take: ids.length }) : []
  const byId = new Map(promotions.map(p => [p.id, p]))
  const prices: { offer: Offer; promotion: PromotionDTO }[] = []
  const result: Offer[] = []
  for (const { deal: _discard, ...offer } of offers) {
    if (offer.archived || !offer.enabled || (offer.endsAt && Date.parse(offer.endsAt) <= now) ||
      (!strict && offer.startsAt && Date.parse(offer.startsAt) > now)) continue
    if (!offer.promotionId && !offer.flash) { result.push(offer); continue }
    const promotion = byId.get(offer.promotionId ?? "")
    const error = promotion ? linkError(promotion, offer, now) : "Link an existing promotion."
    if (error || !promotion) {
      if (strict) invalid(offer.name + " — " + error)
      continue
    }
    if (!strict && !active(promotion, now)) continue
    const linked = { ...offer, deal: describe(promotion) }
    prices.push({ offer: linked, promotion })
    result.push(linked)
  }
  await addPrices(scope, prices)
  return result
}
