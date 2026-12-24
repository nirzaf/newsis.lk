import { ArrowRight, ChevronLeft, ChevronRight } from "@medusajs/icons"
import { useLoaderData } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import ProductCard from "@/components/product-card"
import { department } from "@/lib/utils/catalog"
import { useCategories } from "@/lib/hooks/use-categories"
import { useFestive } from "@/lib/hooks/use-festive"
import { homeProductsQuery, useProducts } from "@/lib/hooks/use-products"

const campaigns = [
  ["rose", "Rose", "Hair Tonic", "rose-tonic"],
  ["earth", "Earth", "Shaving Gel", "shaving-gel-earth"],
]
const categoryPhotos = new Set(["hair", "skin", "shave", "wellness"])

function Campaign({ root }: { root: string }) {
  const [slide, setSlide] = useState(0)
  const festive = useFestive()
  const video = useRef<HTMLVideoElement>(null)
  const [paused, setPaused] = useState(true)
  const [failed, setFailed] = useState(false)
  const manualPause = useRef(false)
  useEffect(() => {
    const player = video.current
    if (!player) return
    const mobile = matchMedia("(max-width: 760px)")
    const reduced = matchMedia("(prefers-reduced-motion: reduce)")
    function update() {
      if (!player) return
      setFailed(false)
      setPaused(true)
      player.muted = true
      player.src = mobile.matches ? "/hero/rose-mobile.mp4" : "/hero/rose-desktop.mp4"
      if (!manualPause.current && !reduced.matches) {
        void player.play().catch(() => setPaused(player.paused))
      }
    }
    update()
    mobile.addEventListener("change", update)
    reduced.addEventListener("change", update)
    return () => {
      mobile.removeEventListener("change", update)
      reduced.removeEventListener("change", update)
      player.pause()
    }
  }, [slide])
  const start = useRef({ x: 0, y: 0 })
  const [photo, name, type, handle] = campaigns[slide]
  function move(direction: number) {
    setSlide(i => (i + direction + campaigns.length) % campaigns.length)
  }
  return <section aria-label="Featured products" className="campaign" data-slide={photo} aria-roledescription="carousel"
    onKeyDown={event => {
      if (event.key === "ArrowRight") move(1)
      if (event.key === "ArrowLeft") move(-1)
    }}
    onTouchStart={e => {
      const touch = e.touches[0]
      start.current = { x: touch.clientX, y: touch.clientY }
    }}
    onTouchEnd={e => {
      const touch = e.changedTouches[0]
      const delta = start.current.x - touch.clientX
      if (Math.abs(delta) > Math.max(45, Math.abs(start.current.y - touch.clientY))) move(Math.sign(delta))
    }}>
    <a href={root + "/products/" + handle} aria-live="polite">
      {photo === "rose" ? <>
        <picture>
          <source media="(max-width: 760px)" srcSet="/hero/rose-mobile.jpg"/>
          <img src="/hero/rose-desktop.jpg" alt="" fetchPriority="high"/>
        </picture>
        <video ref={video} muted loop playsInline preload="none" aria-hidden="true"
          onPlaying={() => setPaused(false)} onPause={() => setPaused(true)}
          onError={() => setFailed(true)} hidden={failed}/>
      </> : <img src="/images/earth.jpg" alt="" fetchPriority="high"/>}
      {festive && <div className="festive-sky" aria-hidden="true"/>}
      <div className="campaign-copy">
        <p>{festive === "christmas" ? "Merry Christmas" : festive === "newyear" ? "Happy New Year 2027" : photo === "rose" ? "The hair care collection" : "The shaving collection"}</p>
        <h1><em>{name}</em> {type}</h1>
        <div>{photo === "rose" ? "A fragrant rose tonic for your daily scalp massage." : "A clear gel for a smooth, precise shave."}</div>
        <span>Shop now <ArrowRight aria-hidden/></span>
      </div>
    </a>
    {photo === "rose" && !failed && <button type="button" className="hero-motion"
      aria-label={paused ? "Play animation" : "Pause animation"}
      onClick={() => {
        const player = video.current
        if (!player) return
        manualPause.current = !player.paused
        if (player.paused) void player.play().catch(() => setPaused(true))
        else player.pause()
      }}>
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d={paused ? "M7 4v16l13-8z" : "M6 4h4v16H6zm8 0h4v16h-4z"}/>
      </svg>
    </button>}
    <button className="prev" aria-label="Previous campaign" onClick={() => move(-1)}><ChevronLeft/></button>
    <button className="next" aria-label="Next campaign" onClick={() => move(1)}><ChevronRight/></button>
    <div className="dots">{campaigns.map(([key, label], i) =>
      <button key={key} aria-label={label} aria-pressed={i === slide} onClick={() => setSlide(i)}/>
    )}</div>
  </section>
}

