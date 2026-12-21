import { AccountDropdown } from "@/components/account-dropdown"
import { CartDropdown } from "@/components/cart"
import { MagnifyingGlass } from "@medusajs/icons"
import { useLocation } from "@tanstack/react-router"
import { getCountryCodeFromPath } from "@/lib/utils/region"
import { useCategories } from "@/lib/hooks/use-categories"
import { useEffect, useRef, useState } from "react"
import { Heart, useSaved } from "./saved"

export function Navbar() {
  const path = useLocation().pathname
  const root = "/" + (getCountryCodeFromPath(path) || "lk")
  const {data} = useCategories({ fields: "id,name,handle,parent_category_id" })
  const dialog = useRef<HTMLDialogElement>(null)
  const [panel,setPanel] = useState("")
  const saved = useSaved()
  useEffect(() => {
    if (panel) {
      dialog.current?.showModal()
      dialog.current?.querySelector("input")?.focus()
    }
  },[panel])
  const links = [["Home",""],["Shop all","/store"],
    ...(data || []).filter(c=>!c.parent_category_id).map(c=>[c.name,"/categories/"+c.handle]),
    ["Grooming tips","/blog"],["Gallery","/gallery"],["About","/about"]]
  const menu = links.map(([title,url])=><a key={url} aria-current={path===root+url?"page":undefined} href={root+url}>{title}</a>)
  return <header className="mast">
    <a className="announcement" href={root+"/store"}>Daily care essentials · Made in Sri Lanka</a>
    <div className="shop-width bar">
      <div className="flex items-center gap-4">
        <button className="lg:hidden text-xl" aria-label="Menu" onClick={()=>setPanel("Menu")}>☰</button>
        <button aria-label="Search" onClick={()=>setPanel("Search")}><MagnifyingGlass className="size-5"/></button>
      </div>
      <a href={root} aria-label="Newsis home"><img className="wordmark" src="/images/wordmark.png" alt="Newsis"/></a>
      <div className="flex items-center justify-end gap-3">
        <AccountDropdown/>
        <button aria-label="Favourites" className="text-2xl" onClick={()=>setPanel("Favourites")}>{saved.length?"♥":"♡"}<sup className="text-xs">{saved.length||""}</sup></button>
        <CartDropdown/>
      </div>
    </div>
    <nav className="hidden lg:flex">{menu}</nav>
    <dialog ref={dialog} className="shop-panel" onClose={()=>setPanel("")} onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close()}}>
      <div className="p-7">
        <div className="flex items-center justify-between mb-6"><h2>{panel}</h2><button className="text-3xl" aria-label="Close" onClick={()=>dialog.current?.close()}>×</button></div>
        {panel==="Search" && <form action={root+"/search"} className="flex border-b mb-6">
          <input className="flex-1 min-w-0 p-2" name="q" aria-label="Search products" placeholder="Search products" required/>
          <button>Search</button></form>}
        {panel==="Favourites" ? <>
          <p className="mb-4 text-sm">{saved.length?"Saved on this device":"Tap the heart on a product to save it here."}</p>
          {saved.map(item=><div key={item.handle} className="flex items-center gap-4 border-b py-3">
            <a className="flex items-center flex-1 gap-3" href={root+"/products/"+encodeURIComponent(item.handle)}>{item.thumbnail&&<img className="size-16 object-cover" src={item.thumbnail} alt=""/>}{item.title}</a><Heart item={item}/>
          </div>)}
          <a className="block mt-6 underline" href={root+"/store"}>Shop all</a>
        </> : <nav>{menu}<a href={root+"/account"}>My account</a></nav>}
      </div>
    </dialog>
  </header>
}
