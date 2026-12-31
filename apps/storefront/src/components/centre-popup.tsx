import * as Dialog from "@radix-ui/react-dialog"
import { ArrowRight, XMarkMini } from "@medusajs/icons"
import { useLocation } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import { useCentreClock } from "@/lib/centre/context"
import { destination } from "@/lib/centre/presentation"
import { mediaLink } from "@/lib/centre/snapshot"
import { popupCandidate, popupDay, popupEligiblePath, rememberPopup, seenPopup } from "@/lib/centre/popup"
import { Countdown, Coupon } from "@/components/centre-controls"

const stores = [() => window.localStorage, () => window.sessionStorage]
let shownDay: number | undefined
const mobileQuery = "(max-width:760px)"

export default function PromotionPopup({ preview = false }: { preview?: boolean }) {
  const path = useLocation().pathname
  return popupEligiblePath(path) ? <HomepagePopup key={path} preview={preview} /> : null
}

function HomepagePopup({ preview }: { preview: boolean }) {
  const { snapshot, started, trustedPreview } = useCentreClock()
  const [opened, setOpened] = useState<string>()
  const [mobile, setMobile] = useState(false)
  const before = useRef<HTMLElement | null>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const previewSeen = useRef<string | undefined>(undefined)
  const interacted = useRef(false)
  const attempted = useRef(false)
  const allowed = !preview || trustedPreview === true
  const candidate = allowed ? popupCandidate(snapshot.document.offers, snapshot.now, mobile) : undefined
  const candidateId = candidate?.id

  useEffect(() => {
    const query = window.matchMedia(mobileQuery)
    const update = () => setMobile(query.matches)
    update()
    query.addEventListener("change", update)
    return () => query.removeEventListener("change", update)
  }, [])

  useEffect(() => {
    if (preview) return
    const cancel = () => { interacted.current = true }
    window.addEventListener("pointerdown", cancel, { passive: true })
    window.addEventListener("keydown", cancel)
    window.addEventListener("wheel", cancel, { passive: true })
    window.addEventListener("touchmove", cancel, { passive: true })
    return () => {
      window.removeEventListener("pointerdown", cancel)
      window.removeEventListener("keydown", cancel)
      window.removeEventListener("wheel", cancel)
      window.removeEventListener("touchmove", cancel)
    }
  }, [preview])

  useEffect(() => {
    if (opened && opened !== candidateId) setOpened(undefined)
  }, [opened, candidateId])

  useEffect(() => {
    if (!allowed || !candidateId || (!preview && attempted.current)) return
    const clock = () => snapshot.now + Math.max(0, performance.now() - started)
    const timeout = window.setTimeout(() => {
      const now = clock(), day = popupDay(now)
      const eligible = popupCandidate(snapshot.document.offers, now, window.matchMedia(mobileQuery).matches)
      // Never cover another dialog, an active editor, or a visitor who has
      // already started interacting with this page. No deferred interruption.
      const engaged = document.activeElement instanceof HTMLElement &&
        document.activeElement.matches("input, textarea, select, [contenteditable=true]")
      if (!preview) attempted.current = true
      if (eligible?.id !== candidateId || document.hidden || engaged || interacted.current ||
          document.querySelector('dialog[open], [role="dialog"][data-state="open"], [aria-modal="true"]')) return
      if (preview) {
        if (previewSeen.current === candidateId) return
        previewSeen.current = candidateId
      } else {
        if (seenPopup(day, stores, shownDay)) return
        rememberPopup(day, stores)
        shownDay = day
      }
      before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setOpened(candidateId)
    }, 1000)
    return () => window.clearTimeout(timeout)
  }, [allowed, candidateId, preview, snapshot, started])

  // If unpublished, expired, or navigated away, close immediately. Never
  // substitute a different offer while one is on screen.
  const active = candidate?.id === opened ? candidate : undefined
  const artwork = mediaLink(active?.image)
  const restore = (event: Event) => {
    event.preventDefault()
    const target = before.current
    if (target && target.isConnected && target !== document.body) target.focus({ preventScroll: true })
    else document.getElementById("shop-main")?.focus({ preventScroll: true })
  }
  return <Dialog.Root open={!!active} onOpenChange={open => { if (!open) setOpened(undefined) }}>
    {active && <Dialog.Portal>
      <Dialog.Overlay className="centre-popup-overlay" />
      <Dialog.Content className="centre-popup" onOpenAutoFocus={event => {
        event.preventDefault(); closeButton.current?.focus({ preventScroll: true })
      }} onCloseAutoFocus={restore}>
        <Dialog.Close ref={closeButton} className="centre-popup-close" aria-label="Close promotion"><XMarkMini aria-hidden /> Close</Dialog.Close>
        <div className="centre-popup-body" data-artwork={!!artwork}>
          {artwork && <img src={artwork} alt={active.alt || ""} width="720" height="720" decoding="async" />}
          <div className="centre-popup-copy">
            {active.badge && <span className="centre-popup-badge">{active.badge}</span>}
            <Dialog.Title>{active.title}</Dialog.Title>
            {active.subtitle && <p><strong>{active.subtitle}</strong></p>}
            <Dialog.Description>{active.description || "Discover this offer from NEWSIS."}</Dialog.Description>
            {active.deal && <p className="centre-rule"><strong>{active.deal.label}</strong>{" "}
              {(active.categoryIds?.length || active.productIds?.length) ? "On selected products. " : ""}
              {active.deal.automatic ? "Applied automatically to eligible orders." : "Use code"}{" "}
              {!active.deal.automatic && active.deal.code && <Coupon code={active.deal.code} />}</p>}
            {active.endsAt && <Countdown end={active.endsAt} />}
            {active.terms && <details><summary>Offer terms</summary><p>{active.terms}</p></details>}
            <Dialog.Close asChild><a className="shop-link" href={destination(active, "/lk")}>{active.cta || "Shop now"} <ArrowRight aria-hidden /></a></Dialog.Close>
          </div>
        </div>
      </Dialog.Content>
    </Dialog.Portal>}
  </Dialog.Root>
}
