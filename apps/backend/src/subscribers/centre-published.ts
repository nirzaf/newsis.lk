import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { invalidateStorefront } from "../lib/centre-public"
import { readVersion, service } from "../lib/centre"
import { autoPostPublished, socialConfig } from "../lib/social-posting"
import { resolveSocialConfig } from "../lib/social-connection"
import type { Document } from "../centre/types"

export const config: SubscriberConfig = { event: "storefront_revision.created" }

export default async function revisionCreated({ container }: SubscriberArgs) {
  invalidateStorefront()
  if (!socialConfig().autoPost) return
  try {
    const rows = await service(container).listStorefrontRevisions({}, {
      order: { revision: "DESC" }, take: 2,
    })
    const [current, previous] = rows
    if (!current) return
    const live = (row?: { live: unknown }) => row?.live as Document | undefined
    const currentLive = live(current) ?? (await readVersion(container)).live
    const previousLive = live(previous) ?? currentLive
    await autoPostPublished(container, current.actor, previousLive, currentLive, await resolveSocialConfig(container))
  } catch (error) {
    // A social failure must never fail storefront publication. The failed
    // attempt is recorded on the social post row for retry from admin.
    console.warn("Social auto-post check failed",
      error instanceof Error ? error.message : "unknown error")
  }
}
