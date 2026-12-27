import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { ArrowDownTray, DocumentText, Receipt, TruckFast } from "@medusajs/icons"
import Medusa from "@medusajs/js-sdk"
import { Button, Checkbox, Container, FocusModal, Heading, Input, Label, Select, Text } from "@medusajs/ui"
import { useQuery } from "@tanstack/react-query"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  dateLK, documentData, fields, money, payment, shipments,
  type Kind, type Options, type Order, type PrintData,
} from "../printing/order"
import { renderPages } from "../printing/layout"
import { download, printPages, type Page } from "../printing/paper"
import "../printing/print.css"

declare const __BACKEND_URL__: string
const sdk = new Medusa({ baseUrl: __BACKEND_URL__ ?? "/", auth: { type: "session" } })
const actions = {
  label: { name: "Shipping Label", icon: TruckFast },
  challan: { name: "Delivery Challan", icon: DocumentText },
  invoice: { name: "Invoice", icon: Receipt },
}

async function loadOrder(id: string, signal?: AbortSignal) {
  const { order } = await sdk.client.fetch<{ order: Order }>("/admin/orders/" + encodeURIComponent(id),
    { query: { fields }, signal, cache: "no-store" })
  if (order.id !== id || !Array.isArray(order.fulfillments) || !Array.isArray(order.items) ||
    order.items.some(i => !i.detail) || order.fulfillments.some(f => !f.created_at || !Array.isArray(f.items))) {
    throw Error("Order unavailable.")
  }
  return order
}

function Picker({ title, value, choices, select, disabled }: {
  title: string; value: string; choices: [string, string][]; select: (value: string) => void; disabled: boolean
}) {
  return <div className="ns-print-field">
    <Label size="small">{title}</Label>
    <Select value={value} onValueChange={select} disabled={disabled}>
      <Select.Trigger aria-label={title}><Select.Value placeholder="Select a shipment" /></Select.Trigger>
      <Select.Content>{choices.map(([id, label]) =>
        <Select.Item key={id} value={id}>{label}</Select.Item>)}</Select.Content>
    </Select>
  </div>
}

