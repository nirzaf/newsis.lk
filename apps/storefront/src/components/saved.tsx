import { Heart as HeartIcon } from "@medusajs/icons"
import { useSyncExternalStore } from "react"

type Saved = { handle: string; title: string; thumbnail?: string | null }
const key = "newsis-favourites"
function subscribe(callback: () => void) {
  window.addEventListener("storage", callback)
  window.addEventListener(key, callback)
  return () => {
    window.removeEventListener("storage", callback)
    window.removeEventListener(key, callback)
  }
}
function read() {
  try { return localStorage.getItem(key) || "[]" } catch { return "[]" }
}
export function useSaved(): Saved[] {
  const value = useSyncExternalStore(subscribe, read, () => "[]")
  try {
    const items = JSON.parse(value)
    return Array.isArray(items) ? items.filter(i => typeof i?.handle === "string" && typeof i.title === "string") : []
  } catch { return [] }
}
export function Heart({ item }: { item: Saved }) {
  const saved = useSaved()
  const active = saved.some(p => p.handle === item.handle)
  function toggle() {
    const next = active ? saved.filter(p => p.handle !== item.handle) : [...saved, item]
    try {
      localStorage.setItem(key, JSON.stringify(next))
      window.dispatchEvent(new Event(key))
    } catch { window.alert("Enable browser storage to save favourites.") }
  }
  return <button className="heart" aria-label={"Save " + item.title} aria-pressed={active} onClick={toggle}><HeartIcon className="size-5" aria-hidden/></button>
}
