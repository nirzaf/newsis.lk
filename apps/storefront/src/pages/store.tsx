import { ProductSearch } from "@/components/search/product-search"
import { useLoaderData } from "@tanstack/react-router"

export default function Store() {
  const { region } = useLoaderData({ from: "/$countryCode/store" })
  return <ProductSearch heading="All products" regionId={region?.id}/>
}
