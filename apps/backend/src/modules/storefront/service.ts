import { MedusaService } from "@medusajs/framework/utils"
import { StorefrontRevision, StorefrontAccess } from "./models/revision"
import { StorefrontSocialPost } from "./models/social-post"
import { StorefrontSocialConnection } from "./models/social-connection"

export default class StorefrontService extends MedusaService({
  StorefrontRevision, StorefrontAccess, StorefrontSocialPost, StorefrontSocialConnection,
}) {}
