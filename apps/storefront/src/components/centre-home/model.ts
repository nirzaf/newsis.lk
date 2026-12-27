import { useCallback, useSyncExternalStore } from "react"
import type { Content, Hero, Section } from "@/lib/centre/types"
import { localLink, mediaLink } from "@/lib/centre/snapshot"
import { homeProductsQuery } from "@/lib/hooks/use-products"

export const mobileQuery = "(max-width: 760px)"

export function useMedia(query: string) {
  const subscribe = useCallback((notify: () => void) => {
    const media = window.matchMedia(query)
    media.addEventListener("change", notify)
    return () => media.removeEventListener("change", notify)
  }, [query])
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => null)
}

// The snapshot has already been filtered and ordered at the server's publication
// time (or the preview time). The shopper's clock must never override it.
export function visible<T extends Content>(items: T[], mobile: boolean) {
  return items.filter(item => item.enabled && !item.archived && (!mobile || item.mobile !== false))
}

export function videoSource(hero: Hero, mobile: boolean) {
  if (!mobile) return mediaLink(hero.video)
  if (hero.mobilePlayback === false) return
  return mediaLink(hero.mobileVideo) || (!hero.mobileImage || hero.mobilePlayback ? mediaLink(hero.video) : undefined)
}

export function swipe(x: number, y: number) {
  return Math.abs(x) > Math.max(45, Math.abs(y)) ? Math.sign(x) : 0
}

// Keep only storefront destinations, including links in an unsaved preview.
export function destination(href: string | undefined, root: string) {
  const path = localLink(href)
  if (!path) return
  const parsed = new URL(path, "https://newsis.lk")
  if (parsed.pathname !== "/lk" && !parsed.pathname.startsWith("/lk/")) return
  return root + path.slice(3)
}

export function selected<T extends { id: string }>(items: T[], ids?: string[], limit?: number) {
  if (!ids?.length) return items.slice(0, limit)
  const byId = new Map(items.map(item => [item.id, item]))
  return Array.from(new Set(ids)).flatMap(id => byId.get(id) ?? []).slice(0, limit)
}

export function shelfQuery(section: Section, regionId?: string) {
  const query = homeProductsQuery(regionId)
  const { productIds, categoryIds, kind, limit } = section
  return {
    ...query,
    query_params: {
      ...query.query_params,
      // Fetch the selection before limiting it. Medusa doesn't return IDs in
      // the order chosen by the editor.
      limit: productIds?.length || limit || query.query_params?.limit,
      ...(productIds?.length && { id: productIds }),
      ...(categoryIds?.length && { category_id: categoryIds }),
      ...(kind === "new" && { order: "-created_at" }),
    },
  }
}
