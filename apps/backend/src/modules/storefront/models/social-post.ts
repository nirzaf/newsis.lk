import { model } from "@medusajs/framework/utils"

// Audit and idempotency record for Facebook/Instagram promotion posts.
// The unique key is a hash of offer, channel and exact post content, so a
// replayed publish returns the existing post instead of posting twice.
export const StorefrontSocialPost = model.define("storefront_social_post", {
  id: model.id({ prefix: "sfsp" }).primaryKey(),
  idempotency_key: model.text().unique(),
  offer_id: model.text(),
  channel: model.text(),
  status: model.text(),
  caption: model.text(),
  media_url: model.text().nullable(),
  link_url: model.text().nullable(),
  external_id: model.text().nullable(),
  external_url: model.text().nullable(),
  error: model.text().nullable(),
  attempts: model.number().default(0),
  actor: model.text(),
}).indexes([{ on: ["offer_id", "channel"] }])
