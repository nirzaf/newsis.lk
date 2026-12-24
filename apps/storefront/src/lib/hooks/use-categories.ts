import { queryOptions, useQuery } from "@tanstack/react-query"
import { HttpTypes } from "@medusajs/types"
import { queryKeys } from "@/lib/utils/query-keys"
import { listCategories } from "@/lib/data/categories"
import { cachedOnServer } from "@/lib/utils/server-cache"

export const categoryOptions = ({
  fields = "id,name,handle,parent_category_id",
  queryParams,
  enabled = true,
}: {
  fields?: string;
  queryParams?: HttpTypes.StoreProductCategoryListParams;
  enabled?: boolean;
} = {}) => {
  return queryOptions({
    queryKey: queryKeys.categories.list(fields, queryParams),
    queryFn: () => cachedOnServer(`categories:${fields}:${JSON.stringify(queryParams ?? {})}`, 60 * 1000,
      () => listCategories({ fields, queryParams }), 4 * 60 * 1000),
    enabled,
  })
}

export const useCategories = (options?: Parameters<typeof categoryOptions>[0]) =>
  useQuery(categoryOptions(options))
