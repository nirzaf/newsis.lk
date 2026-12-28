import { MedusaService } from "@medusajs/framework/utils"
import CentreAsset from "./models/centre-asset"
import CentreImageSetting from "./models/centre-image-setting"

export default class CentreMediaService extends MedusaService({ CentreAsset, CentreImageSetting }) {}
