import { queryOptions, useQuery, type QueryClient } from "@tanstack/react-query"
import { createContext, useContext, useEffect, useState } from "react"
import { sendRequest } from "@/lib/data/common"
import { fallback, isSnapshot, nextBoundary, previewSnapshot } from "@/lib/centre/snapshot"
import type { Snapshot } from "@/lib/centre/types"

// For the initial SSR response, elapsed time starts at navigation. Subsequent updates
// use the request start, never the shopper's wall clock, which can be wrong.
type Reading = { snapshot: Snapshot; started: number; trustedPreview?: true }
const initial: Reading = { snapshot: fallback(0), started: 0 }
export const CentreContext = createContext(initial)
export const useCentre = (): Snapshot => useContext(CentreContext).snapshot
export const useCentreClock = () => useContext(CentreContext)

export const centreQuery = queryOptions({
  queryKey: ["storefront", "published"],
  queryFn: async ({ signal }): Promise<Reading> => {
    const started = import.meta.env.SSR ? 0 : performance.now()
    const controller = new AbortController()
    const abort = () => controller.abort()
    const timer = setTimeout(abort, 2500)
    signal.addEventListener("abort", abort, { once: true })
    try {
      const snapshot = await sendRequest<Snapshot>("/store/storefront", {
        method: "GET", cache: "no-store", signal: controller.signal,
      })
      if (isSnapshot(snapshot)) return { snapshot, started }
    } catch {
      // An optional campaign outage must not break navigation or retain a stale sale.
    } finally {
      signal.removeEventListener("abort", abort)
      clearTimeout(timer)
    }
    return { snapshot: fallback(Date.now()), started }
  },
  staleTime: 15_000,
  refetchInterval: 30_000,
  refetchOnWindowFocus: "always",
  refetchOnReconnect: "always",
  networkMode: "always",
  retry: false,
})

export const adminOrigin = import.meta.env.DEV ? "http://localhost:9000" : "https://admin.newsis.lk"

export function useCentreReading(client: QueryClient, preview: boolean) {
  const { data = initial, refetch } = useQuery(centreQuery, client)
  const [draft, setDraft] = useState<Reading>()
  const [expired, setExpired] = useState<Reading>()

  useEffect(() => {
    if (!preview || window.parent === window) return
    const receive = (event: MessageEvent) => {
      const snapshot = previewSnapshot(event, window.parent, adminOrigin)
      if (snapshot) setDraft({ snapshot, started: performance.now(), trustedPreview: true })
    }
    window.addEventListener("message", receive)
    window.parent.postMessage({ type: "newsis-ready" }, adminOrigin)
    return () => window.removeEventListener("message", receive)
  }, [preview])

  const current = preview && draft ? draft : data
  useEffect(() => {
    const { snapshot, started } = current
    const deadline = nextBoundary(snapshot) - snapshot.now + started
    const check = () => {
      if (performance.now() >= deadline) {
        setExpired(current)
        if (current !== draft) void refetch()
      }
    }
    const remaining = deadline - performance.now()
    const timer = remaining <= 2_147_483_647 ? window.setTimeout(check, Math.max(0, Math.ceil(remaining))) : undefined
    document.addEventListener("visibilitychange", check)
    window.addEventListener("pageshow", check)
    return () => {
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", check)
      window.removeEventListener("pageshow", check)
    }
  }, [current, draft, refetch])

  return expired === current ? initial : current
}
