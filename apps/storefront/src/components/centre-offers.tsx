import { ArrowRight, ChevronLeft, ChevronRight } from "@medusajs/icons"
import { useLocation } from "@tanstack/react-router"
import { useEffect, useId, useRef, useState } from "react"
import { useCentre } from "@/lib/centre/context"
import { destination, placedOffers, type Placement } from "@/lib/centre/presentation"
import { colour, mediaLink } from "@/lib/centre/snapshot"
import type { Deal, Offer } from "@/lib/centre/types"
import { formatPrice, getPricePercentageDiff } from "@/lib/utils/price"
import { getCountryCodeFromPath } from "@/lib/utils/region"
import { Countdown, Coupon } from "@/components/centre-controls"

const money = (amount: number) => formatPrice({ amount, currency_code: "lkr" })
type Prices = NonNullable<Deal["prices"]>

// Catalogue thumbnails also come from ERPNext's public item files. Keep
// this separate from the stricter library allowlist for campaign artwork.
function catalogueImage(value?: string) {
  if (typeof value !== "string" || /[\\\u0000-\u001f]/.test(value)) return
  try {
    const url = new URL(value, "https://newsis.lk")
    if (url.username || url.password || !/\.(jpe?g|webp|png|avif|gif)$/i.test(url.pathname)) return
    const path = decodeURIComponent(url.pathname)
    if (path.includes("..") || path.includes("\\") || path.includes("//")) return
    if (url.origin === "https://erp.newsis.lk" && path.startsWith("/files/")) return url.href
    if (url.origin === "https://newsis.lk" && /^\/(images|assets|hero|wp-content\/uploads)\//.test(path))
      return value
    return mediaLink(value)
  } catch { return }
}

function ProductRail({ items, root, title }: { items: Prices; root: string; title: string }) {
  const rail = useRef<HTMLUListElement>(null)
  const id = useId()
  const [edges, setEdges] = useState({ start: true, end: true })
  useEffect(() => {
    const node = rail.current
    if (!node) return
    const measure = () => {
      const start = node.scrollLeft < 2
      const end = node.scrollLeft + node.clientWidth >= node.scrollWidth - 2
      setEdges(old => old.start === start && old.end === end ? old : { start, end })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    node.addEventListener("scroll", measure)
    measure()
    return () => {
      observer.disconnect()
      node.removeEventListener("scroll", measure)
    }
  }, [items])
  const move = (step: number) => {
    const node = rail.current
    if (node) node.scrollBy({ left: step * node.clientWidth * 0.85 })
  }
  return <div role="group" aria-roledescription="carousel" aria-label={title + " products"} className="centre-carousel">
    {!(edges.start && edges.end) && <div className="centre-paging">
      <button type="button" disabled={edges.start} aria-controls={id} aria-label="Previous products" onClick={() => move(-1)}><ChevronLeft /></button>
      <button type="button" disabled={edges.end} aria-controls={id} aria-label="Next products" onClick={() => move(1)}><ChevronRight /></button>
    </div>}
    <ul id={id} ref={rail} tabIndex={0} aria-label="Eligible products">
      {items.map(({ productId, title, thumbnail, handle, price, original, stock }) => {
        const image = catalogueImage(thumbnail)
        return <li key={productId}>
          <a href={root + "/products/" + encodeURIComponent(handle)}>
            {image && <img loading="lazy" decoding="async" src={image} width="176" height="176" alt="" />}
            <strong>{title}</strong>
            <span className="centre-prices"><del>{money(original)}</del> <b>{money(price)}</b></span>
            <span className="centre-saving">Save {money(original - price)} ({getPricePercentageDiff(original, price)}%)</span>
            {stock != null && Number.isSafeInteger(stock) && stock >= 0 && <small>{stock === 0 ? "Out of stock" : stock + " in stock"}</small>}
          </a>
        </li>
      })}
    </ul>
  </div>
}

function Campaign({ offer, root, compact, productId }: { offer: Offer; root: string; compact: boolean; productId?: string }) {
  const { deal } = offer
  const title = useId()
  const image = mediaLink(offer.image)
  // Price pairs are supplied by the promotion service. Never infer them from a banner percentage.
  const items = deal?.prices?.filter(item => (!productId || item.productId === productId)
    && item.handle && Number.isFinite(item.original) && Number.isFinite(item.price) && item.original > item.price && item.price >= 0)
  return <section className="centre-offer" aria-labelledby={title} data-flash={offer.flash || undefined}
    data-featured={offer.featured || undefined} data-desktop={offer.mobile === false || undefined}
    style={{ backgroundColor: colour(offer.background), color: colour(offer.color) }}>
    <div className="centre-offer-intro">
      <div>
        <h2 id={title}>{offer.title}</h2>
        {(offer.badge || offer.flash) && <span className="centre-badge">{offer.badge || "Flash sale"}</span>}
        {offer.subtitle && <p><strong>{offer.subtitle}</strong></p>}
        {offer.description && <p>{offer.description}</p>}
        {deal && <p className="centre-rule"><strong>{deal.label}</strong>{" "}
          {(offer.categoryIds?.length || offer.productIds?.length) ? "On selected products. " : ""}
          {deal.automatic ? "Applied automatically to eligible orders." : "Use code"}{" "}
          {!deal.automatic && deal.code && <Coupon key={deal.code} code={deal.code} />}</p>}
        {offer.endsAt && <Countdown end={offer.endsAt} />}
        {offer.terms && <details><summary>Offer terms</summary><p>{offer.terms}</p></details>}
        {(!compact || offer.cta) && <a className="shop-link" href={destination(offer, root)}>
          {offer.cta || "Shop now"} <ArrowRight aria-hidden />
        </a>}
      </div>
      {image && <img src={image} alt={offer.alt || ""} width="720" height="480" loading="lazy" decoding="async" />}
    </div>
    {!!items?.length && !compact && <ProductRail items={items} title={offer.title} root={root} />}
  </section>
}

export default function Offers(placement: Placement) {
  const { document } = useCentre()
  const root = "/" + (getCountryCodeFromPath(useLocation().pathname) || "lk")
  const offers = placedOffers(document.offers, placement)
  if (!offers.length) return null
  const compact = placement.location === "cart" || placement.location === "checkout"
  return <div className="centre-offers" data-placement={placement.location} data-compact={compact || undefined}>
    {offers.map(offer => <Campaign key={offer.id} offer={offer} root={root} compact={compact} productId={placement.productId} />)}
  </div>
}
