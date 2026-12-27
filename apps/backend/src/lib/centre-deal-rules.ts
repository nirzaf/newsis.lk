import type {
  CreatePromotionDTO, CreatePromotionRuleDTO, MedusaContainer, PromotionDTO, PromotionRuleDTO,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import type { Deal, Offer } from "../centre/types"

// Only the cart workflow supplies this root-level rule. Neither metadata nor a
// public coupon code alone can turn an unpublished campaign into a discount.
export const gate = "newsis_centre"
const product = "items.product.id"
const category = "items.product.categories.id"
const unlimited = 2147483647
const count = z.number().int().positive().max(1000000)
const amount = z.number().positive().max(100000000).multipleOf(0.01)
const ids = (prefix: string) => z.array(z.string().regex(new RegExp("^" + prefix + "_[a-zA-Z0-9_-]{1,100}$")))
  .max(100).transform(list => [...new Set(list)]).default([])
const date = z.iso.datetime({ offset: true }).optional()
export const dealBody = z.strictObject({
  name: z.string().trim().min(1).max(120),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{1,49}$/),
  kind: z.enum(["percentage", "fixed", "buyget", "shipping"]),
  value: amount.optional(), automatic: z.boolean(), flash: z.boolean().default(false),
  startsAt: date, endsAt: date,
  productIds: ids("prod"), categoryIds: ids("pcat"), buyProductIds: ids("prod"),
  buyQuantity: count.optional(), getQuantity: count.optional(),
  perOrder: z.boolean().optional(), minimum: amount.optional(), maxQuantity: count.optional(), purchaseLimit: count.optional(),
  limit: count.optional(), budget: amount.optional(),
  groupId: z.string().regex(/^cusgroup_[a-zA-Z0-9_-]{1,100}$/).optional(),
}).superRefine((d, ctx) => {
  const issue = (message: string) => ctx.addIssue({ code: "custom", message })
  if (d.flash && (!d.startsAt || !d.endsAt || d.kind === "shipping" || d.kind === "buyget" ||
    !(d.productIds.length || d.categoryIds.length))) issue("Flash sales need dates, a product or category and an item discount.")
  if (d.startsAt && d.endsAt && Date.parse(d.endsAt) <= Date.parse(d.startsAt)) issue("End must follow start.")
  if (d.kind !== "shipping" && (!d.value || (d.kind !== "fixed" && d.value > 100))) issue("Enter a valid discount.")
  if (d.kind === "shipping" && (d.maxQuantity || d.purchaseLimit || d.value)) issue("Shipping cannot have an item limit or value.")
  if (d.perOrder && (d.kind !== "fixed" || d.maxQuantity))
    issue("A fixed order discount is shared across all qualifying units.")
  if (d.purchaseLimit && d.maxQuantity && d.maxQuantity > d.purchaseLimit) issue("Discounted units exceed the purchase limit.")
  if (d.kind === "buyget") {
    if (!d.buyQuantity || !d.getQuantity || !d.buyProductIds.length || !(d.productIds.length || d.categoryIds.length))
      issue("Choose both the qualifying products and the reward, with quantities.")
    if ((d.maxQuantity && d.maxQuantity < (d.getQuantity ?? 1)) ||
        (d.purchaseLimit && d.purchaseLimit < (d.getQuantity ?? 1))) issue("The limit must cover the reward.")
  } else if (d.buyQuantity || d.getQuantity || d.buyProductIds.length) issue("Only Buy X Get Y has qualifying products.")
})
export type DealInput = z.infer<typeof dealBody>
export function invalid(message: string): never {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message)
}

export async function market(scope: MedusaContainer) {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const [stores, regions] = await Promise.all([
    query.graph({ entity: "store", fields: ["default_sales_channel_id"] }),
    query.graph({ entity: "region", fields: ["id", "countries.iso_2"], filters: { currency_code: "lkr" } }),
  ])
  const channel = stores.data[0]?.default_sales_channel_id
  const region = regions.data.find(r => r.countries?.some(c => c?.iso_2 === "lk"))?.id
  if (!channel || !region) invalid("Set up the Sri Lanka region and storefront sales channel first.")
  return { channel, region }
}

function rule(attribute: string, values: string[], operator: CreatePromotionRuleDTO["operator"] = "in") {
  return { attribute, operator, values }
}