function Favourites({ root, regionId }: { root: string; regionId?: string }) {
  const { data, isLoading, isError, refetch, isFetching } = useProducts(homeProductsQuery(regionId))
  const products = data?.pages.flatMap(page => page.products) ?? []
  const rail = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: true, end: true })
  useEffect(() => {
    const el = rail.current
    if (!el) return
    function update() {
      if (!el) return
      const start = el.scrollLeft <= 1
      const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1
      setEdges(prev => prev.start === start && prev.end === end ? prev : { start, end })
    }
    const observer = new ResizeObserver(update)
    observer.observe(el)
    el.addEventListener("scroll", update)
    return () => {
      observer.disconnect()
      el.removeEventListener("scroll", update)
    }
  }, [products.length])

  function scroll(direction: number) {
    const el = rail.current
    if (el) el.scrollBy({ left: direction * (el.clientWidth + parseFloat(getComputedStyle(el).columnGap)) })
  }

  return <section aria-labelledby="daily-title">
    <div className="shelf-title">
      <h2 id="daily-title">Daily favourites</h2>
      {!(edges.start && edges.end) && <div>
        <button aria-label="Previous products" disabled={edges.start} onClick={() => scroll(-1)}><ChevronLeft/></button>
        <button aria-label="Next products" disabled={edges.end} onClick={() => scroll(1)}><ChevronRight/></button>
      </div>}
    </div>
    {products.length ? <div className="rail" ref={rail}>
      {products.map(product => <ProductCard key={product.id} product={product} quickAdd/>)}
    </div> : <div className="catalog-message" role="status">
      {isLoading ? "Loading products…" : isError ? <>We couldn’t load these products.
        <button disabled={isFetching} onClick={() => refetch()}>Try again</button>
      </> : "No featured products available."}
    </div>}
    <a className="shop-link" href={root + "/store"}>View all products <ArrowRight aria-hidden/></a>
  </section>
}

export default function Home() {
  const { countryCode, region } = useLoaderData({ from: "/$countryCode/" })
  const root = "/" + countryCode
  const { data, isLoading } = useCategories()
  const categories = data?.filter(c => !c.parent_category_id)
  const featured = categories?.filter(c => c.handle === "hair" || c.handle === "skin")
  return <div className="boutique">
    <Campaign root={root}/>
    <div className="shop-width">
      <div className="category-title"><h2>Shop by category</h2>
        <a href={root + "/store"}>All products <ArrowRight aria-hidden/></a>
      </div>
      <nav className="directory" aria-label="Shop by category">
        {!isLoading && !categories?.length && <a href={root + "/store"}>Shop all <ChevronRight aria-hidden/></a>}
        {categories?.map(({ id, handle, name }) =>
          <a key={id} href={root + "/categories/" + handle}>
            {categoryPhotos.has(handle) && <img src={"/images/categories/" + handle + ".jpg"} alt="" width={320} height={320}/>}
            <span>{department(name)} <ArrowRight aria-hidden/></span>
          </a>
        )}
      </nav>
      <Favourites root={root} regionId={region?.id}/>
      {!!featured?.length && <section className="collections" aria-label="Featured collections">
        {featured.map(({ handle, name }) => <a key={handle} href={root + "/categories/" + handle} data-category={handle}>
          <div><em>Discover</em><h2>{name} Care</h2><span>Shop now <ArrowRight aria-hidden/></span></div>
          <img src={"/images/" + handle + ".jpg"} alt="" loading="lazy"/>
        </a>)}
      </section>}
      <section className="editorial">
        <img src="/images/range.jpg" alt="Newsis personal care range" loading="lazy"/>
        <div><em>The Newsis Journal</em><h2>Everyday grooming</h2><p>From a closer shave to caring for your hair, explore our step-by-step guides.</p><a className="shop-link" href={root + "/blog"}>Read the guides</a></div>
      </section>
    </div>
  </div>
}
