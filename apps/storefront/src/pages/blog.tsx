import { useLoaderData, useParams } from "@tanstack/react-router"
import { tips } from "@/lib/content/tips"

export default function Tips(){
 const { products } = useLoaderData({ from: "/$countryCode/blog" })
 const { countryCode } = useParams({ from: "/$countryCode" })
 const root = "/" + countryCode
 return <article className="shop-width pt-32 pb-24"><h1 className="text-4xl mb-8">Grooming tips</h1>
 {tips.map(t=><details className="max-w-3xl border-b py-6" key={t.id}>
 <summary className="cursor-pointer text-xl font-medium">{t.title}</summary>
 {/* The browser opens the tip when a link points at this fragment. */}
 <div id={t.slug}>
 {t.content.map(text=><p className="mt-4 leading-7" key={text}>{text}</p>)}
 <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
  {products.filter(p=>t.products.includes(p.handle)).map(p=>
   <a className="underline" key={p.handle} href={root + "/products/" + p.handle}>{p.title}</a>)}
  <a className="underline" href={root + "/categories/" + t.category_handle}>Shop {t.category_handle === "shave" ? "shaving products" : "hair care"}</a>
 </p>
 </div>
 </details>)}</article>
}
