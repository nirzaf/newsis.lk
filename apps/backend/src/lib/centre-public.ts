import type { MedusaContainer } from "@medusajs/framework/types"
import type { Snapshot } from "../centre/types"
import { publicSnapshot, readVersion, service } from "./centre"

// Only the resolved public document is reusable. An event evicts it eagerly,
// and every reader checks the immutable revision id even on another worker.
// Never cache a price, inventory count, or promotional eligibility decision.
let cached: { id: string; snapshot: Snapshot } | undefined
export function invalidateStorefront() {
  cached = undefined
}

export async function readPublic(scope: MedusaContainer): Promise<Snapshot> {
  const [head] = await service(scope).listStorefrontRevisions({}, {
    order: { revision: "DESC" }, select: ["id", "revision"], take: 1,
  })
  const id = head?.id ?? "original"
  const now = Date.now()
  const previous = cached?.snapshot
  if (cached?.id === id && previous && previous.now <= now && now < (previous.next ?? Infinity)) {
    return { ...previous, now }
  }

  const version = await readVersion(scope, head?.revision ?? 0)
  const snapshot = await publicSnapshot(scope, version, Date.now())
  if (!version.live.offers.length && !version.scheduled?.offers.length) cached = { id, snapshot }
  return snapshot
}
