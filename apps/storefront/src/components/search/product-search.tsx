import {useState} from "react"
import {useProducts} from "@/lib/hooks/use-products"
import ProductCard from "@/components/product-card"
import {useCategories} from "@/lib/hooks/use-categories"

export function ProductSearch({regionId,categoryId}:{regionId?:string;categoryId?:string}) {
 const [order,setOrder]=useState("title")
 const {data:categories}=useCategories({fields:"id,name,handle"})
 const {data,isLoading,isError,fetchNextPage,hasNextPage,isFetchingNextPage}=useProducts({
  region_id:regionId, query_params:{limit:24,order,...(categoryId?{category_id:[categoryId]}:{}),
  fields:"id,title,handle,thumbnail,*images,*variants,*variants.calculated_price,+variants.inventory_quantity"}
 })
 const products=data?.pages.flatMap(page=>page.products)??[]
 return <>
  <div className="flex flex-wrap gap-3 items-center mb-8 text-sm">
   <a href="/lk/store" className={!categoryId?"underline underline-offset-4":""}>All</a>
   {categories?.map(c=><a className={categoryId===c.id?"underline underline-offset-4":""} key={c.id} href={"/lk/categories/"+c.handle}>{c.name}</a>)}
   <select className="ml-auto bg-white p-2 border border-stone-200 rounded" value={order} aria-label="Sort products" onChange={e=>setOrder(e.target.value)}>
    <option value="title">Name A–Z</option><option value="-title">Name Z–A</option><option value="-created_at">Newest</option>
   </select>
  </div>
  {isLoading?"Loading products…":isError?"Unable to load products. Please refresh.":!products.length?"No products in this category.":null}
  <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-10">{products.map(p=><ProductCard key={p.id} product={p}/>)}</div>
  {hasNextPage&&<button className="my-6 underline" disabled={isFetchingNextPage} onClick={()=>fetchNextPage()}>Load more</button>}
 </>
}
