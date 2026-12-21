import {useLoaderData} from "@tanstack/react-router"
import {homeProductsQuery,useProducts} from "@/lib/hooks/use-products"
import ProductCard from "@/components/product-card"
import {ArrowRight} from "@medusajs/icons"

export default function Home(){
 const {countryCode,region}=useLoaderData({from:"/$countryCode/"})
 const {data}=useProducts(homeProductsQuery(region?.id))
 const root="/"+countryCode
 return <div className="pt-20 bg-white">
   <section className="bg-[#eff1e9] text-[#102f2e]">
     <div className="shop-width grid md:grid-cols-2 items-center gap-6 py-8 md:py-14">
       <div className="py-4">
         <p className="text-xs tracking-[.24em] font-semibold uppercase">Made in Sri Lanka</p>
         <h1 className="text-5xl lg:text-7xl tracking-tight leading-[1.04] my-6">Daily care,<br/>from head to toe.</h1>
         <p className="max-w-sm leading-7">Explore Newsis hair tonics, shaving gels, skincare and wellness essentials.</p>
         <a className="inline-flex items-center gap-6 mt-8 bg-[#102f2e] text-white py-4 px-6 rounded-full hover:bg-[#215751]" href={root+"/store"}>Shop all products <ArrowRight/></a>
       </div>
       <img className="w-full rounded-2xl aspect-[6/5] object-cover" src="/images/range.jpg" alt="The Newsis personal care range" fetchPriority="high"/>
     </div>
   </section>
   <section className="shop-width py-14">
     <div className="flex justify-between items-center mb-8"><h2 className="text-3xl md:text-4xl">Explore the range</h2><a href={root+"/store"} className="underline underline-offset-4">View all</a></div>
     <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-10">{data?.pages.flatMap(page=>page.products).map(product=><ProductCard key={product.id} product={product}/>)}</div>
   </section>
 </div>
}
