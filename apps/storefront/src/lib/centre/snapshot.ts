import type { CSSProperties } from "react"
import { defaultDocument, originalTokens, type Snapshot, type Theme, type Token } from "@/lib/centre/types"

export const fallback = (now: number): Snapshot => ({ now, revision: -1, document: defaultDocument() })

const collections = ["heroes", "offers", "announcements", "themes", "seasonals", "sections"] as const

/** The Store and authenticated preview endpoints validate content. Reject incomplete responses here too. */
export function isSnapshot(value: unknown): value is Snapshot {
  const entry = value as Snapshot | null
  const doc = entry?.document
  return !!entry && Number.isSafeInteger(entry.now) && entry.now > 0 && Number.isSafeInteger(entry.revision)
    && (entry.next == null || Number.isSafeInteger(entry.next) && entry.next > entry.now)
    && typeof doc?.seasonalEnabled === "boolean"
    && collections.every(key => Array.isArray(doc[key]) && doc[key].every(item =>
      typeof item?.id === "string" && typeof item.name === "string" && item.enabled === true && !item.archived
      && (!item.startsAt || Date.parse(item.startsAt) <= entry.now)
      && (!item.endsAt || Date.parse(item.endsAt) > entry.now)))
    && [...doc.heroes, ...doc.offers, ...doc.announcements, ...doc.sections].every(item =>
      typeof item.title === "string" && [item.subtitle, item.description, item.badge, item.cta, item.href, item.alt]
        .every(value => value == null || typeof value === "string")
      && (!item.categoryIds || Array.isArray(item.categoryIds)) && (!item.productIds || Array.isArray(item.productIds)))
    && doc.offers.every(item => (!item.deal || typeof item.deal.label === "string" && typeof item.deal.code === "string")
      && (!item.deal?.prices || Array.isArray(item.deal.prices) && item.deal.prices.every(row =>
        typeof row?.title === "string" && typeof row.handle === "string" && typeof row.productId === "string"))
      && (item.popup === undefined || typeof item.popup === "boolean")
      && (!item.terms || typeof item.terms === "string")
      && (!item.locations || Array.isArray(item.locations)))
    && doc.announcements.every(item => (!item.locations || Array.isArray(item.locations))
      && (!item.icon || typeof item.icon === "string") && (!item.coupon || typeof item.coupon === "string"))
}

export function nextBoundary(snapshot: Snapshot) {
  let next = snapshot.next ?? Infinity
  for (const key of collections) {
    for (const entry of snapshot.document[key]) {
      if (entry.endsAt) next = Math.min(next, Date.parse(entry.endsAt))
    }
  }
  return next
}

export function previewSnapshot(event: MessageEvent, parent: Window, origin: string) {
  if (event.source === parent && event.origin === origin && event.data?.type === "newsis-preview"
      && isSnapshot(event.data.snapshot)) return event.data.snapshot as Snapshot
}

export function localLink(href?: string) {
  if (!href || !/^\/lk(?:\/|[?#]|$)/.test(href) || /[\s<>]/.test(href)) return
  try {
    const path = decodeURIComponent(href)
    if (/\\|\/\/|(?:^|\/)\.\.?(?:\/|[?#]|$)/.test(path) || [...path].some(c => c.charCodeAt(0) < 32)) return
    if (/^\/lk(?:\/|$)/.test(new URL(href, "https://newsis.lk").pathname)) return href
  } catch { /* Malformed URL escape. */ }
}

export function mediaLink(url?: string) {
  if (typeof url !== "string" || url.includes("..") || !/\.(jpe?g|png|webp|avif|mp4|webm)$/i.test(url)) return
  if (/^\/assets\/(?:[\w./-]|%20)+$/.test(url)) return url
  if (/^(\/(hero|images)\/|https:\/\/api\.newsis\.lk\/static\/)[\w./-]+$/.test(url)) return url
  if (import.meta.env.DEV && /^http:\/\/(localhost|127\.0\.0\.1):9000\/static\/[\w./-]+$/.test(url)) return url
}

export const colour = (value?: string) => value && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined

const aliases: Partial<Record<Token, string>> = {
  primary: "plum", secondary: "berry", text: "ink", surface: "soft", border: "line", mist: "mist",
}

/** Only fixed token names, six-digit colours, bounded pixels and preset fonts reach the DOM. */
export function themeStyle(theme?: Theme): CSSProperties | undefined {
  if (!theme) return
  const style: Record<string, string> = {}
  for (const token of Object.keys(originalTokens) as Token[]) {
    const value = colour(theme.tokens?.[token])
    if (!value) continue
    style["--centre-" + token] = value
    if (aliases[token]) style["--" + aliases[token]] = value
  }
  for (const key of ["buttonRadius", "cardRadius", "sectionGap", "bannerGap"] as const) {
    const value = theme[key]
    if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 200) style["--centre-" + key] = value + "px"
  }
  if (theme.font === "system" || theme.font === "serif") {
    style["--font-sans"] = style["--font-display"] = style["--centre-font"] =
      theme.font === "system" ? "system-ui, sans-serif" : "Georgia, serif"
  }
  return style as CSSProperties
}
