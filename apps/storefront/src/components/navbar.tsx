import { AccountDropdown } from "@/components/account-dropdown"
import { CartDropdown } from "@/components/cart"
import { MagnifyingGlass } from "@medusajs/icons"
import { useLocation } from "@tanstack/react-router"
import { getCountryCodeFromPath } from "@/lib/utils/region"
import { useCategories } from "@/lib/hooks/use-categories"

export function Navbar() {
  const root = "/" + (getCountryCodeFromPath(useLocation().pathname) || "lk")
  const {data} = useCategories({ fields: "id,name,handle,parent_category_id" })
  return <header className="fixed top-0 inset-x-0 z-40 bg-white border-b border-stone-200">
    <div className="shop-width flex h-20 items-center justify-between gap-4">
      <a href={root} aria-label="Newsis home"><img className="h-14 w-28 object-contain brightness-0" src="/images/wordmark.png" alt="Newsis"/></a>
      <nav className="hidden md:flex gap-7 text-sm font-medium">
        <a href={root+"/store"}>Shop all</a>
        {data?.filter(c=>!c.parent_category_id).map(c=><a key={c.id} href={root+"/categories/"+c.handle}>{c.name}</a>)}
        <a href={root+"/about"}>About</a>
      </nav>
      <div className="flex items-center gap-3">
        <a className="md:hidden text-sm" href={root+"/store"}>Shop</a>
        <a aria-label="Search" href={root+"/search"}><MagnifyingGlass className="size-5"/></a>
        <AccountDropdown/><CartDropdown/>
      </div>
    </div>
  </header>
}
