import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { Navigate, useLocation } from "react-router-dom"
import { forPath } from "../guides/catalog"
import { ContextGuide } from "../guides/guide"
import type {} from "@medusajs/admin-shared"

// Dashboard 2.25 renders this prefix but omits it from the shared union.
declare module "@medusajs/admin-shared" {
  interface InjectionZoneRegistry {
    "translation.list": true
  }
}

export default function PageGuide() {
  const { pathname } = useLocation()
  const path = pathname.replace(/^\/app\//, "/").replace(/\/$/, "")
  if (path === "/products/create") return <Navigate replace to="/catalogue-editor" />
  const edit = path.match(/^\/products\/(prod_[a-zA-Z0-9]+)\/(edit|media)$/)
  if (edit) return <Navigate replace to={"/catalogue-editor?id=" + edit[1]} />
  const area = forPath(pathname)
  return area ? <ContextGuide key={area.path} area={area} /> : null
}

export const config = defineWidgetConfig({
  zone: [
    "api_key.details",
    "api_key.list",
    "audit_log.details",
    "audit_log.list",
    "campaign.details",
    "campaign.list",
    "customer_group.details",
    "customer_group.list",
    "customer.details",
    "customer.list",
    "draft_order.details",
    "draft_order.list",
    "inventory_item.details",
    "inventory_item.list",
    "location.details",
    "location.list",
    "order.details",
    "order.list",
    "policy.details",
    "policy.list",
    "price_list.details",
    "price_list.list",
    "product_category.details",
    "product_category.list",
    "product_collection.details",
    "product_collection.list",
    "product_option_value.details",
    "product_option.details",
    "product_option.list",
    "product_tag.details",
    "product_tag.list",
    "product_type.details",
    "product_type.list",
    "product_variant.details",
    "product.details",
    "product.list",
    "profile.details",
    "promotion.details",
    "promotion.list",
    "property_label.list",
    "refund_reason.list",
    "region.details",
    "region.list",
    "reservation.details",
    "reservation.list",
    "return_reason.list",
    "role.details",
    "role.list",
    "sales_channel.details",
    "sales_channel.list",
    "search.list",
    "shipping_option_type.details",
    "shipping_option_type.list",
    "shipping_profile.details",
    "shipping_profile.list",
    "store.details",
    "tax.details",
    "tax.list",
    "translation.list",
    "user.details",
    "user.list",
    "workflow.details",
    "workflow.list",
  ],
})
