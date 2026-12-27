import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { getOrderDetailWorkflow } from "@medusajs/medusa/core-flows"
import { digest, sender, submit } from "../lib/mail"
import type { Row } from "../lib/email-layout"
import {
  amount, dateInColombo, invitation, orderEmail, orderMessages, reset, verification, welcome,
  type Edit, type OrderEmailData,
} from "../lib/transactional-email"

export const config: SubscriberConfig = {
  event: [...Object.keys(orderMessages),"customer.created","auth.password_reset","auth.verification_requested","invite.created","invite.resent"],
  context: {subscriberId: "newsis-transactional-mail"}
}

type Payload = {id: string; order_id?: string; fulfillment_id?: string; return_id?: string;
  claim_id?: string; exchange_id?: string; order_change_id?: string; actions?: Edit[]
  entity_type?: string; code?: string; expires_at?: string;
  no_notification?: boolean; actor_type?: string; entity_id?: string; token?: string}

export default async function notify({event,container}: SubscriberArgs<Payload>) {
  const {data:d,name} = event
  if (!process.env.NEWSIS_MAIL_TOKEN || d.no_notification) return
  const db = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  // Do not persist one-time links in notification history.
  if (name === "auth.verification_requested") {
    if (d.entity_type !== "email" || !d.entity_id || !d.code) return
    if (d.expires_at && Date.parse(d.expires_at) <= Date.now()) return
    await submit(d.entity_id, verification(d.code, d.expires_at), digest(name+d.entity_id+d.code+d.expires_at))
    return
  }
  if (name === "auth.password_reset") {
    if (!d.token || !d.entity_id || !["customer","user"].includes(d.actor_type || "")) return
    await submit(d.entity_id, reset(d.token, d.actor_type === "user"), digest(name+d.token))
    return
  }
  if (name.startsWith("invite.")) {
    const invite = await db("invite").where({id:d.id,accepted:false}).whereNull("deleted_at").first()
    if (!invite?.token || (invite.expires_at && +new Date(invite.expires_at) <= Date.now())) return
    await submit(invite.email, invitation(invite.token, invite.expires_at, name === "invite.resent"), digest(name+invite.token))
    return
  }
  async function send(to: string, id: string, content: ReturnType<typeof welcome>) {
    const key = digest(name+":"+id+":"+to)
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to, from: sender, channel:"email", template:name, trigger_type:name,
      content, provider_data:{key}, idempotency_key:key
    })
  }
  if (name === "customer.created") {
    const customer = await db("customer").where({id:d.id,has_account:true}).whereNull("deleted_at").first()
    if (customer?.email) await send(customer.email, d.id, welcome(customer.first_name))
    return
  }
  let id = d.order_id || d.id
  let eventId = d.return_id || d.fulfillment_id || d.exchange_id || d.claim_id || d.order_change_id ||
    (d.actions ? digest(id+JSON.stringify(d.actions)) : d.id || id)
  const extra: Row[] = []
  if (name.startsWith("payment.")) {
    const link = await db("payment as p").join("order_payment_collection as l","p.payment_collection_id","l.payment_collection_id")
      .where("p.id",d.id).whereNull("l.deleted_at").select("l.order_id","p.currency_code").first()
    if (!link) return
    id = link.order_id
    const entries = await db(name==="payment.captured" ? "capture" : "refund").where({payment_id:d.id}).whereNull("deleted_at").orderBy("created_at","desc")
    if (!entries.length) return
    eventId = entries[0].id
    const value = amount(entries[0].amount, link.currency_code)
    if (value) extra.push([name === "payment.captured" ? "Payment received" : "Refund issued", value])
    const date = dateInColombo(entries[0].created_at)
    if (date) extra.push(["Processed", date])
  }
  const parcel = name === "shipment.created" || name === "delivery.created" ? d.id : undefined
  if (parcel) {
    const link = await db("order_fulfillment").where({fulfillment_id:d.id}).whereNull("deleted_at").first()
    if (!link) return
    id = link.order_id
    const labels = await db("fulfillment_label").where({fulfillment_id:d.id}).whereNull("deleted_at").pluck("tracking_number")
    const tracking = [...new Set<string>(labels.filter(Boolean))]
    for (const number of tracking.slice(0, 5)) extra.push(["Tracking number", number.slice(0, 100)])
    if (tracking.length > 5) extra.push(["Other parcels", String(tracking.length - 5)])
  }
  if (!id || !Object.hasOwnProperty.call(orderMessages, name)) return
  // Use Medusa’s current order version and computed totals, including adjustments and taxes.
  // Never use event payloads to select the recipient or surface private order notes.
  const { result } = await getOrderDetailWorkflow(container).run({
    input: {
      order_id: id,
      fields: [
        "id", "display_id", "created_at", "email", "is_draft_order", "no_notification",
        "customer_id", "customer.id", "customer.has_account", "customer.email",
        "currency_code", "total", "item_total", "tax_total", "shipping_total", "discount_total",
        "items.id", "items.title", "items.product_title", "items.variant_title", "items.quantity",
        "items.total", "items.detail.quantity", "items.tax_lines.*", "items.adjustments.*",
        "shipping_address.city", "shipping_methods.name", "shipping_methods.tax_lines.*",
        "shipping_methods.adjustments.*", "credit_lines.*",
        ...(parcel ? ["fulfillments.items.line_item_id"] : []),
      ],
    },
  })
  const order: OrderEmailData = result
  if (order?.id !== id || !order.email || order.no_notification || order.is_draft_order) return
  await send(order.email, eventId, orderEmail(name, order, extra, d.actions, parcel))
}
