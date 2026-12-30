import { useEffect, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link, useSearchParams } from "react-router-dom"
import { Button, Container, Heading, Input, Label, Text, Textarea } from "@medusajs/ui"
import { sdk } from "../../centre/client"

type Row = { sku: string; size: string; price: string }
type Product = { code?: string; title: string; group: string; description: string; handle: string; variants: Row[]; revision?: string }
type Choices = { sizes: string[]; groups: string[]; product?: Product }
type Result = Choices | { pending:true } | { error:string } | { code:string; handle:string }
const blank = () => ({ sku: "", size: "", price: "" })
const selectStyle = "bg-ui-bg-field border-ui-border-base w-full rounded-md border p-2 text-sm"
const endpoint = "/admin/storefront/catalogue"

function imageData(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(",")[1])
    reader.onerror = () => reject(new Error("Could not read the image."))
    reader.readAsDataURL(file)
  })
}

export default function CatalogueEditor() {
  const [params] = useSearchParams()
  return <Editor key={params.get("id")} id={params.get("id") || undefined} />
}

function Editor({ id }: { id?: string }) {
  const [params, setParams] = useSearchParams()
  const [choices, setChoices] = useState<Choices>()
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState("")
  const [loadId] = useState(() => crypto.randomUUID())
  const [saveId, setSaveId] = useState(params.get("sync"))
  const attempt = useRef<string | null>(null)

  // Never enqueue another save when polling, navigating back or refreshing.
  const load = useQuery({
    queryKey: ["catalogue-load",loadId],
    enabled: !saveId && !choices, retry:false, refetchOnWindowFocus:false,
    queryFn: () => sdk.client.fetch<{requestId:string}>(endpoint, { method:"POST", body:{ requestId:loadId, id } }),
  })
  const requestId = saveId || (!choices ? load.data?.requestId : undefined)
  const poll = useQuery({
    queryKey: ["catalogue-status", requestId], enabled:!!requestId, retry:1,
    queryFn: () => sdk.client.fetch<Result>(endpoint, { query:{ requestId } }),
    refetchInterval: query => query.state.error ? false : query.state.data && "pending" in query.state.data ? 1200 : false,
    refetchOnWindowFocus:false,
  })
  useEffect(() => {
    const result = poll.data
    if (!result || "pending" in result) return
    if ("groups" in result && !choices) {
      setChoices(result)
    } else if ("error" in result && saveId && choices) {
      setError(result.error)
      attempt.current = null
      setSaveId(null)
      params.delete("sync")
      setParams(params, { replace:true })
    }
  }, [poll.data,saveId,choices,params,setParams])
  async function save(product: Product, photo?: File) {
    if (uploading || saveId) return
    setError("")
    if (photo && photo.size > 10 * 1024 * 1024) return setError("Choose an image up to 10 MB.")
    setUploading(true)
    try {
      const image = photo ? await imageData(photo) : undefined
      const requestId = (attempt.current ??= crypto.randomUUID())
      await sdk.client.fetch(endpoint, { method:"POST", body:{ requestId, id, product, photo:image } })
      setSaveId(requestId)
      params.set("sync",requestId)
      setParams(params,{ replace:true })
    } catch (e) {
      const status = (e as { status?:number }).status
      if (status && status >= 400 && status < 500) {
        attempt.current = null
        setError(e instanceof Error ? e.message : "Check product details and catalogue permissions.")
      } else {
        setError("Save unconfirmed. Retry the same details to check this request without duplicating it.")
      }
    } finally { setUploading(false) }
  }

  const result = poll.data
  if (!saveId && (load.error as { status?: number } | null)?.status === 403) {
    return <ConnectedEditor id={id} />
  }
  const failed = load.isError || poll.isError
  const done = result && "code" in result
  return <Container className="flex flex-col gap-5">
    <Link to="/products" className="text-ui-fg-interactive">← Products</Link>
    <Heading>{id ? "Edit website product" : "New website product"}</Heading>
    {error && <Text role="alert" className="text-ui-fg-error">{error}</Text>}
    {id && error && <Button className="self-start" variant="secondary" onClick={() => {
      if (window.confirm("Discard your edits and reload the latest details?")) window.location.reload()
    }}>Reload product details</Button>}
    {failed ? <div role="alert">
      <Text>{saveId ? "Unable to check this save. It may still be processing." : "Could not load product details. Check your Medusa catalogue permissions and connection."}</Text>
      <Button variant="secondary" onClick={() => load.isError ? load.refetch() : poll.refetch()}>Try again</Button>
    </div> : done ? <div role="status">
      <Text weight="plus">{result.code} saved in ERPNext</Text>
      <Text>Website updates run automatically. Allow a few minutes for the product to appear.</Text>
      <Link className="text-ui-fg-interactive" to="/products">Back to products</Link>
    </div> : result && "error" in result ? <div role="alert">
      <Text>{result.error}</Text>
      <Link className="text-ui-fg-interactive" reloadDocument to={id ? "/catalogue-editor?id="+encodeURIComponent(id) : "/catalogue-editor"}>Reload product details</Link>
    </div> :
      saveId ? <Text role="status">Syncing in the background. You can leave this page.</Text> :
      !choices ? <Text role="status">Loading catalogue details…</Text> : null}
    {choices && !done && <ProductForm choices={choices} disabled={uploading || !!saveId}
      saving={uploading || !!saveId} submit={save} />}
  </Container>
}