export function nativeDeal(d: DealInput, actor: string, channel: string, region: string): CreatePromotionDTO {
  const shipping = d.kind === "shipping", bundle = d.kind === "buyget"
  const targets = [
    ...(d.productIds.length ? [rule(product, d.productIds)] : []),
    ...(d.categoryIds.length ? [rule(category, d.categoryIds)] : []),
  ]
  const rules = [rule(gate, [d.code]), rule("sales_channel_id", [channel]), rule("region.id", [region])]
  if (d.minimum) rules.push(rule("original_item_subtotal", [String(d.minimum)], "gte"))
  if (d.groupId) rules.push(rule("customer.groups.id", [d.groupId]))
  if (shipping) rules.push(...targets)
  return {
    code: d.code, type: bundle ? "buyget" : "standard", status: "active", is_automatic: d.automatic,
    limit: d.limit, metadata: { newsis_centre: true, created_by: actor, purchase_limit: d.purchaseLimit ?? null },
    campaign: {
      name: d.name, campaign_identifier: "newsis-" + d.code,
      starts_at: d.startsAt ? new Date(d.startsAt) : null, ends_at: d.endsAt ? new Date(d.endsAt) : null,
      ...(d.budget ? { budget: { type: "spend", limit: d.budget, currency_code: "lkr" } } : {}),
    },
    rules,
    application_method: {
      type: d.kind === "fixed" ? "fixed" : "percentage", value: shipping ? 100 : d.value,
      currency_code: "lkr", target_type: shipping ? "shipping_methods" : "items",
      allocation: d.perOrder ? "across" : bundle ? "each" : d.maxQuantity ? "once" : d.kind === "fixed" ? "each" : "across",
      max_quantity: d.perOrder ? undefined : d.maxQuantity ?? (bundle ? d.getQuantity : d.kind === "fixed" ? unlimited : undefined),
      target_rules: shipping ? [] : targets,
      ...(bundle ? { buy_rules: [rule(product, d.buyProductIds)], buy_rules_min_quantity: d.buyQuantity,
        apply_to_quantity: d.getQuantity } : {}),
    },
  }
}

// Validate references in the workflow even when called outside the dashboard.
export async function prepareDeal(scope: MedusaContainer, input: DealInput, actor: string) {
  const d = dealBody.parse(input)
  if (d.endsAt && Date.parse(d.endsAt) <= Date.now()) invalid("Choose a campaign end in the future.")
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const products = [...new Set([...d.productIds, ...d.buyProductIds])]
  const [{ channel, region }, existing, items, categories, groups] = await Promise.all([
    market(scope), scope.resolve(Modules.PROMOTION).listPromotions({ code: d.code }, { take: 1 }),
    products.length && query.graph({ entity: "product", fields: ["id", "discountable", "sales_channels.id", "categories.id"],
      filters: { id: products, status: "published" } }),
    d.categoryIds.length && query.graph({ entity: "product_category", fields: ["id"],
      filters: { id: d.categoryIds, is_active: true, is_internal: false } }),
    d.groupId && query.graph({ entity: "customer_group", fields: ["id"], filters: { id: d.groupId } }),
  ])
  if (existing.length) invalid("This code already exists. Link it or choose another.")
  if (items && (items.data.length !== products.length || items.data.some(p =>
    !p.sales_channels?.some(c => c?.id === channel) ||
    (d.productIds.includes(p.id) && (!p.discountable || (d.categoryIds.length &&
      !p.categories?.some(c => c && d.categoryIds.includes(c.id))))))))
    invalid("Check the products are published, discountable and in the selected categories and storefront.")
  if (categories && categories.data.length !== d.categoryIds.length) invalid("Select active public categories.")
  if (groups && !groups.data.length) invalid("Select a current customer group.")
  return nativeDeal(d, actor, channel, region)
}

export const relations = ["campaign", "campaign.budget", "rules", "rules.values", "application_method",
  "application_method.target_rules", "application_method.target_rules.values",
  "application_method.buy_rules", "application_method.buy_rules.values"]
export const managed = (p: PromotionDTO) => p.metadata?.newsis_centre === true || p.rules?.some(r => r.attribute === gate)
export const values = (r?: PromotionRuleDTO) => (r?.values ?? []).flatMap(v => v.value ? [v.value] : [])
export const targets = (p: PromotionDTO) => p.application_method?.target_type === "shipping_methods"
  ? (p.rules ?? []).filter(r => r.attribute === product || r.attribute === category)
  : p.application_method?.target_rules ?? []
