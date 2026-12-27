import { useId, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, FocusModal, Input, Label, Text, toast, usePrompt } from "@medusajs/ui"
import type { Offer } from "../../centre/types"
import type { DealInput } from "../../lib/centre-deal-rules"
import type { DealOption } from "../../lib/centre-deals"
import { Catalogue } from "../centre/Catalogue"
import { endpoint, sdk, useDelayed } from "../centre/client"
import { DateField, Field, Hint, Numeric, Pick, Toggle } from "../centre/fields"
import { dateLabel } from "../centre/model"

const path = endpoint + "/deals"
const key = ["storefront-centre", "deals"]
type Props = { offer: Offer; onChange: (offer: Offer) => void; canPublish: boolean }
type Results = { deals: DealOption[] }
const kinds = { percentage: "Percentage", fixed: "Fixed amount per item", buyget: "Buy X Get Y", shipping: "Free shipping" }

function Amount({ label, value, change, percentage = false }: {
  label: string; value?: number; change: (value?: number) => void; percentage?: boolean
}) {
  const id = useId()
  return <div className="nc-field">
    <Label htmlFor={id} size="small">{label}</Label>
    <Input id={id} type="number" min={0.01} max={percentage ? 100 : 100000000} step="0.01"
      value={value ?? ""} onChange={e => change(e.target.value ? e.target.valueAsNumber : undefined)} />
  </div>
}

