import { defineRouteConfig } from "@medusajs/admin-sdk"
import { BookOpen } from "@medusajs/icons"
import { GuideLibrary } from "../../guides/guide"

export const config = defineRouteConfig({ label: "Guides", icon: BookOpen })
export default GuideLibrary
