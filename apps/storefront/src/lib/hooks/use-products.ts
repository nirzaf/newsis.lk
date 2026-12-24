import { infiniteQueryOptions, queryOptions, useQuery, useInfiniteQuery } from "@tanstack/react-query"
import { HttpTypes } from "@medusajs/types"
import { queryKeys } from "@/lib/utils/query-keys"
import { sdk } from "@/lib/utils/sdk"
import { LISTING_FIELDS } from "@/lib/catalog/listing"
import { cachedOnServer } from "@/lib/utils/server-cache"
import { CATALOG_STALE_MS, CATALOG_TTL_MS, listRelated } from "@/lib/data/catalog"

type ProductsQueryParams = {
  query_params?: HttpTypes.StoreProductListParams
  region_id?: string
  optionValueIds?: string[]
  /** First page to load, for listings opened at a page URL. */
  startPage?: number
}

export const productsInfiniteQueryOptions = ({
  query_params,
  region_id,
  optionValueIds,
  startPage = 1,
}: ProductsQueryParams = {}) => {
  const dedupedOptionValueIds = optionValueIds
    ? Array.from(new Set(optionValueIds.filter(Boolean)))
    : undefined

  return infiniteQueryOptions({
    queryKey: queryKeys.products.list(query_params, region_id, dedupedOptionValueIds, ...(startPage > 1 ? [startPage] : [])),
    queryFn: async ({ pageParam }) => {
      const limit = query_params?.limit || 12
      const _page_param = Math.max(pageParam, 1)
      const offset = _page_param === 1 ? 0 : (_page_param - 1) * limit

      const params = {
        limit,
        offset,
        region_id,
        fields: "id,title,handle,thumbnail,*images,*variants,*variants.calculated_price,*variants.images,*variants.thumbnail,*variants.options",
        ...query_params,
        ...(dedupedOptionValueIds && dedupedOptionValueIds.length > 0
          ? { option_value_id: dedupedOptionValueIds }
          : {}),
      } as HttpTypes.StoreProductListParams
      const response = await cachedOnServer(
        `products:${JSON.stringify(params)}`, CATALOG_TTL_MS, () => sdk.store.product.list(params), CATALOG_STALE_MS)

      const next_page = offset + limit < response.count ? _page_param + 1 : null

      return {
        products: response.products,
        count: response.count,
        next_page,
      }
    },
    getNextPageParam: (lastPage) => lastPage.next_page,
    initialPageParam: startPage,
    enabled: !!region_id,
  })
}

export const homeProductsQuery = (regionId?: string): ProductsQueryParams => ({
  region_id: regionId,
  query_params: {
    limit: 8,
    fields: LISTING_FIELDS,
  },
})

export const useProducts = (params: ProductsQueryParams = {}) =>
  useInfiniteQuery(productsInfiniteQueryOptions(params))

export const useProduct = ({
  handle,
  region_id,
  fields,
}: {
  handle: string;
  region_id?: string;
  fields?: string;
}) => {
  return useQuery({
    queryKey: queryKeys.products.detail(handle, region_id),
    queryFn: async () => {
      const { products } = await sdk.store.product.list({
        handle: handle,
        region_id,
        fields: fields ||
          "*variants, +variants.inventory_quantity, +variants.manage_inventory, +variants.allow_backorder, *images, *options, *options.values, *collection, *tags",
      })

      if (!products || products.length === 0) {
        throw new Error(`Product with handle ${handle} not found`)
      }

      return products[0]
    },
    enabled: !!handle && !!region_id,
  })
}

export const relatedProductsOptions = ({ product, region_id }: {
  product: { id: string; categories?: { id: string }[] | null }
  region_id: string
}) =>
  queryOptions({
    queryKey: queryKeys.products.related(product.id, region_id),
    queryFn: () => listRelated({ product, region_id }),
  })

export const useLatestProducts = ({
  limit = 4,
  region_id,
}: {
  limit?: number
  region_id?: string
} = {}) => {
  return useQuery({
    queryKey: queryKeys.products.latest(limit, region_id),
    queryFn: async () => {
      const response = await sdk.store.product.list({
        limit,
        offset: 0,
        order: "-created_at",
        region_id,
      })

      return {
        products: response.products,
        count: response.count,
        next_page: null,
      }
    },
    enabled: !!region_id,
  })
}