function Create({ offer, link, close }: { offer: Offer; link: (deal: DealOption) => void; close: () => void }) {
  const [data, update] = useState<DealInput>(() => ({
    code: "", name: offer.name, kind: "percentage", automatic: true, flash: offer.flash,
    startsAt: offer.startsAt || undefined, endsAt: offer.endsAt || undefined,
    productIds: offer.productIds ?? [], categoryIds: offer.categoryIds ?? [], buyProductIds: [],
  }))
  const [dirty, setDirty] = useState(false)
  const prompt = usePrompt()
  const client = useQueryClient()
  const create = useMutation({
    mutationFn: () => sdk.client.fetch<{ deal: DealOption }>(path, { method: "POST", body: data }),
    retry: false,
    onSuccess({ deal }) {
      client.invalidateQueries({ queryKey: key })
      client.setQueryData([...key, "id", deal.id], { deals: [deal] })
      link(deal)
      toast.success("Promotion linked. Publish this offer to make the discount available.")
    },
  })
  function set(patch: Partial<DealInput>) {
    if (create.isPending) return
    create.reset()
    setDirty(true)
    update(d => ({ ...d, ...patch }))
  }
  async function cancel() {
    if (!create.isPending && (!dirty || await prompt({ title: "Discard promotion settings?",
      description: "This will close the form without creating a promotion.", confirmText: "Discard", cancelText: "Keep editing" }))) close()
  }
  const groups = useQuery({
    queryKey: ["storefront-centre", "groups"],
    queryFn: () => sdk.admin.customerGroup.list({ fields: "id,name", limit: 100 }), retry: false,
  })
  const shipping = data.kind === "shipping", bundle = data.kind === "buyget"
  const targeted = data.productIds.length + data.categoryIds.length > 0
  const issue = !data.name.trim() ? "Enter the campaign name."
    : !/^[A-Z0-9][A-Z0-9_-]{1,49}$/.test(data.code) ? "Enter a unique code of 2–50 letters, numbers, hyphens or underscores."
    : !shipping && (!data.value || data.value < 0 || (data.kind !== "fixed" && data.value > 100)) ? "Enter a valid discount."
    : data.flash && (!data.startsAt || !data.endsAt) ? "Choose both flash sale dates."
    : data.endsAt && Date.parse(data.endsAt) <= (data.startsAt ? Date.parse(data.startsAt) : Date.now()) ? "Check the campaign end time."
    : (bundle || data.flash) && !targeted ? "Choose a product or category to discount."
    : bundle && (!data.buyProductIds.length || !data.buyQuantity || !data.getQuantity) ? "Choose the qualifying products and quantities."
    : data.maxQuantity && data.purchaseLimit && data.maxQuantity > data.purchaseLimit ? "Discounted units exceed the purchase limit."
    : undefined
  return <FocusModal open onOpenChange={open => { if (!open) void cancel() }}>
    <FocusModal.Content className="nc-root">
      <FocusModal.Header><FocusModal.Title>Create a Medusa promotion</FocusModal.Title></FocusModal.Header>
      <FocusModal.Body className="overflow-auto">
        <div className="nc-selection nc-stack">
          <FocusModal.Description>Creates a campaign in Medusa. Redemption requires a live linked offer and an active campaign. Times are in Colombo.</FocusModal.Description>
          <div className="nc-pair">
            <Field label="Campaign name" maxLength={120} value={data.name} change={name => set({ name })} />
            <Field label={data.automatic ? "Promotion code" : "Coupon code"} maxLength={50} value={data.code} change={code => set({ code: code.toUpperCase() })} />
            <DateField label="Starts" value={data.startsAt} change={startsAt => set({ startsAt })} />
            <DateField label="Ends" value={data.endsAt} change={endsAt => set({ endsAt })} />
            <Pick<string> label="Discount type" value={data.kind}
              options={data.flash ? { percentage: kinds.percentage, fixed: kinds.fixed } : kinds}
              change={kind => set({ kind: kind as DealInput["kind"], value: kind === "buyget" ? 100 : undefined, buyProductIds: [],
                buyQuantity: kind === "buyget" ? 1 : undefined, getQuantity: kind === "buyget" ? 1 : undefined,
                perOrder: undefined, maxQuantity: undefined, purchaseLimit: undefined })} />
            {data.kind === "fixed" && <Toggle label="Cap the discount per order" value={!!data.perOrder}
              change={perOrder => set({ perOrder, maxQuantity: undefined })} />}
            {!shipping && <Amount label={data.perOrder ? "Maximum discount per order (LKR)" : data.kind === "fixed" ? "Discount per unit (LKR)" : "Discount (%)"}
              percentage={data.kind !== "fixed"} value={data.value} change={value => set({ value })} />}
          </div>
          <Toggle label="Apply automatically" value={data.automatic} change={automatic => set({ automatic })} />
          <Hint>{data.automatic ? "Customers do not enter this code." : "Customers must enter the exact code in their cart."} Only one Centre discount can apply. Other Medusa discounts take priority.</Hint>
          {bundle && <>
            <Text weight="plus" size="small">Products to buy</Text>
            <Catalogue kind="products" ids={data.buyProductIds} change={buyProductIds => set({ buyProductIds })} />
            <div className="nc-pair">
              <Numeric label="Buy quantity" min={1} value={data.buyQuantity} change={buyQuantity => set({ buyQuantity })} />
              <Numeric label="Reward quantity" min={1} value={data.getQuantity} change={getQuantity => set({ getQuantity })} />
            </div>
            <Hint>Use 100% for a free gift. Customers must add the qualifying and reward items to the cart.</Hint>
          </>}
          <Text weight="plus" size="small">{bundle ? "Reward items" : shipping ? "Cart must contain" : "Eligible items"}</Text>
          <Catalogue kind="products" ids={data.productIds} change={productIds => set({ productIds })} />
          <Catalogue kind="categories" ids={data.categoryIds} change={categoryIds => set({ categoryIds })} />
          <Hint>{targeted ? "If both are selected, products must belong to a selected category." : "No selection includes all eligible products."}</Hint>
          <div className="nc-pair">
            <Pick label="Eligible customers" options={{ all: "All customers", ...Object.fromEntries((groups.data?.customer_groups ?? []).map(g => [g.id, g.name])) }}
              value={data.groupId || "all"} change={(v: string) => set({ groupId: v === "all" ? undefined : v })} />
            <Amount label="Minimum subtotal (LKR)" value={data.minimum} change={minimum => set({ minimum })} />
            {!shipping && <>
              <Numeric label="Purchase limit per order" min={1} tip="Buying more eligible units removes this discount." value={data.purchaseLimit} change={purchaseLimit => set({ purchaseLimit })} />
              {!data.perOrder && <Numeric label="Maximum discounted units" min={1} value={data.maxQuantity} fallback={bundle ? data.getQuantity : undefined} change={maxQuantity => set({ maxQuantity })} />}
            </>}
            <Numeric label="Total redemptions" min={1} value={data.limit} change={limit => set({ limit })} />
            <Amount label="Campaign discount budget (LKR)" value={data.budget} change={budget => set({ budget })} />
          </div>
          {groups.isError && <Hint error>Customer groups are unavailable. Retry before creating a restricted discount.</Hint>}
          <Hint>A fixed order discount is shared across qualifying items. Blank limits are unrestricted. Buy X Get Y defaults to one set of rewards per cart.</Hint>
        </div>
      </FocusModal.Body>
      <FocusModal.Footer className="flex-wrap">
        {(issue || create.isError) && <div className="mr-auto" role={create.isError ? "alert" : "status"}>
          <Hint error={create.isError}>{issue || create.error?.message || "Check the promotion settings and try again."}</Hint>
        </div>}
        <Button type="button" variant="secondary" size="small" disabled={create.isPending} onClick={cancel}>Cancel</Button>
        <Button type="button" size="small" isLoading={create.isPending} disabled={!!issue || create.isPending}
          onClick={() => create.mutate()}>Create and link</Button>
      </FocusModal.Footer>
    </FocusModal.Content>
  </FocusModal>
}

