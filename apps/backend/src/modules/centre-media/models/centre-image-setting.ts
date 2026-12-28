import { model } from "@medusajs/framework/utils"

// Keep the upload policy independent of draft, scheduled and published content.
const CentreImageSetting = model.define("centre_image_setting", {
  id: model.id({ prefix: "sfimg" }).primaryKey(),
  revision: model.number().unique(),
  actor: model.text(),
  options: model.json(),
})

export default CentreImageSetting
