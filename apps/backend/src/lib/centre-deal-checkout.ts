import type { BigNumberInput, ComputeActionContext, ComputeActions, MedusaContainer, PromotionDTO } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MathBN, MedusaError, Modules, PromotionActions } from "@medusajs/framework/utils"
import { published } from "../centre/schedule"
import { readVersion } from "./centre"
import { gate, linkError, managed, purchaseLimit, relations, targetIds } from "./centre-deal-rules"

type Cart = ComputeActionContext & { id: string; completed_at?: Date }
type Adjustment = { line: string; code: string; amount: BigNumberInput; promotionId?: string }
function adjustments(cart: Cart): Adjustment[] {
  return [...(cart.items ?? []), ...(cart.shipping_methods ?? [])].flatMap(line =>
    (line.adjustments ?? []).map(a => ({ line: line.id, code: a.code,
      amount: a.amount as BigNumberInput, promotionId: a.promotion_id as string | undefined })))
}

function added(a: ComputeActions) {
  return a.action === "addItemAdjustment" || a.action === "addShippingMethodAdjustment"
}

export function withinPurchaseLimit(p: PromotionDTO, cart: Cart) {
  const max = purchaseLimit(p)
  if (!max) return true
  const { productIds, categoryIds } = targetIds(p)
  // Count every eligible line, including duplicate variants split by metadata.
  let total = 0
  for (const line of cart.items ?? []) {
    if (productIds.length && !productIds.includes(line.product?.id ?? "")) continue
    if (categoryIds.length && !line.product?.categories?.some(c => categoryIds.includes(c.id))) continue
    const units = Number(line.quantity)
    if (!Number.isSafeInteger(units) || units < 1) return false
    total += units
  }
  return total > 0 && total <= max
}

export async function dealContext(scope: MedusaContainer, cart: Cart, action: PromotionActions, codes: string[]) {
  if (cart.currency_code !== "lkr" || !cart.items?.length) return {}
  const version = await readVersion(scope).catch(() => undefined)
  if (!version) return {}
  const now = Date.now()
  const offers = published(version, now).document.offers.filter(o => o.promotionId)
  if (!offers.length) return {}
  const service = scope.resolve(Modules.PROMOTION)
  const ids = [...new Set(offers.map(o => o.promotionId!))]
  const promos = await service.listPromotions({ id: ids }, { relations, take: ids.length })
  const wanted = new Set(action === PromotionActions.REPLACE ? [] : adjustments(cart).map(a => a.code).filter(Boolean))
  for (const code of codes) {
    if (action === PromotionActions.REMOVE) wanted.delete(code)
    else wanted.add(code)
  }
  const candidates = offers.flatMap(offer => {
    const p = promos.find(row => row.id === offer.promotionId)
    return p && managed(p) && p.code && (p.is_automatic || wanted.has(p.code)) &&
      !linkError(p, offer, now) && withinPurchaseLimit(p, cart) ? [p] : []
  })
  if (!candidates.length) return {}
  // Ordinary Medusa promotions take precedence. For Centre offers an explicit
  // coupon wins over automatic rules, then the published display priority.
  const other = await service.computeActions([...wanted], cart)
  if (other.some(added)) return {}
  candidates.sort((a, b) => Number(!!a.is_automatic) - Number(!!b.is_automatic))
  for (const p of candidates) {
    const context = { [gate]: p.code! }
    const actions = await service.computeActions([p.code!], { ...cart, ...context }, { prevent_auto_promotions: true })
    if (actions.some(added)) return context
  }
  return {}
}

function stale(): never {
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "A discount has changed or expired. Update your cart and review the total.")
}

// Called by the single NEWSIS completeCartWorkflow.validate handler under
// Medusa's cart lock. Never mutate this snapshot or its payment collection.
export async function validateCentreDeals(scope: MedusaContainer, cart: Cart) {
  if (cart.completed_at || cart.currency_code !== "lkr") return
  const lines = adjustments(cart)
  const codes = [...new Set(lines.map(a => a.code).filter(Boolean))]
  if (!codes.length) return
  const service = scope.resolve(Modules.PROMOTION)
  const promotions = await service.listPromotions({ code: codes }, { relations, take: codes.length })
  if (lines.some(a => a.promotionId && !promotions.some(p => p.code === a.code && p.id === a.promotionId))) stale()
  const deals = promotions.filter(managed)
  // Native registerUsage rechecks campaign expiry and serializes budgets for
  // every promotion. Only Centre-managed discounts need the publication gate.
  if (!deals.length) return
  const promotion = deals[0]
  if (deals.length !== 1 || lines.some(a => a.code !== promotion.code || a.promotionId !== promotion.id)) stale()
  const [version, hydrated] = await Promise.all([
    readVersion(scope).catch(stale),
    // The completion snapshot has no product categories or customer groups.
    scope.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "cart", filters: { id: cart.id },
      fields: ["id", "currency_code", "sales_channel_id", "region.id", "original_item_subtotal",
        "items.*", "items.product.id", "items.product.categories.id", "items.tax_lines.*",
        "items.adjustments.*", "shipping_methods.*", "shipping_methods.adjustments.*",
        "shipping_methods.tax_lines.*", "customer.id", "customer.groups.id"],
    }),
  ])
  const current = hydrated.data[0] as unknown as Cart
  if (!current || !withinPurchaseLimit(promotion, current)) stale()
  const expected = (await service.computeActions(codes, { ...current, [gate]: promotion.code },
    { prevent_auto_promotions: true })).filter(added)
  const now = Date.now()
  if (!published(version, now).document.offers.some(o => o.promotionId === promotion.id && !linkError(promotion, o, now)) ||
    !expected.length || expected.length !== lines.length) stale()
  for (const action of expected) {
    const line = action.action === "addItemAdjustment" ? action.item_id : action.shipping_method_id
    const index = lines.findIndex(a => a.line === line && a.code === action.code && MathBN.eq(a.amount, action.amount))
    if (index < 0) stale()
    lines.splice(index, 1)
  }
}