export const targetIds = (p: PromotionDTO) => ({
  productIds: values(targets(p).find(r => r.attribute === product)),
  categoryIds: values(targets(p).find(r => r.attribute === category)),
})
export const purchaseLimit = (p: PromotionDTO) => Number(p.metadata?.purchase_limit || 0)
const instant = (date?: Date | string) => date ? new Date(date).getTime() : undefined
export function active(p: PromotionDTO, now: number) {
  const budget = p.campaign?.budget
  return p.status === "active" && !!p.code && !!p.application_method &&
    (!p.campaign_id || !!p.campaign) && (!managed(p) || (!!p.campaign &&
      p.rules?.some(r => r.attribute === gate && r.operator === "in" && values(r).join() === p.code))) &&
    (instant(p.campaign?.starts_at) ?? -Infinity) <= now && now < (instant(p.campaign?.ends_at) ?? Infinity) &&
    (p.limit == null || (p.used ?? 0) < p.limit) &&
    (!budget?.limit || !["usage", "spend"].includes(budget.type ?? "") || Number(budget.used ?? 0) < Number(budget.limit))
}
const same = (a: string[] = [], b: string[]) => a.length === b.length && b.every(id => a.includes(id))
export function linkError(p: PromotionDTO, offer: Offer, now: number) {
  const start = instant(offer.startsAt), end = instant(offer.endsAt)
  const from = instant(p.campaign?.starts_at), until = instant(p.campaign?.ends_at)
  const method = p.application_method
  if ((offer.flash && (!start || !end || !from || !until || !offer.productIds?.length && !offer.categoryIds?.length ||
    p.type !== "standard" || method?.target_type !== "items")) ||
    ((managed(p) || offer.flash) && (start !== from || end !== until)) ||
    (from != null && (start ?? -Infinity) < from) || (until != null && (end ?? Infinity) > until))
    return "Match the offer dates and item selection to its Medusa campaign."
  if (!active(p, Math.max(start ?? now, now)) || (method?.currency_code && method.currency_code !== "lkr") ||
    !["percentage", "fixed"].includes(method?.type ?? "") || !(Number(method?.value) > 0))
    return "Choose an active LKR promotion with remaining uses and budget."
  const ids = targetIds(p)
  if (!same(offer.productIds, ids.productIds) || !same(offer.categoryIds, ids.categoryIds) ||
    targets(p).some(r => ![product, category].includes(r.attribute ?? "") ||
      !(r.operator === "in" || (r.operator === "eq" && values(r).length === 1))))
    return "Match the offer’s products and categories to the promotion targets."
}

export function describe(p: PromotionDTO): Deal {
  const m = p.application_method
  const amount = Number(m?.value), bundle = p.type === "buyget", shipping = m?.target_type === "shipping_methods"
  const kind = bundle || shipping ? "other" : m?.type ?? "other"
  const rate = m?.type === "percentage" ? amount + "%" : "LKR " + amount.toLocaleString("en-US")
  const label = bundle ? "Buy " + m?.buy_rules_min_quantity + ", get " + m?.apply_to_quantity + " at " + rate + " off"
    : shipping ? (rate === "100%" ? "Free shipping" : rate + " off shipping")
    : m?.type === "fixed" && m.allocation === "across" ? "Up to " + rate + " off per order"
    : rate + " off" + (m?.type === "fixed" && m.allocation !== "across" && m.target_type === "items" ? " per item" : "")
  const details = [label]
  if (managed(p)) details.push("Cannot be combined")
  if (m?.max_quantity && m.max_quantity !== unlimited && !bundle)
    details.push("Up to " + m.max_quantity + (m.allocation === "each" ? " per variant" : " discounted per order"))
  if (purchaseLimit(p)) details.push("Purchase limit " + purchaseLimit(p))
  if (m?.line_item_min_quantity) details.push("Minimum " + m.line_item_min_quantity + " per line")
  for (const r of p.rules ?? []) {
    if (r.attribute === "original_item_subtotal" && r.operator === "gte") details.push("Minimum subtotal LKR " + values(r)[0])
    else if (r.attribute === "customer.groups.id") details.push("Selected customers")
    else if (r.attribute !== gate && !(managed(p) && ["sales_channel_id", "region.id", product, category].includes(r.attribute ?? "")))
      details.push("Eligibility rules apply")
  }
  if (p.limit || p.campaign?.budget?.limit) details.push("Subject to availability")
  return { code: p.code ?? "", automatic: !!p.is_automatic, kind,
    ...(kind === "other" ? {} : { value: amount }), label: [...new Set(details)].join(" · ") }
}
