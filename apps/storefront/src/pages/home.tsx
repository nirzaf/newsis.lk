import {useLoaderData} from "@tanstack/react-router"
import {homeProductsQuery,useProducts} from "@/lib/hooks/use-products"
import ProductCard from "@/components/product-card"
import {useRef,useState} from "react"

const campaigns = [
  ["rose","Rose","Hair Tonic","rose-tonic"],
  ["earth","Earth","Shaving Gel","shaving-gel-earth"],
]
const collections = [
  ["hair","Hair Care"],
  ["skin","Skin Care"],
  ["shave","Shaving"],
  ["wellness","Wellness"]
]
export default function Home(){
 const {countryCode,region}=useLoaderData({from:"/$countryCode/"})
 const {data}=useProducts(homeProductsQuery(region?.id))
 const root="/"+countryCode
 const [slide,setSlide]=useState(0)
 const start=useRef(0)
 const rail=useRef<HTMLDivElement>(null)
 const [photo,name,type,handle]=campaigns[slide]
 function move(direction:number){
   setSlide(i=>(i+direction+campaigns.length)%campaigns.length)
 }
 function scroll(direction:number){
   const el=rail.current
   if(el) el.scrollBy({left:direction*(el.clientWidth+20),behavior:"smooth"})
 }
 return <div className="boutique">
   <section aria-label="Featured products" className="campaign" onTouchStart={e=>start.current=e.touches[0].clientX} onTouchEnd={e=>{
     const delta=start.current-e.changedTouches[0].clientX
     if(Math.abs(delta)>45)move(Math.sign(delta))
   }}>
     <a href={root+"/products/"+handle} aria-live="polite">
       <img key={photo} src={"/images/"+photo+".jpg"} alt="" fetchPriority="high"/>
       <div className="campaign-copy">
         <p>Newsis · Ceylon</p>
         <h1>{name}<small>{type}</small></h1>
         <span>Shop now</span>
       </div>
     </a>
     <button className="prev" aria-label="Previous campaign" onClick={()=>move(-1)}>‹</button>
     <button className="next" aria-label="Next campaign" onClick={()=>move(1)}>›</button>
     <div className="dots">{campaigns.map(([key,label],i)=><button key={key} aria-label={label} aria-pressed={i===slide} onClick={()=>setSlide(i)}/>)}</div>
   </section>
   <div className="shop-width">
     <section className="collections" aria-label="Featured collections">
       {collections.slice(0,2).map(([slug,title])=><a key={slug} href={root+"/categories/"+slug}>
         <div><em>Discover</em><h2>{title}</h2><span>Shop now</span></div>
         <img src={"/images/"+slug+".jpg"} alt=""/>
       </a>)}
     </section>
     <div className="shelf-title"><h2>Daily favourites</h2><div>
       <button aria-label="Previous products" onClick={()=>scroll(-1)}>‹</button>
       <button aria-label="Next products" onClick={()=>scroll(1)}>›</button>
     </div></div>
     <div className="rail" ref={rail}>{data?.pages.flatMap(page=>page.products).map(product=><ProductCard key={product.id} product={product}/>)}</div>
     <a className="shop-link" href={root+"/store"}>View all products</a>
     <section className="directory" aria-labelledby="category-title">
       <h2 id="category-title">Shop by category</h2>
       <div>
         {collections.map(([slug,title])=>(
           <a key={slug} href={root+"/categories/"+slug}>
             <span className="category-photo">
               <img src={"/images/categories/"+slug+".jpg"} alt="" width={600} height={600} loading="lazy" decoding="async"/>
             </span>
             {title} <span aria-hidden="true">↗</span>
           </a>
         ))}
       </div>
     </section>
     <section className="editorial">
       <img src="/images/range.jpg" alt="Newsis personal care range" loading="lazy"/>
       <div><em>The Newsis Journal</em><h2>Everyday grooming</h2><p>From a closer shave to caring for your hair, explore our step-by-step guides.</p><a className="shop-link" href={root+"/blog"}>Read the guides</a></div>
     </section>
   </div>
 </div>
}
