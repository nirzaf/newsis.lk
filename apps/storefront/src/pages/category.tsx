import {ProductSearch} from "@/components/search/product-search"
import {useLoaderData} from "@tanstack/react-router"
export default function Category(){
 const {category,region}=useLoaderData({from:"/$countryCode/categories/$handle"})
 return <div className="shop-width pt-32 pb-12"><h1 className="text-4xl mb-8">{category?.name}</h1><ProductSearch regionId={region?.id} categoryId={category?.id}/></div>
}