export default function DealPicker({ offer, onChange, canPublish }: Props) {
  const [creating, setCreating] = useState(false)
  const [filter, setFilter] = useState("")
  const q = useDelayed(filter.trim())
  const selected = useQuery({
    queryKey: [...key, "id", offer.promotionId], enabled: !!offer.promotionId,
    queryFn: ({ signal }) => sdk.client.fetch<Results>(path, { query: { id: offer.promotionId }, signal }), retry: false,
  })
  const choices = useQuery({
    queryKey: [...key, "search", q],
    queryFn: ({ signal }) => sdk.client.fetch<Results>(path, { query: { q: q || undefined }, signal }), retry: false,
  })
  function link(d: DealOption) {
    onChange({ ...offer, promotionId: d.id, productIds: d.productIds, categoryIds: d.categoryIds,
      startsAt: d.startsAt, endsAt: d.endsAt })
    setCreating(false)
    setFilter("")
  }
  const deal = selected.data?.deals[0]
  return <div className="nc-stack">
    {deal ? <>
      <Text size="small" weight="plus">{deal.code} · {deal.automatic ? "Automatic" : "Coupon"} · {deal.label}</Text>
      <Hint>{deal.campaign} · {dateLabel(deal.startsAt)} – {dateLabel(deal.endsAt)}</Hint>
      <Hint>{deal.managed ? "Publish this offer to enable redemption during its campaign." : "Medusa controls this promotion independently of the offer."}</Hint>
      <div className="nc-row">
        <Button size="small" variant="secondary" type="button" onClick={() => link(deal)}>Restore targets and dates</Button>
        <Button size="small" variant="transparent" type="button" onClick={() => onChange({ ...offer, promotionId: undefined })}>Unlink</Button>
      </div>
    </> : offer.promotionId && <Hint error={!selected.isLoading}>{selected.isLoading ? "Loading promotion…" : "Promotion unavailable. Choose a replacement."}</Hint>}
    <Field label="Find a promotion by code" value={filter} change={setFilter} maxLength={50} />
    {choices.isLoading ? <Hint>Loading promotions…</Hint> : choices.isError ?
      <Button type="button" size="small" variant="secondary" onClick={() => choices.refetch()}>Retry loading promotions</Button> :
      choices.data?.deals.length ? <Pick<string> label="Link promotion and copy its targets and dates" value=""
        options={{ "": "Select a promotion", ...Object.fromEntries(choices.data.deals.map(d => [d.id, d.code + " · " + (d.campaign || d.label)])) }}
        change={id => { const d = choices.data?.deals.find(row => row.id === id); if (d) link(d) }} /> :
      <Hint>No matching active promotions. {offer.flash ? "Flash sales need a promotion." : "Leave unlinked for a content-only offer."}</Hint>}
    {canPublish && <div className="nc-row"><Button type="button" variant="secondary" size="small" onClick={() => setCreating(true)}>Create promotion</Button></div>}
    {creating && canPublish && <Create offer={offer} link={link} close={() => setCreating(false)} />}
  </div>
}
