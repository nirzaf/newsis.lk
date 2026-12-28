import type { HttpTypes } from "@medusajs/types"
import { sdk } from "@/lib/utils/sdk"
import { cachedOnServer } from "@/lib/utils/server-cache"

/**
 * Anonymous catalogue reads shared by pages, Markdown, llms.txt and the sitemap.
 * Entries are refreshed after 15 seconds and never served once they are a minute old,
 * which bounds how long a changed price or stock level can stay visible.
 * Nothing that depends on a shopper, cart or session may use these helpers.
 */
export const CATALOG_TTL_MS = 15 * 1000
export const CATALOG_STALE_MS = 45 * 1000

const PRODUCT_FIELDS =
  "+metadata, +variants.metadata, *variants.options, *variants, +variants.inventory_quantity, +variants.manage_inventory, +variants.allow_backorder, +variants.calculated_price, *variants.images, *images, *options, *options.values, *collection, *tags, *categories"

const PUBLIC_METADATA = ["benefits", "howToUse", "marketingDetails", "darazLink"]
const publicMetadata = (metadata: Record<string, unknown> | null | undefined) =>
  Object.fromEntries(Object.entries(metadata ?? {}).filter(([key]) => PUBLIC_METADATA.includes(key)))

/** Returns null only when Medusa confirms the product is not published. Failures are thrown. */
export const findProduct = ({ handle, region_id }: { handle: string; region_id: string }) =>
  cachedOnServer(`product:${handle}:${region_id}`, CATALOG_TTL_MS, async (): Promise<HttpTypes.StoreProduct | null> => {
    const { products } = await sdk.store.product.list({ handle, region_id, fields: PRODUCT_FIELDS })
    const product = products[0]
    if (!product) return null
    return {
      ...product,
      metadata: publicMetadata(product.metadata),
      variants: product.variants?.map(variant => ({ ...variant, metadata: publicMetadata(variant.metadata) })) ?? null,
    }
  })

/** Returns null only when Medusa confirms the category is not public. Failures are thrown. */
export const findCategory = (handle: string) =>
  cachedOnServer(`category:${handle}`, 60 * 1000, async (): Promise<HttpTypes.StoreProductCategory | null> => {
    const { product_categories } = await sdk.store.category.list({ handle, fields: "id,name,handle,description" })
    return product_categories[0] ?? null
  }, 4 * 60 * 1000)

/** Returns null only when Medusa confirms the collection does not exist. Failures are thrown. */
export const findCollection = (handle: string) =>
  cachedOnServer(`collection:${handle}`, 60 * 1000, async (): Promise<HttpTypes.StoreCollection | null> => {
    const { collections } = await sdk.store.collection.list({ handle, fields: "id,title,handle" })
    return collections[0] ?? null
  }, 4 * 60 * 1000)

const BATCH = 100

async function listAll<T>(fetchPage: (offset: number) => Promise<{ items: T[]; count: number }>): Promise<T[]> {
  const all: T[] = []
  for (;;) {
    const { items, count } = await fetchPage(all.length)
    all.push(...items)
    if (!items.length || all.length >= count) return all
  }
}

/** Every published product with the few fields needed to link to it. */
export const listCatalogIndex = (region_id: string) =>
  cachedOnServer(`catalog-index:${region_id}`, CATALOG_TTL_MS, () => listAll(async offset => {
    const { products, count } = await sdk.store.product.list({
      region_id, offset, limit: BATCH, order: "title",
      // Medusa leaves categories out unless the whole relation is named. "categories.id" returns nothing.
      fields: "id,title,handle,description,thumbnail,updated_at,collection_id,*categories,variants.id,variants.title,variants.thumbnail,*variants.images,variants.inventory_quantity,variants.manage_inventory,variants.allow_backorder,*variants.calculated_price",
    })
    return { items: products, count }
  }), CATALOG_STALE_MS)

export const listAllCategories = () =>
  cachedOnServer("categories:all", 60 * 1000, () => listAll(async offset => {
    const { product_categories, count } = await sdk.store.category.list({
      offset, limit: BATCH, fields: "id,name,handle,updated_at",
    })
    return { items: product_categories, count }
  }), 4 * 60 * 1000)

export const listAllCollections = () =>
  cachedOnServer("collections:all", 60 * 1000, () => listAll(async offset => {
    const { collections, count } = await sdk.store.collection.list({
      offset, limit: BATCH, fields: "id,title,handle,updated_at",
    })
    return { items: collections, count }
  }), 4 * 60 * 1000)

/**
 * Products from the same category, starting after this one so every product receives links,
 * then others until the row is full.
 */
export async function listRelated({ product, region_id, limit = 4 }: {
  product: { id: string; categories?: { id: string }[] | null }; region_id: string; limit?: number
}) {
  const index = await listCatalogIndex(region_id)
  const position = index.findIndex(item => item.id === product.id)
  const others = index.slice(position + 1).concat(index.slice(0, Math.max(position, 0)))
  const own = new Set(product.categories?.map(category => category.id))
  const related = others.filter(item => item.categories?.some(category => own.has(category.id)))
  return related.concat(others.filter(item => !related.includes(item))).slice(0, limit)
    .map(({ id, title, handle, thumbnail, variants }) => ({ id, title, handle, thumbnail, variants })) as HttpTypes.StoreProduct[]
}
