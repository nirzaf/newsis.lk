import { ProductSearch } from "@/components/search/product-search"
import { department } from "@/lib/utils/catalog"
import { useLoaderData } from "@tanstack/react-router"

export default function Category() {
  const { category, region } = useLoaderData({ from: "/$countryCode/categories/$handle" })
  return <ProductSearch heading={department(category.name)} regionId={region?.id} categoryId={category.id}/>
}
