import { useEffect, useState } from "react"
import { CheckCircle, Clock, SquareTwoStack } from "@medusajs/icons"
import { useCentreClock } from "@/lib/centre/context"
import { countdown } from "@/lib/centre/presentation"

export function Countdown({ end }: { end: string }) {
  const { snapshot, started } = useCentreClock()
  const [clock, setClock] = useState(0)
  const elapsed = Math.max(0, clock - started)
  const remaining = Date.parse(end) - snapshot.now
  useEffect(() => {
    const tick = () => setClock(performance.now())
    tick()
    const timer = window.setInterval(tick, 1000)
    document.addEventListener("visibilitychange", tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [])
  if (!Number.isFinite(remaining) || remaining <= elapsed) return null
  return <time role="timer" dateTime={end} className="centre-countdown">
    <Clock aria-hidden /> Ends in {countdown(remaining - elapsed)}
  </time>
}

export function Coupon({ code }: { code: string }) {
  const [message, setMessage] = useState("")
  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(() => setMessage(""), 3500)
    return () => clearTimeout(timer)
  }, [message])

  return <span className="centre-coupon">
    <button type="button" aria-label={"Copy coupon code " + code} onClick={async () => {
      try {
        await navigator.clipboard.writeText(code)
        setMessage("Copied")
      } catch {
        setMessage("Select the code to copy it")
      }
    }}>
      <span>{code}</span>{message === "Copied" ? <CheckCircle aria-hidden /> : <SquareTwoStack aria-hidden />}
    </button>
    <span role="status">{message}</span>
  </span>
}
