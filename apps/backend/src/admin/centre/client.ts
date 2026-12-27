import Medusa from "@medusajs/js-sdk"
import { useEffect, useState } from "react"

// Medusa injects the configured Admin backend URL when bundling the dashboard.
declare const __BACKEND_URL__: string
export const sdk = new Medusa({ baseUrl: __BACKEND_URL__ ?? "/", auth: { type: "session" } })
export const endpoint = "/admin/storefront"

export function previewOrigin(admin: string) {
  if (admin === "https://admin.newsis.lk") return "https://newsis.lk"
  if (admin === "http://localhost:9000") return "http://localhost:5194"
  return undefined
}

export function previewReady(event: MessageEvent, origin: string | undefined, source?: Window | null) {
  return !!origin && !!source && event.source === source && event.origin === origin && event.data?.type === "newsis-ready"
}

export function artwork(url?: string) {
  if (!url) return undefined
  if (url.includes("..")) return undefined
  if (/^\/(hero|images|assets)\/(?:[\w./-]|%20)+$/.test(url)) {
    const origin = previewOrigin(window.location.origin)
    if (origin) return origin + url
  }
  if (/^https:\/\/api\.newsis\.lk\/static\//.test(url)) return url
  if (window.location.origin === "http://localhost:9000" && /^(?:http:\/\/(?:localhost|127\.0\.0\.1):9000)?\/static\//.test(url)) return url
  return undefined
}

export function useDelayed<T>(value: T, delay = 300) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}
