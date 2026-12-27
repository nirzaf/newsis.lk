import type { SubscriberConfig } from "@medusajs/framework"
import { invalidateStorefront } from "../lib/centre-public"

export const config: SubscriberConfig = { event: "storefront_revision.created" }

export default async function revisionCreated() {
  invalidateStorefront()
}
