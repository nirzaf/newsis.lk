import { onCLS, onINP, onLCP } from "web-vitals"

let installed = false
export function observe() {
  if (installed || import.meta.env.VITE_NEWSIS_TELEMETRY !== "1") return
  installed = true
  const report = (name: string, value = 0) => {
    try {
      navigator.sendBeacon("/_signal", JSON.stringify([name, Math.round(value * 10000) / 10000]))
    } catch { /* optional */ }
  }
  window.addEventListener("error", e => {
    report(e.target instanceof HTMLImageElement ? "image" :
      /hydrat/i.test(e.message || "") ? "hydration" : "exception")
  }, true)
  window.addEventListener("unhandledrejection", () => report("rejection"))
  try {
    onCLS(m => report("cls", m.value))
    onINP(m => report("inp", m.value))
    onLCP(m => report("lcp", m.value))
    new PerformanceObserver(list => {
      for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
        if (entry.responseStatus >= 400) report("network")
        else if (entry.decodedBodySize && entry.name.startsWith(location.origin + "/"))
          report(entry.transferSize ? "cache_miss" : "cache_hit")
      }
    }).observe({ type: "resource", buffered: true })
  } catch { /* Unsupported browser. */ }
}