function ProductForm({ choices, disabled, saving, submit }: {
  choices: Choices
  disabled: boolean
  saving: boolean
  submit: (product: Product, photo?: File) => void
}) {
  const [product, setProduct] = useState<Product>(() => choices.product ?? {
    title: "", description: "", handle: "", group: "", variants: [blank()],
  })
  const [photo, setPhoto] = useState<File>()
  const id = choices.product?.code
  function change(patch: Partial<Product>) {
    setProduct({ ...product, ...patch })
  }
  function update(index: number, patch: Partial<Row>) {
    change({ variants: product.variants.map((row, i) => i === index ? { ...row, ...patch } : row) })
  }
  return <form onSubmit={event => { event.preventDefault(); submit(product, photo) }}>
    <fieldset className="flex flex-col gap-4" disabled={disabled}>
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
          <Label>SKU<Input required disabled={fixed} pattern="[NT](?!0000)[0-9]{4}"
            placeholder="N0028" title={fixed ? undefined : "Use N or T followed by 0001–9999, e.g. N0028 or T0011."}
            value={row.sku} onChange={e => update(i, { sku: e.target.value.toUpperCase() })} /></Label>
          <Label>Size<select required className={selectStyle} disabled={fixed} value={row.size} onChange={e => update(i, { size: e.target.value })}>
            <option value="">Select size</option>{choices.sizes.map(s => <option key={s}>{s}</option>)}
          </select></Label>
          <Label>Retail price (LKR)<Input required type="number" min="0.01" step="0.01" value={row.price} onChange={e => update(i, { price: e.target.value })} /></Label>
          {!fixed && product.variants.length > 1 && <Button type="button" variant="secondary" onClick={() => change({ variants: product.variants.filter((_, n) => n !== i) })}>Remove</Button>}
        </div>
      })}
      <Button type="button" variant="secondary" className="self-start" onClick={() => change({ variants: [...product.variants, blank()] })}>+ Add size</Button>
      <Text size="small">ERPNext and the website sync automatically after saving. Manage stock in ERPNext.</Text>
      <Button className="self-start" type="submit" isLoading={saving}>Save product</Button>
    </fieldset>
  </form>
}

// Other staff retain the existing ERP-authenticated path. An automatic save
// or pending request never falls back to a second write channel.
function ConnectedEditor({ id }: { id?: string }) {
  const [origin, setOrigin] = useState("https://erp.newsis.lk")
  const [code, setCode] = useState(id ? "" : undefined)
  const [choices, setChoices] = useState<Choices>()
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
      {choices && <ProductForm key={choices.product?.revision} choices={choices} disabled={status !== "ready"}
        saving={status === "saving"} submit={(product, photo) => {
          if (status !== "ready" || !popup.current || popup.current.closed) return
          setError("")
          setStatus("saving")
          popup.current.postMessage({ type: "catalogue-save", product, photo }, origin)
        }} />}
    </>}
  </Container>
}
