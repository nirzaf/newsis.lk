import type { QueryClient } from "@tanstack/react-query"
import { shelfQuery, visible } from "@/components/centre-home/model"
import type { Document } from "@/lib/centre/types"
import { collectionOptions } from "@/lib/hooks/use-collections"
import { productsInfiniteQueryOptions } from "@/lib/hooks/use-products"

/** Mirror Home's server-visible blocks. The same keys let TanStack coalesce repeated shelves. */
export async function prefetchHome(client: QueryClient, document: Document, regionId: string) {
  const sections = visible(document.sections, false)
  const seasonal = document.seasonalEnabled && document.seasonals.find(item => item.productIds?.length)
  const tasks: Promise<void>[] = []

  for (const section of sections) {
    const { kind, productIds, categoryIds, limit } = section
    if (kind === "collections" && !productIds?.length && !categoryIds?.length) {
      tasks.push(client.prefetchQuery(collectionOptions({
        fields: "id,title,handle", queryParams: { limit: limit ?? 8 },
      })))
    } else if (kind === "new" || kind === "favourites" ||
      (productIds?.length && ["featured", "bestsellers", "collections"].includes(kind))) {
      const selected = kind === "favourites" && !productIds?.length && !categoryIds?.length && seasonal
        ? { ...section, productIds: seasonal.productIds } : section
      tasks.push(client.prefetchInfiniteQuery(productsInfiniteQueryOptions(shelfQuery(selected, regionId))))
    }
  }

  // Hero and editorial links need only their first product's handle, not a price or a variant list.
  const targets = [...visible(document.heroes, false), ...sections.filter(item =>
    ["image", "tips", "video", "testimonials", "gallery"].includes(item.kind))]
  const ids = Array.from(new Set(targets.flatMap(item => item.href ? [] : item.productIds?.slice(0, 1) ?? [])))
  if (ids.length) tasks.push(client.prefetchInfiniteQuery(productsInfiniteQueryOptions({
    region_id: regionId, query_params: { id: ids, limit: ids.length, fields: "id,handle" },
  })))
  await Promise.all(tasks)
}
