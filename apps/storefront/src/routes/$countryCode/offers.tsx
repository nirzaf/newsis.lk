import { createFileRoute } from "@tanstack/react-router"
import OffersPage from "@/pages/offers"
import { centreQuery } from "@/lib/centre/context"
import { destination, placedOffers } from "@/lib/centre/presentation"
import { pageHead } from "@/lib/seo/head"
import { webPage } from "@/lib/seo/structured-data"
import { getSiteUrl } from "@/lib/utils/site"

export const Route = createFileRoute("/$countryCode/offers")({
  head: ({ params, match }) => {
    const reading = match.context.queryClient.getQueryData(centreQuery.queryKey)
    const offers = placedOffers(reading?.snapshot.document.offers ?? [], { location: "offers" })
    return pageHead("offers", getSiteUrl(), params.countryCode, details => {
      if (!offers.length) return webPage(details)
      return webPage({ ...details, type: "CollectionPage", mainEntity: {
        "@type": "ItemList",
        numberOfItems: offers.length,
        itemListElement: offers.map((offer, index) => ({
          "@type": "ListItem", position: index + 1, name: offer.title,
          url: details.siteUrl + destination(offer, "/" + params.countryCode),
        })),
      } })
    })
  },
  headers: () => ({ "Cache-Control": "private, no-store" }),
  component: OffersPage,
})
