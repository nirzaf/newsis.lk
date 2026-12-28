import { useEffect, useRef, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { Button, Container, Heading, Input, Label, Text, Textarea } from "@medusajs/ui"
import { sdk } from "../../centre/client"

type Row = { sku: string; size: string; price: string }
type Product = { code?: string; title: string; group: string; description: string; handle: string; variants: Row[]; revision?: string }
type Choices = { sizes: string[]; groups: string[]; product?: Product }
const blank = () => ({ sku: "", size: "", price: "" })
const selectStyle = "bg-ui-bg-field border-ui-border-base w-full rounded-md border p-2 text-sm"

export default function CatalogueEditor() {
  const [params] = useSearchParams()
  return <Editor key={params.get("id")} id={params.get("id")} />
}

function Editor({ id }: { id: string | null }) {
  const [origin, setOrigin] = useState("https://erp.newsis.lk")
  const [code, setCode] = useState(id ? "" : undefined)
  const [choices, setChoices] = useState<Choices>()
  const [product, setProduct] = useState<Product>({ title: "", description: "", handle: "", group: "", variants: [blank()] })
  const [photo, setPhoto] = useState<File>()
  const [status, setStatus] = useState("idle")
  const [error, setError] = useState("")
  const popup = useRef<Window | null>(null)
  useEffect(() => {
    if (!id) return
    let active = true
    sdk.admin.product.retrieve(id, { fields: "id,metadata" }).then(({ product }) => {
      if (!active) return
      const key = product.metadata?.erp_template
      if (typeof key === "string" && key) setCode(key)
      else setError("No ERPNext template is linked. Check the product mapping before editing.")
    }).catch(() => { if (active) setError("Could not load the product. Check your Medusa session.") })
    return () => { active = false }
  }, [id])
  useEffect(() => {
    function receive(event: MessageEvent) {
      if (!popup.current || event.source !== popup.current || event.origin !== origin) return
      const { type, data } = event.data || {}
      if (type === "catalogue-ready" && status === "connecting") {
        popup.current.postMessage({ type: "catalogue-load", code }, origin)
      } else if (type === "catalogue-data" && status === "connecting") {
        if (code && data.product?.code !== code) return
        setError("")
        setChoices(data)
        if (data.product) setProduct(data.product)
        setStatus("ready")
      } else if (type === "catalogue-saved" && status === "saving") {
        setError("")
        setStatus("saved")
        popup.current.close()
        popup.current = null
      } else if (type === "catalogue-error") {
        setError(String(data))
        setStatus(choices ? "ready" : "idle")
      }
    }
    window.addEventListener("message", receive)
    const timer = setInterval(() => {
      if (popup.current?.closed) {
        popup.current = null
        setStatus("idle")
        setError(status === "saving" ? "Save unconfirmed. Check ERPNext before retrying." : "Reconnect to ERPNext to continue.")
      }
    }, 1000)
    const timeout = setTimeout(() => {
      if (status === "connecting") setError("After signing in, reconnect if the ERPNext window opened your dashboard.")
      if (status === "saving") {
        setError("Save unconfirmed. Check the item in ERPNext before reconnecting.")
        setStatus("idle")
      }
    }, 60000)
    return () => { clearTimeout(timeout); clearInterval(timer); window.removeEventListener("message", receive) }
  }, [origin, code, status, choices])
  useEffect(() => () => { popup.current?.close() }, [])
  function connect() {
    popup.current?.close()
    popup.current = window.open(origin + "/catalogue_editor", "_blank", "popup,width=560,height=680")
    setError(popup.current ? "" : "Allow pop-ups for Medusa Admin and try again.")
    setStatus(popup.current ? "connecting" : "idle")
  }
  function change(patch: Partial<Product>) {
    setProduct({ ...product, ...patch })
  }
  function update(index: number, patch: Partial<Row>) {
    change({ variants: product.variants.map((row, i) => i === index ? { ...row, ...patch } : row) })
  }
  return <Container className="flex flex-col gap-5">
    <Link to="/products" className="text-ui-fg-interactive">← Products</Link>
    <Heading>{id ? "Edit website product" : "New website product"}</Heading>
    {error && <Text role="alert" className="text-ui-fg-error">{error}</Text>}
    {status === "saved" ? <Text role="status">Saved in ERPNext. Website sync is pending. Refresh Products after the next sync.</Text> :
    <>
      <div className="flex flex-wrap items-center gap-3">
        <select aria-label="ERPNext login" className={selectStyle + " max-w-xs"} value={origin}
          disabled={status !== "idle"} onChange={e => setOrigin(e.target.value)}>
          <option value="https://erp.newsis.lk">ERPNext administrator</option>
          <option value="https://portal.newsis.lk">ERPNext staff portal</option>
        </select>
        <Button disabled={code === "" || status === "saving"} variant="secondary" onClick={connect}>
          {choices ? "Reload from ERPNext" : "Connect to ERPNext"}
        </Button>
        <Text size="small">{status === "connecting" ? "Sign in and keep the ERPNext window open." :
          choices ? "Reloading replaces unsaved edits." : "Use your ERPNext account to manage items and prices."}</Text>
      </div>
      {choices && <form onSubmit={event => {
        event.preventDefault()
        if (status !== "ready" || !popup.current || popup.current.closed) return
        setError("")
        setStatus("saving")
        popup.current.postMessage({ type: "catalogue-save", product, photo }, origin)
      }}>
        <fieldset className="flex flex-col gap-4" disabled={status !== "ready"}>
          <Label>Product name<Input required maxLength={120} value={product.title} onChange={e => change({ title: e.target.value })} /></Label>
          <Label>Website handle<Input required disabled={!!id} maxLength={110} pattern="[a-z0-9]+(-[a-z0-9]+)*"
            placeholder="rose-water" value={product.handle} onChange={e => change({ handle: e.target.value })} /></Label>
          <Label>Item group<select required className={selectStyle} value={product.group} onChange={e => change({ group: e.target.value })}>
            <option value="">Choose a group</option>{choices.groups.map(g => <option key={g}>{g}</option>)}
          </select></Label>
          <Label>Description<Textarea maxLength={20000} value={product.description} onChange={e => change({ description: e.target.value })} /></Label>
          <Label>{id ? "Replace public image (optional)" : "Public image"} · JPEG, PNG or WebP up to 10 MB
            <Input type="file" accept="image/jpeg,image/png,image/webp" required={!id} onChange={e => setPhoto(e.target.files?.[0])} /></Label>
          {product.variants.map((row, i) => {
            const fixed = !!id && i < (choices.product?.variants.length ?? 0)
            return <div key={i} className="flex flex-wrap items-end gap-3">
              <Label>SKU<Input required disabled={fixed} pattern="[NT][0-9]{3}" placeholder="N123" value={row.sku} onChange={e => update(i, { sku: e.target.value.toUpperCase() })} /></Label>
              <Label>Size<select required className={selectStyle} disabled={fixed} value={row.size} onChange={e => update(i, { size: e.target.value })}>
                <option value="">Select size</option>{choices.sizes.map(s => <option key={s}>{s}</option>)}
              </select></Label>
              <Label>Retail price (LKR)<Input required type="number" min="0.01" step="0.01" value={row.price} onChange={e => update(i, { price: e.target.value })} /></Label>
              {!fixed && product.variants.length > 1 && <Button type="button" variant="secondary" onClick={() => change({ variants: product.variants.filter((_, n) => n !== i) })}>Remove</Button>}
            </div>
          })}
          <Button type="button" variant="secondary" className="self-start" onClick={() => change({ variants: [...product.variants, blank()] })}>+ Add size</Button>
          <Text size="small">Saving updates ERPNext and publishes eligible sizes on the next sync. Manage stock in ERPNext.</Text>
          <Button className="self-start" type="submit" isLoading={status === "saving"}>Save to ERPNext and sync</Button>
        </fieldset>
      </form>}
    </>}
  </Container>
}
