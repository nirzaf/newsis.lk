import type { Announcement, Location, Offer } from "@/lib/centre/types"
import { localLink } from "@/lib/centre/snapshot"

export function pageLocation(path: string): Location | undefined {
  const page = path.split("/")[2]
  switch (page) {
    case "products": return "product"
    case "categories": return "category"
    case "collections":
    case "search":
    case "store": return "store"
    case "offers":
    case "cart":
    case "checkout": return page
    case "":
    case undefined: return "home"
  }
}

export type Placement = {
  location: Location
  flash?: boolean
  productId?: string
  categoryIds?: string[]
}

export function placedOffers(offers: Offer[], { location, flash, productId, categoryIds }: Placement) {
  return offers.filter(offer => {
    if (!(offer.locations ?? ["offers"]).includes(location)) return false
    if (flash !== undefined && !!offer.flash !== flash) return false
    if (offer.promotionId && !offer.deal) return false
    if (offer.flash && (!offer.endsAt || !offer.deal)) return false
    const categoryMatch = offer.categoryIds?.some(id => categoryIds?.includes(id))
    if (location === "category" && offer.categoryIds?.length && !categoryMatch) return false
    if (location === "product" && productId) {
      if (offer.deal?.prices?.length) return offer.deal.prices.some(p => p.productId === productId)
      if (offer.productIds?.length && !offer.productIds.includes(productId)) return false
      if (offer.categoryIds?.length && !categoryMatch) return false
    }
    return true
  }).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || Number(!!b.featured) - Number(!!a.featured))
}

export function destination(offer: Offer, root: string) {
  const href = localLink(offer.href)
  if (href) return href
  const items = offer.deal?.prices
  if (items?.length === 1 && items[0].handle) return root + "/products/" + encodeURIComponent(items[0].handle)
  return root + "/store"
}

export function notices(announcements: Announcement[], offers: Offer[], page: Location | undefined, customer?: boolean) {
  const targeted = announcements.filter(item => {
    if (item.audience === "customer" && customer !== true || item.audience === "guest" && customer !== false) return false
    return !item.locations?.length || item.locations.includes("header") || !!page && item.locations.includes(page)
  })
  const promotions: Announcement[] = placedOffers(offers, { location: "header" }).map(offer => ({
    ...offer,
    id: "offer:" + offer.id,
    kind: "promotion",
    style: offer.flash ? "countdown" : "rotate",
    description: offer.deal?.label || offer.description,
    coupon: offer.deal?.automatic ? undefined : offer.deal?.code,
    href: destination(offer, "/lk"),
  }))
  const rank = (item: Announcement) => item.kind === "urgent" ? 3 :
    item.kind === "important" || item.style === "alert" ? 2 : item.kind === "warning" ? 1 : 0
  return [...targeted, ...promotions].sort((a, b) => rank(b) - rank(a) || (b.priority ?? 0) - (a.priority ?? 0))
}

export type Dismissals = Record<string, { until: number; content: string }>

export function isDismissed(item: Announcement, saved: Dismissals, now: number) {
  const previous = saved[item.id]
  return !!previous && previous.until > now && previous.content === JSON.stringify(item)
}

export function countdown(milliseconds: number) {
  const seconds = Math.ceil(Math.max(milliseconds, 0) / 1000)
  const days = Math.floor(seconds / 86400)
  return (days ? days + "d " : "") + [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, "0")).join(":")
}
