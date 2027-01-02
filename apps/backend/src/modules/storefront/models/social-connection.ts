import { model } from "@medusajs/framework/utils"

// Singleton Facebook/Instagram connection made through the admin
// "Connect Facebook" OAuth flow. Tokens are AES-256-GCM encrypted with a
// server-only key and are never returned to the admin frontend.
export const StorefrontSocialConnection = model.define("storefront_social_connection", {
  id: model.id({ prefix: "sfsc" }).primaryKey(),
  status: model.text(),
  page_id: model.text().nullable(),
  page_name: model.text().nullable(),
  ig_user_id: model.text().nullable(),
  ig_username: model.text().nullable(),
  page_token_enc: model.text().nullable(),
  user_token_enc: model.text().nullable(),
  pending_pages_enc: model.text().nullable(),
  token_expires_at: model.dateTime().nullable(),
  actor: model.text(),
})
