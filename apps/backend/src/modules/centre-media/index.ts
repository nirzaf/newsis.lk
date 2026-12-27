import { Module } from "@medusajs/framework/utils"
import CentreMediaService from "./service"

export const CENTRE_MEDIA = "centreMedia"
export default Module(CENTRE_MEDIA, { service: CentreMediaService })
