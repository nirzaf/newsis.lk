import { MedusaService } from "@medusajs/framework/utils"
import { StorefrontRevision, StorefrontAccess } from "./models/revision"

export default class StorefrontService extends MedusaService({
  StorefrontRevision, StorefrontAccess,
}) {}
