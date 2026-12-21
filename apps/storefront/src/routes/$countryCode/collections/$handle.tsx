import { createFileRoute, notFound } from "@tanstack/react-router"
import { Collection } from "@/pages/collection"
import { getRegion } from "@/lib/data/regions"
import { sdk } from "@/lib/utils/sdk"

import { sanitize } from "@/lib/utils/sanitize"

export const Route = createFileRoute("/$countryCode/collections/$handle")({
  loader: async ({ params }) => {
    const region = await getRegion({ country_code: params.countryCode })

    if (!region) {
      throw notFound()
    }

    // Fetch collection by handle
    const { collections } = await sdk.store.collection.list({
      fields: "id,title,handle,metadata",
      handle: params.handle,
    })

    const collection = collections?.[0]

    if (!collection) {
      throw notFound()
    }



    return sanitize({
      collection,
      region,

    })
  },
  head: ({ loaderData }) => {
    const collection = loaderData?.collection
    return {
      meta: [
        {
          title: collection?.title
            ? `${collection.title} - Newsis`
            : "Collection - Newsis",
        },
        {
          name: "description",
          content: `Shop ${collection?.title || "collection"} at Newsis`,
        },
      ],
    }
  },
  component: function CollectionPage() {
    const { collection, region } = Route.useLoaderData()
    return <Collection collection={collection} region={region} />
  },
})
