import { useParams } from "@tanstack/react-router"
import Offers from "@/components/centre-offers"
import { useCentre } from "@/lib/centre/context"
import { placedOffers } from "@/lib/centre/presentation"

export default function OffersPage() {
  const { countryCode } = useParams({ from: "/$countryCode/offers" })
  const { document, revision } = useCentre()
  const offers = placedOffers(document.offers, { location: "offers" })
  const root = "/" + countryCode
  return <div className="shop-width centre-offers-page">
    <nav className="crumbs" aria-label="Breadcrumb">
      <a href={root}>Home</a><span>/</span><span aria-current="page">Offers</span>
    </nav>
    <h1>Offers</h1>
    <Offers location="offers" />
    {!offers.some(offer => offer.mobile !== false) && <div className="centre-empty" data-mobile-only={offers.length > 0 || undefined}>
      <p>{revision < 0 ? "We couldn’t load the latest offers. Please check back soon." : "There are no offers available right now."}</p>
      <a className="shop-link" href={root + "/store"}>Browse all products</a>
    </div>}
  </div>
}
