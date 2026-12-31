import type { Offer } from "@/lib/centre/types"

export const popupDayKey = "newsis-promotion-popup-day"
const dayMs = 86_400_000
// Colombo has a fixed +05:30 offset. The value contains no identifier or activity history.
export const popupDay = (now: number) => Math.floor((now + 19_800_000) / dayMs)

export function popupCandidate(offers: Offer[], now: number, mobile: boolean) {
  return offers.filter(offer => {
    if (offer.popup !== true || !offer.enabled || offer.archived || mobile && offer.mobile === false) return false
    if (offer.startsAt && !(Date.parse(offer.startsAt) <= now)) return false
    if (offer.endsAt && !(Date.parse(offer.endsAt) > now)) return false
    if (offer.promotionId && !offer.deal || offer.flash && (!offer.deal || !offer.endsAt)) return false
    return true
  }).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || Number(!!b.featured) - Number(!!a.featured))[0]
}

export function popupEligiblePath(pathname: string) {
  return pathname === "/lk" || pathname === "/lk/"
}

export type DayStorage = Pick<Storage, "getItem" | "setItem">
// Storage can throw at property access, read or write (private browsing, quota, policy).
// Session storage is a fallback; if both fail, this tab's in-memory cap still applies.
export function seenPopup(day: number, storages: (() => DayStorage)[], memory: number | undefined) {
  if (memory !== undefined && memory >= day) return true
  return storages.some(access => {
    try {
      const raw = access().getItem(popupDayKey)
      return raw !== null && /^\d{1,8}$/.test(raw) && Number(raw) >= day
    } catch { return false }
  })
}

export function rememberPopup(day: number, storages: (() => DayStorage)[]) {
  for (const access of storages) {
    try { access().setItem(popupDayKey, String(day)); return } catch { /* Try the next store. */ }
  }
}
