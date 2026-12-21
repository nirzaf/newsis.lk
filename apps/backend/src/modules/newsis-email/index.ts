import { AbstractNotificationProviderService, ModuleProvider, Modules } from "@medusajs/framework/utils"
import type { ProviderSendNotificationDTO } from "@medusajs/framework/types"
import { submit } from "../../lib/mail"

class NewsisEmail extends AbstractNotificationProviderService {
  static identifier = "usesend"

  async send(notification: ProviderSendNotificationDTO) {
    const content = notification.content
    if (!content?.subject || !(content.text || content.html)) throw Error("Email content required")
    const attachments = notification.attachments?.map(({filename,content})=>({filename,content}))
    const key = notification.provider_data?.key
    return submit(notification.to, {...content,attachments}, typeof key === "string" ? key : undefined)
  }
}
export default ModuleProvider(Modules.NOTIFICATION, {services: [NewsisEmail]})
