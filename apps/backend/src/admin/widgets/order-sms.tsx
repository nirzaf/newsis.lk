import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { ArrowPath, ChatBubbleLeftRight } from "@medusajs/icons"
import Medusa from "@medusajs/js-sdk"
import { Button, Container, Heading, IconButton, StatusBadge, Text, usePrompt } from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { SmsStatus } from "../../lib/order-sms"

// Use the same build-time API origin and session as the dashboard.
declare const __BACKEND_URL__: string
const sdk = new Medusa({ baseUrl: __BACKEND_URL__ ?? "/", auth: { type: "session" } })

const states = {
  "Not sent": ["grey", "No confirmation SMS is recorded for this order."],
  Pending: ["orange", "Queued for sending. Delivery is pending."],
  Sending: ["orange", "Sending the confirmation to the customer."],
  Accepted: ["blue", "Accepted by Text.lk. Delivery has not been confirmed."],
  Delivered: ["green", "Delivery confirmed by Text.lk."],
  Failed: ["red", "Text.lk reported that the confirmation failed."],
  Review: ["orange", "Check the recipient and Text.lk log before taking further action."],
  Disabled: ["grey", "Order SMS is not configured."],
  "Awaiting sync": ["grey", "Waiting for the confirmed order to sync to ERPNext."],
  Inactive: ["grey", "Confirmation is unavailable for this order."],
} as const

const blocks = {
  changed: "Order details changed. Check the ERPNext order.",
  inactive: "This order is no longer active.",
  recipient: "Check the shipping mobile number in both systems.",
  permission: "An authorized staff member must send this confirmation.",
}

type Order = { id: string; display_id: number }

function Confirmation({ order }: { order: Order }) {
  const prompt = usePrompt()
  const client = useQueryClient()
  const key = ["order-confirmation-sms", order.id]
  const path = "/admin/orders/" + encodeURIComponent(order.id) + "/confirmation-sms"
  const status = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => sdk.client.fetch<SmsStatus>(path, { signal }),
    retry: false,
    refetchInterval: ({ state }) => ["Pending", "Sending", "Awaiting sync"].includes(state.data?.state ?? "")
      ? 15000 : state.data?.state === "Accepted" ? 60000 : false,
  })
  const request = useMutation({
    mutationFn: (revision: string) => sdk.client.fetch<SmsStatus>(path, { method: "POST", body: { revision } }),
    retry: false,
    onMutate: () => client.cancelQueries({ queryKey: key }),
    onSuccess: (result) => client.setQueryData(key, result),
    onError: () => client.invalidateQueries({ queryKey: key }),
  })
  const sms = status.data
  const busy = status.isFetching || request.isPending
  const action = sms?.state === "Failed" ? "Resend SMS" : "Send confirmation"
  const actionable = sms?.state === "Failed" || sms?.state === "Not sent"

  async function send() {
    if (busy || !sms?.revision || !sms.suffix || !actionable) return
    const confirmed = await prompt({
      title: action + "?",
      description: "Send an order confirmation for #" + order.display_id + " to the mobile ending in " +
        sms.suffix + "? This will send one SMS to the customer.",
      confirmText: action, cancelText: "Cancel", variant: "confirmation",
    })
    if (confirmed) request.mutate(sms.revision)
  }

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between gap-2 px-6 py-4">
        <Heading level="h2" className="flex items-center gap-2">
          <ChatBubbleLeftRight className="text-ui-fg-subtle" /> Order confirmation SMS
        </Heading>
        <IconButton size="small" variant="transparent" aria-label="Refresh SMS status"
          title="Refresh SMS status" disabled={busy} onClick={() => { request.reset(); void status.refetch() }}>
          <ArrowPath className={status.isFetching ? "animate-spin" : ""} />
        </IconButton>
      </div>
      <div className="flex flex-col gap-3 px-6 py-4" aria-live="polite" aria-busy={busy}>
        {status.isError || !sms ? (
          <Text size="small" className="text-ui-fg-subtle">
            {status.isError ? "SMS status unavailable. Refresh to try again." : "Checking SMS status…"}
          </Text>
        ) : <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <StatusBadge color={states[sms.state][0]}>
              {sms.state === "Pending" ? "Queued" : sms.state === "Review" ? "Needs review" : sms.state}
            </StatusBadge>
            {sms.suffix && <Text size="small" className="text-ui-fg-subtle">+94 •• ••• {sms.suffix}</Text>}
          </div>
          <Text size="small" className="text-ui-fg-subtle">{states[sms.state][1]}</Text>
          {sms.updated && <Text size="xsmall" className="text-ui-fg-muted">
            {sms.attempts} {sms.attempts === 1 ? "attempt" : "attempts"} · Updated {sms.updated.slice(0, 16)} SLST
          </Text>}
          {actionable && sms.block && <Text size="small">{blocks[sms.block]}</Text>}
          {request.isError && <Text size="small" className="text-ui-fg-error">
            Request unconfirmed. Refresh the status before trying again.
          </Text>}
          {actionable && sms.revision && sms.suffix && !request.isError &&
            <Button size="small" variant="secondary" className="self-start" disabled={busy}
              isLoading={request.isPending} onClick={send}>{action}</Button>}
        </>}
      </div>
    </Container>
  )
}

export default function OrderSms({ data }: { data: Order }) {
  return <Confirmation key={data.id} order={data} />
}

export const config = defineWidgetConfig({ zone: "order.details.side.before" })
