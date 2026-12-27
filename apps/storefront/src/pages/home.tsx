import { useLoaderData } from "@tanstack/react-router"
import type { ReactNode } from "react"
import Campaign from "@/components/centre-home/campaign"
import Editorial from "@/components/centre-home/editorial"
import { Categories, Collections, Featured, Gallery, Products } from "@/components/centre-home/shelves"
import { destination, mobileQuery, useMedia, visible } from "@/components/centre-home/model"
import Offers from "@/components/centre-offers"
import { useCentre } from "@/lib/centre/context"
import { placedOffers } from "@/lib/centre/presentation"
import { colour } from "@/lib/centre/snapshot"
import type { Content, Section } from "@/lib/centre/types"
import { useCategories } from "@/lib/hooks/use-categories"
import { useProducts } from "@/lib/hooks/use-products"
import "@/styles/centre-home.css"

export default function Home() {
  const { countryCode, region } = useLoaderData({ from: "/$countryCode/" })
  const root = "/" + countryCode
  const { document } = useCentre()
  const mobile = useMedia(mobileQuery)
  const sections = visible(document.sections, !!mobile)
  const slides = visible(document.heroes, !!mobile)
  const { data: categories = [], isLoading: loading } = useCategories()
  const seasonal = document.seasonalEnabled && document.seasonals.find(item => item.productIds?.length)
  const motion = document.themes[0]?.motion !== false

  // Resolve targets without an explicit path in a single catalogue request.
  const targets = [...slides, ...sections.filter(item =>
    ["image", "tips", "video", "testimonials", "gallery"].includes(item.kind))]
  const ids = Array.from(new Set(targets.flatMap(item => item.href ? [] : item.productIds?.slice(0, 1) ?? [])))
  const { data } = useProducts({
    region_id: ids.length ? region?.id : undefined,
    query_params: { id: ids, limit: ids.length, fields: "id,handle" },
  })
  function link(item: Content) {
    if (item.href) return destination(item.href, root)
    const product = data?.pages[0].products.find(p => p.id === item.productIds?.[0])
    if (product?.handle) return root + "/products/" + encodeURIComponent(product.handle)
    const category = categories.find(c => c.id === item.categoryIds?.[0])
    if (category?.handle) return root + "/categories/" + encodeURIComponent(category.handle)
  }

  function block(section: Section) {
    const props = { section, root, href: destination(section.href, root) }
    switch (section.kind) {
      case "categories":
        return <Categories key={section.id} {...props} categories={categories} loading={loading}/>
      case "featured":
        if (section.productIds?.length) return <Products key={section.id} {...props} regionId={region?.id}/>
        return <Featured key={section.id} {...props} categories={categories} loading={loading}/>
      case "collections":
        if (section.productIds?.length) return <Products key={section.id} {...props} regionId={region?.id}/>
        if (section.categoryIds?.length) return <Featured key={section.id} {...props} categories={categories} loading={loading}/>
        return <Collections key={section.id} {...props}/>
      case "bestsellers":
        // There is no public sales ranking. Only show an editor's explicit selection.
        return section.productIds?.length ? <Products key={section.id} {...props} regionId={region?.id}/> : null
      case "new":
      case "favourites": {
        const curated = section.kind === "favourites" && !section.productIds?.length && !section.categoryIds?.length && seasonal
        return <Products key={section.id} {...props} regionId={region?.id}
          section={curated ? { ...section, productIds: curated.productIds } : section}/>
      }
      case "offers":
      case "flash": {
        const flash = section.kind === "flash"
        if (!placedOffers(visible(document.offers, !!mobile), { location: "home", flash }).length) return null
        return <section key={section.id} className="centre-home-offers" data-mobile={section.mobile}
          data-layout={section.layout}
          style={{ backgroundColor: colour(section.background), color: colour(section.color) }}>
          <h2 style={{ color: colour(section.color) }}>{section.title}</h2>
          {section.subtitle && <p>{section.subtitle}</p>}
          {section.description && <p>{section.description}</p>}
          <Offers location="home" flash={flash}/>
          {props.href && section.cta && <a className="shop-link" href={props.href}>{section.cta}</a>}
        </section>
      }
      case "gallery":
        return <Gallery key={section.id} {...props} href={link(section)}/>
      case "tips":
      case "image":
      case "video":
      case "testimonials":
      case "newsletter":
        return <Editorial key={section.id} {...props} href={link(section)}/>
      default: return null
    }
  }

  // A hero is full bleed wherever it is placed. Keep adjacent shop sections
  // together so the original vertical margins and width are unchanged.
  const rows: ReactNode[] = []
  let group: ReactNode[] = []
  let hasHero = false
  function flush() {
    if (group.length) rows.push(<div className="shop-width" key={"shop:" + rows.length}>{group}</div>)
    group = []
  }
  for (const section of sections) {
    if (section.kind === "hero") {
      const campaign = slides.slice(0, section.limit)
      if (!campaign.length) continue
      flush()
      rows.push(<Campaign key={section.id} slides={campaign} section={section}
        mobile={mobile} motion={motion} link={link} priority={!rows.length} primary={!hasHero}/>)
      hasHero = true
    } else {
      const content = block(section)
      if (content) group.push(content)
    }
  }
  flush()
  return <div className="boutique">
    {!hasHero && <h1 className="sr-only">Newsis</h1>}
    {rows}
  </div>
}