function Preview({ order, kind }: { order: Order; kind: Kind }) {
  const groups = shipments(order)
  const [options, setOptions] = useState<Options>(() => ({
    kind, sheet: false, parcels: 1, cod: false, dispatch: dateLK(new Date()),
    shipment: groups.length === 1 ? groups[0].id : "",
  }))
  const [preview, setPreview] = useState<{ data: PrintData; pages: Page[] }>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const selected = groups.find(s => s.id === options.shipment)
  const label = kind === "label"
  const paymentInfo = useMemo(() => {
    try { return label ? payment(order) : null } catch { return null }
  }, [order, label])
  const collect = paymentInfo?.manual && selected && selected === groups[0]
  const change = (next: Partial<Options>) => {
    if (busy) return
    setPreview(undefined)
    setError("")
    setOptions(previous => ({ ...previous, ...next }))
  }

  useEffect(() => {
    let closed = false
    async function prepare() {
      try {
        const data = documentData(order, options)
        const pages = await renderPages(data)
        if (!closed) setPreview({ data, pages })
      } catch (e) {
        if (!closed) setError(e instanceof Error && e.constructor === Error ? e.message :
          "Check the order details. The preview could not be prepared.")
      }
    }
    void prepare()
    return () => { closed = true }
  }, [order, options])

  async function output(mode: "pdf" | "print") {
    if (!preview || busy) return
    setBusy(true)
    setError("")
    const request = new AbortController()
    controller.current = request
    try {
      const current = await loadOrder(order.id, request.signal)
      if (request.signal.aborted) return
      if (JSON.stringify(documentData(current, options)) !== JSON.stringify(preview.data)) {
        setPreview(undefined)
        setError("This order changed. Close the preview and reopen it to check the latest details.")
        return
      }
      if (mode === "pdf") download(preview.pages, "NEWSIS-" + kind + "-" + order.display_id)
      else await printPages(preview.pages)
    } catch {
      if (!request.signal.aborted) setError("Could not verify or print the order. Close and reopen the preview before retrying.")
    } finally {
      if (!request.signal.aborted) setBusy(false)
    }
  }

  return <>
    <FocusModal.Body className="ns-print-body">
      <aside className="ns-print-controls">
        <Heading level="h2">Order #{order.display_id}</Heading>
        {kind !== "invoice" && <>
          {groups.length > 1 && <Picker title="Shipment" value={options.shipment} disabled={busy}
            choices={groups.map(s => [s.id, s.title])}
            select={shipment => change({ shipment, cod: false })} />}
          <div className="ns-print-field">
            <Label size="small" htmlFor="ns-dispatch">Dispatch date</Label>
            <Input type="date" id="ns-dispatch" value={selected?.date || options.dispatch}
              disabled={busy || !!selected?.date} onChange={e => change({ dispatch: e.target.value })} />
          </div>
        </>}
        {label ? <>
          <Picker title="Paper" value={options.sheet ? "sheet" : "thermal"} disabled={busy}
            choices={[["thermal", "Thermal · 100 × 150 mm"], ["sheet", "A4 · up to 4 labels"]]}
            select={value => change({ sheet: value === "sheet" })} />
          <Picker title="Parcels in shipment" value={String(options.parcels)} disabled={busy}
            choices={[1, 2, 3, 4].map(n => [String(n), n + (n === 1 ? " parcel" : " parcels")])}
            select={value => change({ parcels: Number(value) })} />
          {collect && <div className="ns-print-check">
            <Checkbox id="ns-cod" checked={options.cod} disabled={busy} onCheckedChange={cod => change({ cod: cod === true })} />
            <Label htmlFor="ns-cod" size="small">Confirm COD of LKR {money(paymentInfo.total)} on parcel 1 only</Label>
          </div>}
          {paymentInfo?.manual && <Text size="small">Manual payment is pending. Collect once on the first shipment only. Check prior dispatches before reprinting.</Text>}
        </> : <Text size="small">{kind === "challan" ?
          "A5 · Put this item list inside the parcel. No prices are included." :
          "A4 · Website purchase invoice for the full order. Contact Accounts for a tax invoice."}</Text>}
        <Text size="small" className="text-ui-fg-subtle">
          Print at actual size with browser headers and footers off. Printing leaves order and payment status unchanged.
        </Text>
        {error && <Text size="small" className="text-ui-fg-error" role="alert">{error}</Text>}
      </aside>
      <section aria-label="Document preview" className="ns-print-pages">
        {preview ? preview.pages.map((page, i) =>
          <img key={i} alt={actions[kind].name + " · page " + (i + 1)} src={page.image}
            style={{ maxWidth: page.width * 3.8 }} />) :
          <Text size="small" className="text-ui-fg-subtle">{error ? "Preview unavailable" : "Preparing preview…"}</Text>}
      </section>
    </FocusModal.Body>
    <FocusModal.Footer>
      <Button variant="secondary" disabled={!preview || busy} onClick={() => output("pdf")}>
        <ArrowDownTray />Download PDF
      </Button>
      <Button disabled={!preview || busy} isLoading={busy} onClick={() => output("print")}>Print</Button>
    </FocusModal.Footer>
  </>
}

function Documents({ id }: { id: string }) {
  const [kind, setKind] = useState<Kind>()
  const query = useQuery({
    queryKey: ["order-print", id, kind], enabled: !!kind,
    queryFn: ({ signal }) => loadOrder(id, signal),
    retry: false, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
  return <Container className="ns-print-actions">
    <Heading level="h2">Order documents</Heading>
    <div>
      {(Object.keys(actions) as Kind[]).map(key => {
        const { name, icon: Icon } = actions[key]
        return <Button key={key} variant="secondary" size="small" onClick={() => setKind(key)}>
          <Icon />Print {name}
        </Button>
      })}
    </div>
    {kind && <FocusModal open onOpenChange={open => { if (!open) setKind(undefined) }}>
      <FocusModal.Content>
        <FocusModal.Header>
          <FocusModal.Title>Print {actions[kind].name}</FocusModal.Title>
          <FocusModal.Description className="sr-only">Review order details before printing or downloading.</FocusModal.Description>
        </FocusModal.Header>
        {query.isError ? <FocusModal.Body className="p-6">
          <Text role="alert">Could not load this order. Check your connection and order access.</Text>
          <Button variant="secondary" onClick={() => query.refetch()}>Try again</Button>
        </FocusModal.Body> : query.isFetching || !query.data ?
          <FocusModal.Body className="p-6"><Text>Checking order…</Text></FocusModal.Body> :
          <Preview order={query.data} kind={kind} />}
      </FocusModal.Content>
    </FocusModal>}
  </Container>
}

export default function OrderPrint({ data }: { data: { id: string } }) {
  return <Documents key={data.id} id={data.id} />
}

export const config = defineWidgetConfig({ zone: "order.details.before" })
