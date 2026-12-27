import {
  BellAlert, CheckCircle, ChevronLeft, ChevronRight, ExclamationCircle, InformationCircle,
  Pause, PlaySolid, Tag, TruckFast, XMark,
} from "@medusajs/icons"
import { useLoaderData, useLocation } from "@tanstack/react-router"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { useCentreClock } from "@/lib/centre/context"
import { isDismissed, notices, pageLocation, type Dismissals } from "@/lib/centre/presentation"
import { colour, localLink } from "@/lib/centre/snapshot"
import type { Announcement } from "@/lib/centre/types"
import { useCustomer } from "@/lib/hooks/use-customer"
import { Countdown, Coupon } from "@/components/centre-controls"

const icons = {
  info: InformationCircle, promotion: Tag, success: CheckCircle, warning: ExclamationCircle,
  important: BellAlert, urgent: BellAlert, truck: TruckFast, delivery: TruckFast, bell: BellAlert, tag: Tag,
}
const reduced = "(prefers-reduced-motion: reduce)"
function subscribe(onChange: () => void) {
  const query = matchMedia(reduced)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}

const storageKey = "newsis-announcements-v1"

function Bar({ items, viewport, dismiss }: {
  items: Announcement[]
  viewport: "desktop" | "mobile" | "both"
  dismiss: (notice: Announcement) => void
}) {
  const node = useRef<HTMLElement>(null)
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const reduceMotion = useSyncExternalStore(subscribe, () => matchMedia(reduced).matches, () => false)
  const { snapshot } = useCentreClock()
  const motion = !reduceMotion && snapshot.document.themes[0]?.motion !== false
  const selected = index % items.length
  const active = items[selected]
  const multiple = items.length > 1
  const rotates = multiple && active.style !== "static" && active.style !== "alert"
  const move = (delta: number) => setIndex(i => (i + items.length + delta) % items.length)
  useEffect(() => {
    if (!rotates || !motion || paused || hovered || focused) return
    const timer = window.setTimeout(() => setIndex(i => (i + 1) % items.length), 1000 * Math.max(active.interval || 7, 2))
    return () => clearTimeout(timer)
  }, [active.id, active.interval, focused, hovered, motion, paused, rotates, items.length])

  useEffect(() => {
    const bar = node.current
    const container = bar?.parentElement
    if (!bar || !container || !active.sticky) return
    const prop = "--notice-" + viewport
    const observer = new ResizeObserver(() => container.style.setProperty(prop, bar.offsetHeight + "px"))
    observer.observe(bar)
    return () => {
      observer.disconnect()
      container.style.removeProperty(prop)
    }
  }, [active.sticky, viewport])

  const canPause = motion && (rotates || active.style === "ticker")
  return <aside ref={node} aria-label="Store announcements" className="centre-notice"
    data-sticky={active.sticky || undefined} data-viewport={viewport}
    data-paused={paused || hovered || focused || undefined} data-kind={active.kind}
    style={{ backgroundColor: colour(active.background), color: colour(active.color) }}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocus={() => setFocused(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false) }}>
    {multiple && <button type="button" aria-label="Previous announcement" onClick={() => move(-1)}><ChevronLeft /></button>}
    <div className="centre-messages" aria-live={paused || focused || !rotates ? "polite" : "off"}>
      {items.map((item, i) => {
        const href = localLink(item.href)
        const icon = item.icon?.toLowerCase() || item.kind || "info"
        const Icon = Object.hasOwn(icons, icon) ? icons[icon as keyof typeof icons] : undefined
        return <div key={item.id} className="centre-message" aria-hidden={i !== selected} inert={i !== selected}
          data-style={i === selected ? item.style : undefined}
          role={i === selected && item.style === "alert" ? "alert" : undefined}>
          <span className="centre-message-text">
            {icon !== "none" && (Icon ? <Icon aria-hidden /> : <span aria-hidden>{item.icon} </span>)}
            <strong>{item.title}</strong>
            {item.subtitle && <> {item.subtitle}</>}
            {item.description && <> {item.description}</>}
          </span>
          {href && <a href={href}>{item.cta || "Learn more"}</a>}
          {item.coupon && <Coupon code={item.coupon} key={item.coupon} />}
          {item.style === "countdown" && item.endsAt && <Countdown end={item.endsAt} />}
        </div>
      })}
    </div>
    {canPause && <button type="button" aria-label={paused ? "Play announcements" : "Pause announcements"}
      onClick={() => setPaused(!paused)}>{paused ? <PlaySolid /> : <Pause />}</button>}
    {multiple && <button type="button" aria-label="Next announcement" onClick={() => move(1)}><ChevronRight /></button>}
    {!!active.dismissHours && active.dismissHours > 0 && <button type="button" aria-label="Dismiss announcement"
      onClick={() => dismiss(active)}><XMark /></button>}
  </aside>
}

export default function Announcements() {
  const { snapshot, started } = useCentreClock()
  const preview = !!useLoaderData({ from: "__root__" })?.preview
  const page = pageLocation(useLocation().pathname)
  const { data: customer } = useCustomer()
  const [dismissed, setDismissed] = useState<Dismissals>({})
  const items = notices(snapshot.document.announcements, snapshot.document.offers, page,
    customer === undefined ? undefined : !!customer)
  useEffect(() => {
    if (preview) return
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "{}")
      if (saved && typeof saved === "object") setDismissed(saved)
    } catch { /* Storage may be blocked. Dismissal still works for this session. */ }
  }, [preview])

  function dismiss(item: Announcement) {
    const now = snapshot.now + performance.now() - started
    const updated = Object.fromEntries(Object.entries(dismissed).filter(([, entry]) => entry?.until > now))
    updated[item.id] = { content: JSON.stringify(item), until: now + (item.dismissHours ?? 0) * 3600000 }
    setDismissed(updated)
    if (!preview) {
      try { localStorage.setItem(storageKey, JSON.stringify(updated)) } catch { /* Session only. */ }
    }
  }

  const visible = items.filter(item => !isDismissed(item, dismissed, snapshot.now))
  if (!visible.length) return null
  const bar = (rows: Announcement[], viewport: "desktop" | "mobile" | "both") =>
    rows.length ? <Bar key={viewport + JSON.stringify(rows.map(item => item.id))} items={rows} viewport={viewport} dismiss={dismiss} /> : null
  if (visible.every(item => item.desktop !== false && item.mobile !== false)) return bar(visible, "both")
  return <>
    {bar(visible.filter(item => item.desktop !== false), "desktop")}
    {bar(visible.filter(item => item.mobile !== false), "mobile")}
  </>
}
