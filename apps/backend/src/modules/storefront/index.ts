import { Module } from "@medusajs/framework/utils"
import StorefrontService from "./service"
export const STOREFRONT = "storefrontCentre"
export default Module(STOREFRONT, {service:StorefrontService})
