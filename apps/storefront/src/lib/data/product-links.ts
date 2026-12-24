import { listCatalogIndex } from "@/lib/data/catalog"
import { getRegion } from "@/lib/data/regions"

export type ProductLink = { handle: string; title: string }

/** Editorial pages name products by handle. Keep the page working and drop links to products that are gone. */
export async function findProductLinks(countryCode: string, handles: string[]): Promise<ProductLink[]> {
  try {
    const region = await getRegion({ country_code: countryCode })
    if (!region) return []
    const index = await listCatalogIndex(region.id)
    return index.flatMap(({ handle, title }) => handle && handles.includes(handle) ? [{ handle, title }] : [])
  } catch {
    return []
  }
}
