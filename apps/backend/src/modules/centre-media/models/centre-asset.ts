import { model } from "@medusajs/framework/utils"

// The File module stores the bytes and can only list files by known keys.
// Keep its opaque keys and URLs together, including older posters still in use.
const CentreAsset = model.define("centre_asset", {
  id: model.id({ prefix: "sfa" }).primaryKey(),
  name: model.text().searchable(),
  alt: model.text().searchable(),
  mime: model.text(),
  width: model.number(),
  height: model.number(),
  bytes: model.number(),
  duration: model.float().nullable(),
  focal_x: model.number().default(50),
  focal_y: model.number().default(50),
  files: model.json(),
  revision: model.number().default(1),
  created_by: model.text(),
  updated_by: model.text(),
})

export default CentreAsset
