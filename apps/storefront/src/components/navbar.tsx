import Announcements from "@/components/centre-announcements"
import { Logo } from "@/components/centre-logo"
import { useCentre } from "@/lib/centre/context"
import { placedOffers } from "@/lib/centre/presentation"
import { department } from "@/lib/utils/catalog"
import { SignatureSeries } from "@/components/signature-series"
import { AccountDropdown } from "@/components/account-dropdown"
import { CartDropdown } from "@/components/cart"
import { BarsThree, Heart as HeartIcon, MagnifyingGlass, XMark } from "@medusajs/icons"
import { useLocation } from "@tanstack/react-router"
import { getCountryCodeFromPath } from "@/lib/utils/region"
import { useCategories } from "@/lib/hooks/use-categories"
import { useFestive } from "@/lib/hooks/use-festive"
import { useEffect, useRef, useState } from "react"
import { Heart, useSaved } from "@/components/saved"

export function Navbar() {
  const { pathname: path, searchStr } = useLocation()
  const root = "/" + (getCountryCodeFromPath(path) || "lk")
  const {data} = useCategories()
  const dialog = useRef<HTMLDialogElement>(null)
  const [panel,setPanel] = useState("")
  const offers = placedOffers(useCentre().document.offers, { location: "offers" })
  const saved = useSaved()
  const festive = useFestive()
  useEffect(() => {
    if (panel) {
      dialog.current?.showModal()
      dialog.current?.querySelector("input")?.focus()
    }
  },[panel])
  const links = [["Home", ""], ["About us", "/about"], ["Grooming tips", "/blog"], ["Gallery", "/gallery"], ["Contact", "/contact"]]
  if (offers.length) links.splice(1, 0, ["Offers", "/offers"])
  const departments = [["All products", "/store", "All"], ...(data ?? []).filter(c => !c.parent_category_id)
    .map(c => [department(c.name), "/categories/" + c.handle, c.name])]
  const link = ([title, url, short]: string[]) => <a key={url} aria-label={title} aria-current={path === root + url ? "page" : undefined}
    href={root + url}>{short ? <><span>{title}</span><span className="compact">{short}</span></> : title}</a>
  const active = new URLSearchParams(searchStr).get("type") || undefined
  return <>
    <a className="skip-shop" href="#shop-main">Skip to content</a>
    <Announcements />
    <header className="mast">
    {festive && <div className="festive-lights" aria-hidden="true"/>}
    <div className="shop-width bar">
      <div className="mobile-tools">
        <button aria-label="Menu" onClick={()=>setPanel("Menu")}><BarsThree/></button>
        <button aria-label="Search" onClick={()=>setPanel("Search")}><MagnifyingGlass/></button>
      </div>
      <a href={root} aria-label="Newsis home"><Logo header /></a>
      <nav aria-label="Main" className="top-links">{links.map(link)}</nav>
      <div className="shop-actions">
        <button className="search-trigger" aria-label="Search" onClick={()=>setPanel("Search")}>
          <MagnifyingGlass/><span>Search products</span>
        </button>
        <AccountDropdown/>
        <button aria-label="Favourites" className="relative" onClick={()=>setPanel("Favourites")}><HeartIcon/>{saved.length > 0 && <sup className="saved-count">{saved.length}</sup>}</button>
        <CartDropdown/>
      </div>
    </div>
    <nav aria-label="Departments" className="departments">{departments.map(link)}</nav>
    <dialog aria-labelledby="panel-title" ref={dialog} className="shop-panel" onClose={()=>setPanel("")} onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close()}}>
      <div className="p-7">
        <div className="flex items-center justify-between mb-6"><h2 id="panel-title">{panel}</h2><button className="text-3xl" aria-label="Close" onClick={()=>dialog.current?.close()}><XMark className="size-5"/></button></div>
        {panel==="Search" && <form action={root+"/search"} role="search" className="flex mb-6">
          <input className="flex-1 min-w-0 p-2" name="q" type="search" pattern=".*\S.*" aria-label="Search products" placeholder="Product name" required/>
          <button>Search</button></form>}
        {panel==="Favourites" ? <>
          <p className="mb-4 text-sm">{saved.length?"Saved on this device":"Tap the heart on a product to save it here."}</p>
          {saved.map(item=><div key={item.variantId || item.handle} className="flex items-center gap-4 border-b py-3">
            <a className="flex items-center flex-1 gap-3" href={root+"/products/"+encodeURIComponent(item.handle)+(item.variantId ? "?variant="+encodeURIComponent(item.variantId) : "")}>{item.thumbnail&&<img className="size-16 object-cover" src={item.thumbnail} alt=""/>}{item.title}</a><Heart item={item}/>
          </div>)}
          <a className="block mt-6 underline" href={root+"/store"}>Shop all</a>
        </> : <nav>{departments.map(link)}{links.map(link)}<a href={root+"/account"}>My account</a></nav>}
      </div>
    </dialog>
    </header>
    <SignatureSeries root={root} active={active}/>
  </>
}
