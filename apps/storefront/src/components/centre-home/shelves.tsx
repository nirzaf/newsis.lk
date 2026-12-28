import { ArrowRight, ChevronLeft, ChevronRight } from "@medusajs/icons"
import type { HttpTypes } from "@medusajs/types"
import { useEffect, useRef, useState, type ReactNode } from "react"
import ProductCard from "@/components/product-card"
import { selected, shelfQuery } from "@/components/centre-home/model"
import { colour, mediaLink } from "@/lib/centre/snapshot"
import type { Section } from "@/lib/centre/types"
import { useCollections } from "@/lib/hooks/use-collections"
import { useProducts } from "@/lib/hooks/use-products"
import { listings, department } from "@/lib/utils/catalog"

type ShelfProps = { section: Section; root: string; href?: string }
type CategoryProps = ShelfProps & { categories: HttpTypes.StoreProductCategory[]; loading: boolean }
const categoryPhotos = new Set(["hair", "skin", "shave", "wellness"])

function surface(section: Section) {
  return {
    "data-surface": colour(section.background) ? true : undefined,
    "data-mobile": section.mobile,
    style: { backgroundColor: colour(section.background), color: colour(section.color) },
  }
}

function Rail({ section, children, count, label, className, action }: {
  section: Section
  children: ReactNode
  count: number
  label: string
  className: string
  action?: ReactNode
}) {
  const carousel = section.layout === "carousel"
  const rail = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: true, end: true })
  useEffect(() => {
    const el = rail.current
    if (!el || !carousel) return
    const update = () => {
      const start = el.scrollLeft <= 1
      const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1
      setEdges(prev => prev.start === start && prev.end === end ? prev : { start, end })
    }
    const observer = new ResizeObserver(update)
    observer.observe(el)
    update()
    el.addEventListener("scroll", update)
    return () => {
      observer.disconnect()
      el.removeEventListener("scroll", update)
    }
  }, [count, carousel])

  function scroll(direction: number) {
    const el = rail.current
    if (el) el.scrollBy({ left: direction * (el.clientWidth + parseFloat(getComputedStyle(el).columnGap)) })
  }

  const Container = className === "directory" ? "nav" : "div"
  const controls = carousel && count > 1 && !(edges.start && edges.end)
  return <>
    <div className={action ? "category-title" : "shelf-title"} data-mobile={section.mobile}>
      <h2 id={section.id === "favourites" ? "daily-title" : undefined} style={{ color: colour(section.color) }}>{section.title}</h2>
      {action}
      {controls && <div className="centre-arrows">
        <button type="button" aria-label={"Previous " + label} disabled={edges.start}
          onClick={() => scroll(-1)}><ChevronLeft aria-hidden/></button>
        <button type="button" aria-label={"Next " + label} disabled={edges.end}
          onClick={() => scroll(1)}><ChevronRight aria-hidden/></button>
      </div>}
    </div>
    {section.subtitle && <p className="centre-subtitle" data-mobile={section.mobile}>{section.subtitle}</p>}
    {section.description && <p className="centre-subtitle" data-mobile={section.mobile}>{section.description}</p>}
    {count ? <Container ref={rail} role={Container === "div" ? "group" : undefined}
      aria-label={section.title} aria-roledescription={carousel ? "carousel" : undefined} data-mobile={section.mobile}
      className={className + (carousel ? " rail" : "")}>{children}</Container> : children}
  </>
}

export function Products({ section, regionId, root, href }: ShelfProps & { regionId?: string }) {
  const { data, isLoading, isError, refetch, isFetching } = useProducts(shelfQuery(section, regionId))
  const products = selected(data?.pages.flatMap(page => page.products) ?? [],
    section.kind === "new" ? undefined : section.productIds, section.limit ?? 8)
  // Editorial previews can include products with no loaded variants.
  const cards = products.flatMap<{ product: HttpTypes.StoreProduct; variant?: HttpTypes.StoreProductVariant }>(product => product.variants?.length
    ? listings([product]) : [{ product, variant: undefined }]).slice(0, section.limit ?? 8)
  const layout = section.layout ?? (section.kind === "favourites" ? "carousel" : "grid")
  return <section aria-label={section.id === "favourites" ? undefined : section.title}
    aria-labelledby={section.id === "favourites" ? "daily-title" : undefined} className="centre-shelf" {...surface(section)}>
    <Rail section={{ ...section, layout }} count={cards.length} label="products"
      className={layout === "grid" ? "centre-grid" : "centre-products"}>
      {cards.length ? cards.map(({product, variant}) => <ProductCard key={variant?.id ?? product.id} product={product} variant={variant} quickAdd/>) :
        <div className="catalog-message" role="status">
          {isLoading ? "Loading products…" : isError ? <>We couldn’t load these products.
            <button type="button" disabled={isFetching} onClick={() => refetch()}>Try again</button>
          </> : "No featured products available."}
        </div>}
    </Rail>
    <a className="shop-link" href={href || root + "/store"}>{section.cta || "View all products"} <ArrowRight aria-hidden/></a>
  </section>
}

