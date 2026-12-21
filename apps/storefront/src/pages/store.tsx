import {ProductSearch} from "@/components/search/product-search"
import {useLoaderData} from "@tanstack/react-router"
export default function Store(){
 const {region}=useLoaderData({from:"/$countryCode/store"})
 return <div className="shop-width pt-32 pb-12"><h1 className="text-4xl mb-8">All products</h1><ProductSearch regionId={region?.id}/></div>
}
