import { useEffect, useRef, useState } from "react"
import { Button, Text } from "@medusajs/ui"
import { ArrowPath, LaptopMobile } from "@medusajs/icons"
import type { Document, Snapshot } from "../../centre/types"
import { endpoint, previewOrigin, previewReady, sdk, useDelayed } from "./client"
import { dateLabel, forRequest } from "./model"
import { DateField, Hint } from "./fields"

const devices = { Desktop: [1440, 940], Tablet: [820, 1100], Mobile: [390, 844] }

export function Preview({ document, compact = false }: { document: Document; compact?: boolean }) {
  const origin = previewOrigin(window.location.origin)
  const frame = useRef<HTMLIFrameElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [device, setDevice] = useState<keyof typeof devices>(compact ? "Mobile" : "Desktop")
  const [width, height] = devices[device]
  const [space, setSpace] = useState(0)
  const [when, setWhen] = useState<string>()
  const [reload, setReload] = useState(0)
  const [ready, setReady] = useState(0)
  const [timeout, setTimeoutError] = useState(false)
  const [error, setError] = useState("")
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const delayed = useDelayed(document, 420)

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSpace(entry.contentRect.width))
    if (box.current) observer.observe(box.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!origin) return
    const timer = window.setTimeout(() => setTimeoutError(true), 15000)
    function receive(event: MessageEvent) {
      if (!previewReady(event, origin, frame.current?.contentWindow)) return
      window.clearTimeout(timer)
      setTimeoutError(false)
      setReady(n => n + 1)
    }
    window.addEventListener("message", receive)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("message", receive)
    }
  }, [origin, reload])

  useEffect(() => {
    if (!origin) return
    const abort = new AbortController()
    setError("")
    setSnapshot(undefined)
    sdk.client.fetch<Snapshot>(endpoint + "/preview", {
      method: "POST", body: { document: forRequest(delayed), when }, signal: abort.signal, cache: "no-store",
    }).then(value => {
      if (!abort.signal.aborted) setSnapshot(value)
    }).catch(e => {
      if (!abort.signal.aborted) setError(e.message || "Preview unavailable. Check the draft and try again.")
    })
    return () => abort.abort()
  }, [origin, delayed, when, reload])

  useEffect(() => {
    if (origin && ready && snapshot && delayed === document) {
      frame.current?.contentWindow?.postMessage({ type: "newsis-preview", snapshot }, origin)
    }
  }, [origin, ready, snapshot, delayed, document])

  if (!origin) return <Hint error>Open Storefront in the authorised Newsis Admin to preview drafts.</Hint>
  const scale = Math.min(1, space / width, compact ? 560 / height : 800 / height)
  const loading = !ready || !snapshot || delayed !== document
  const problem = error || (timeout ? "The storefront did not connect. Check the storefront server and reload the preview." : "")
  return <section className="nc-stack" aria-label="Storefront simulator">
    <div className="nc-row">
      <div className="nc-devices" role="group" aria-label="Preview size">
        {(Object.keys(devices) as (keyof typeof devices)[]).map(label =>
          <button key={label} type="button" aria-pressed={label === device} onClick={() => setDevice(label)}>{label}</button>)}
      </div>
      <Button size="small" variant="secondary" type="button" title="Reload preview" aria-label="Reload preview"
        onClick={() => { setReady(0); setTimeoutError(false); setReload(n => n + 1) }}><ArrowPath /></Button>
    </div>
    <div className="nc-row nc-end">
      <DateField label="Simulate time in Colombo" value={when} change={setWhen} />
      {when && <Button type="button" size="small" variant="secondary" onClick={() => setWhen(undefined)}>Now</Button>}
    </div>
    <div className="nc-canvas">
      <div ref={box}>
        <div className="nc-screen" style={{ width: width * scale, height: height * scale }}>
          <iframe key={reload} title="Unpublished storefront preview" ref={frame}
            sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer"
            src={origin + "/lk?storefrontPreview=1"} width={width} height={height}
            style={{ width, height, transform: `scale(${scale})`, visibility: problem || !ready ? "hidden" : "visible" }} />
        </div>
        {(problem || loading) && <div className="nc-cover" role="status">
          <LaptopMobile /><Hint error={!!problem}>{problem || "Preparing your preview…"}</Hint>
        </div>}
      </div>
    </div>
    <Text size="small" className="text-ui-fg-subtle">{width} × {height} px · {snapshot ? dateLabel(snapshot.now) + " in Colombo" : "Private draft"}</Text>
  </section>
}
