import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

const revision = z.string().regex(/^[a-f0-9]{64}$/)
export const requestSmsBody = z.object({ revision }).strict()

// Never forward provider payloads, ERP exceptions or unmasked contact details.
const result = z.object({
  state: z.enum(["Disabled", "Awaiting sync", "Not sent", "Pending", "Sending",
    "Accepted", "Delivered", "Failed", "Review", "Inactive"]),
  suffix: z.string().regex(/^\d{4}$/).nullable(),
  attempts: z.number().int().nonnegative(),
  updated: z.string().regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/).nullable(),
  revision: revision.nullable(),
  block: z.enum(["inactive", "recipient", "changed", "permission"]).nullable(),
})
export type SmsStatus = z.infer<typeof result>
export type SmsRequest = { id: string; actor: string; revision?: string }

const method = "https://portal.newsis.lk/api/method/newsis_field_sales.order_sms.confirmation"

export async function orderSms(container: MedusaContainer, { id, actor, revision }: SmsRequest): Promise<SmsStatus> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: [order] } = await query.graph({
    entity: "order",
    fields: ["id", "display_id", "is_draft_order", "status", "total", "currency_code", "shipping_address.phone"],
    filters: { id },
  })
  if (!order || order.id !== id) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found")

  const token = process.env.NEWSIS_SMS_ERP_TOKEN
  const inactive = order.is_draft_order || order.currency_code !== "lkr" ||
    !["pending", "completed"].includes(order.status)
  if (!token || inactive) {
    if (revision) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Order confirmation unavailable")
    return { state: inactive ? "Inactive" : "Disabled", suffix: null, attempts: 0, updated: null,
      block: null, revision: null }
  }

  const response = await fetch(method, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(6000),
    headers: { Authorization: "token " + token, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      order_id: id, display_id: String(order.display_id), status: order.status,
      actor, total: String(order.total), phone: order.shipping_address?.phone || "", revision,
    }),
  }).catch(() => null)

  if (response?.status === 409) throw new MedusaError(MedusaError.Types.CONFLICT, "Refresh SMS status")
  if (response?.status === 403) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "SMS access denied")
  const data = response?.ok ? await response.json().catch(() => null) : null
  const parsed = result.safeParse(data?.message)
  if (!parsed.success || (revision && parsed.data.state !== "Pending")) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Could not confirm SMS status")
  }
  const sms = parsed.data
  if (sms.block || !["Failed", "Not sent"].includes(sms.state)) sms.revision = null
  return sms
}
