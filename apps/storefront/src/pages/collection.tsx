import { ProductSearch } from "@/components/search/product-search"
import { useLoaderData } from "@tanstack/react-router"

export default function Collection() {
  const { collection, region } = useLoaderData({ from: "/$countryCode/collections/$handle" })
  return <ProductSearch heading={collection.title} regionId={region.id} collectionId={collection.id}/>
}
