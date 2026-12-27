import { model } from "@medusajs/framework/utils"

// An append-only revision is also the audit entry. A unique version makes
// compare-and-swap atomic across workers, including the first publication.
export const StorefrontRevision = model.define("storefront_revision", {
  id: model.id({prefix:"sfr"}).primaryKey(),
  revision: model.number().unique(),
  action: model.text(),
  actor: model.text(),
  reason: model.text(),
  draft: model.json(),
  live: model.json(),
  scheduled: model.json().nullable(),
  scheduled_at: model.dateTime().nullable(),
})

// Keep privileges out of the user-editable profile metadata.
export const StorefrontAccess = model.define("storefront_access", {
  id: model.id({prefix:"sfaudit"}).primaryKey(),
  revision: model.number().unique(),
  actor: model.text(),
  subject: model.text(),
  previous: model.text(),
  role: model.text(),
}).indexes([{on:["subject","revision"]}])