export function Categories({ section, categories, root, href, loading }: CategoryProps) {
  const list = selected(section.categoryIds?.length ? categories : categories.filter(c => !c.parent_category_id),
    section.categoryIds, section.limit)
  const content = <Rail section={section} count={list.length || 1} label="categories" className="directory"
    action={<a href={href || root + "/store"} style={{ color: colour(section.color) }}>{section.cta || "All products"} <ArrowRight aria-hidden/></a>}>
    {!loading && !list.length && <a href={root + "/store"}>Shop all <ChevronRight aria-hidden/></a>}
    {list.map(({ id, handle, name }, index) => {
      const photo = mediaLink(section.images?.[index]) || (categoryPhotos.has(handle) && "/images/categories/" + handle + ".jpg")
      return <a key={id} href={root + "/categories/" + handle}>
        {photo && <img src={photo} alt="" width={320} height={320} loading="lazy"/>}
        <span>{department(name)} <ArrowRight aria-hidden/></span>
      </a>
    })}
  </Rail>
  if (!section.background && !section.color) return content
  return <section className="centre-shelf" {...surface(section)}>{content}</section>
}

export function Featured({ section, categories, root }: CategoryProps) {
  const list = selected(section.categoryIds?.length ? categories :
    categories.filter(c => !c.parent_category_id && (c.handle === "hair" || c.handle === "skin")),
    section.categoryIds, section.limit)
  if (!list.length) return null
  const tiles = list.map(({ id, handle, name }, index) => {
    const original = handle === "hair" || handle === "skin"
    const image = mediaLink(section.images?.[index]) || (original ? "/images/" + handle + ".jpg"
      : categoryPhotos.has(handle) && "/images/categories/" + handle + ".jpg")
    return <a key={id} href={root + "/categories/" + handle} data-category={handle} data-extra={!original || undefined}>
      <div><em>{section.badge || "Discover"}</em><h2>{original ? name + " Care" : department(name)}</h2>
        <span>{section.cta || "Shop now"} <ArrowRight aria-hidden/></span></div>
      {image && <img src={image} alt="" loading="lazy"/>}
    </a>
  })
  if (section.id === "featured" && section.title === "Featured collections" && !section.subtitle &&
      !section.description && section.layout !== "carousel") {
    return <section className="collections" aria-label={section.title} {...surface(section)}>{tiles}</section>
  }
  return <section className="centre-shelf" {...surface(section)}>
    <Rail section={section} count={list.length} className="collections" label="collections">{tiles}</Rail>
  </section>
}

export function Collections({ section, root }: ShelfProps) {
  const { data, isLoading, isError, refetch, isFetching } = useCollections({
    fields: "id,title,handle", queryParams: { limit: section.limit ?? 8 },
  })
  if (!data?.length && !isLoading && !isError) return null
  return <section className="centre-shelf" {...surface(section)}>
    <Rail section={section} count={data?.length ?? 0} label="collections" className="directory">
      {data?.length ? data.map(({ id, handle, title }, index) => {
        const image = mediaLink(section.images?.[index])
        return <a key={id} href={root + "/collections/" + handle}>
          {image && <img src={image} alt="" loading="lazy"/>}
          <span>{title} <ArrowRight aria-hidden/></span>
        </a>
      }) : <div className="catalog-message" role="status">{isLoading ? "Loading collections…" : <>
        We couldn’t load the collections.
        <button type="button" disabled={isFetching} onClick={() => refetch()}>Try again</button>
      </>}</div>}
    </Rail>
  </section>
}

export function Gallery({ section, root, href }: ShelfProps) {
  const images = [section.image, ...(section.images ?? [])].map(mediaLink).filter(Boolean).slice(0, section.limit)
  return <section className="centre-shelf" {...surface(section)}>
    <Rail section={section} count={images.length} label="images" className="centre-gallery">
      {images.map((src, index) => <a key={index} href={src} aria-label={"Open full image " + (index + 1)}>
        <img src={src} alt={section.alt || ""} loading="lazy"/>
      </a>)}
    </Rail>
    <a href={href || root + "/gallery"} className="shop-link">{section.cta || "View gallery"} <ArrowRight aria-hidden/></a>
  </section>
}
