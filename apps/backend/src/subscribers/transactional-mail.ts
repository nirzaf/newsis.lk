import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { digest, render, sender, submit } from "../lib/mail"

const messages: Record<string, [string,string]> = {
  "order.placed": ["Order received","Thank you for ordering from Newsis. We’ve received your order."],
  "order.canceled": ["Order cancelled","Your order has been cancelled."],
  "order.completed": ["Order completed","Your order is complete. Thank you for choosing Newsis."],
  "order.fulfillment_created": ["Preparing your order","We’re preparing items for your order."],
  "order.fulfillment_canceled": ["Fulfilment cancelled","A fulfilment for this order has been cancelled. Contact us for details."],
  "order.return_requested": ["Return requested","We’ve received your return request."],
  "order.return_received": ["Return received","We’ve received the returned items."],
  "order.claim_created": ["Claim opened","We’ve opened a claim for this order."],
  "order.exchange_created": ["Exchange created","We’ve recorded an exchange for this order."],
  "order.transfer_requested": ["Order transfer requested","A transfer of this order has been requested. Contact us if you did not expect this."],
  "order-edit.requested": ["Order change requested","A change to your order has been requested. Please contact us if you have any questions."],
  "order-edit.confirmed": ["Order updated","The requested changes to your order have been confirmed."],
  "order-edit.canceled": ["Order change cancelled","The requested changes to your order have been cancelled."],
  "shipment.created": ["Order dispatched","Items from your order are on their way."],
  "delivery.created": ["Delivery confirmed","Your shipment has been marked as delivered."],
  "payment.captured": ["Payment received","We’ve received a payment for your order."],
  "payment.refunded": ["Refund issued","A refund has been issued for your order. Processing time depends on your payment provider."]
}
export const config: SubscriberConfig = {
  event: [...Object.keys(messages),"customer.created","auth.password_reset","auth.verification_requested","invite.created","invite.resent"],
  context: {subscriberId: "newsis-transactional-mail"}
}

const account = "https://newsis.lk/lk/account"
const admin = "https://admin.newsis.lk/app"
type Payload = {id: string; order_id?: string; fulfillment_id?: string; return_id?: string;
  claim_id?: string; exchange_id?: string; order_change_id?: string; actions?: unknown[]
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
    await submit(d.entity_id, render("Newsis email verification",
      "Your verification code is "+d.code+". Do not share this code. If you did not request it, ignore this message.",
      account,"My account"),digest(name+d.entity_id+d.code+d.expires_at))
    return
  }
  if (name === "auth.password_reset") {
    if (!d.token || !d.entity_id || !["customer","user"].includes(d.actor_type || "")) return
    const url = (d.actor_type === "user" ? admin+"/reset-password?token=" : account+"#reset=") + encodeURIComponent(d.token)
    await submit(d.entity_id,render("Reset your Newsis password","Use the link below to choose a new password. If you did not request this, ignore this email.",url,"Reset password"),digest(name+d.token))
    return
  }
  if (name.startsWith("invite.")) {
    const invite = await db("invite").where({id:d.id,accepted:false}).whereNull("deleted_at").first()
    if (!invite?.token) return
    await submit(invite.email,render("Newsis team invitation","You’ve been invited to manage Newsis on QTS Commerce.",admin+"/invite?token="+encodeURIComponent(invite.token),"Accept invitation"),digest(name+invite.token))
    return
  }
  async function send(to: string, id: string, subject: string, text: string) {
    const key = digest(name+":"+id+":"+to)
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to, from: sender, channel:"email", template:name, trigger_type:name,
      content:render(subject,text,account,"My account"), provider_data:{key}, idempotency_key:key
    })
  }
  if (name === "customer.created") {
    const customer = await db("customer").where({id:d.id,has_account:true}).whereNull("deleted_at").first()
    if (customer?.email) await send(customer.email,d.id,"Welcome to Newsis","Your Newsis account is ready. Sign in to view your orders and manage your details.")
    return
  }
  let id = d.order_id || d.id
  let eventId = d.return_id || d.fulfillment_id || d.exchange_id || d.claim_id || d.order_change_id ||
    (d.actions ? digest(id+JSON.stringify(d.actions)) : d.id || id)
  let extra = ""
  if (name.startsWith("payment.")) {
    const link = await db("payment as p").join("order_payment_collection as l","p.payment_collection_id","l.payment_collection_id")
      .where("p.id",d.id).whereNull("l.deleted_at").select("l.order_id","p.currency_code").first()
    if (!link) return
    id = link.order_id
    const entries = await db(name==="payment.captured" ? "capture" : "refund").where({payment_id:d.id}).whereNull("deleted_at").orderBy("created_at","desc")
    if (!entries.length) return
    eventId = entries[0].id
    extra = "\nAmount: "+link.currency_code.toUpperCase()+" "+Number(entries[0].amount).toFixed(2)
  }
  if (name==="shipment.created" || name==="delivery.created") {
    const link = await db("order_fulfillment").where({fulfillment_id:d.id}).whereNull("deleted_at").first()
    if (!link) return
    id = link.order_id
    const labels = await db("fulfillment_label").where({fulfillment_id:d.id}).whereNull("deleted_at").pluck("tracking_number")
    if (labels.length) extra = "\nTracking: "+labels.join(", ")
  }
  if (!id) return
  const order = await db("order").where({id}).whereNull("deleted_at").first()
  if (!order?.email || order.no_notification || order.is_draft_order) return
  const [title,body] = messages[name]
  await send(order.email,eventId,"Newsis #"+order.display_id+" · "+title,body+"\nOrder #"+order.display_id+extra)
}
