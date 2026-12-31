import { ApiError, push, rpc, type Session } from './client'
import { validReference } from './confirmation'
import type { FieldEvent, QueueRow, SyncHealth } from './contracts'
import { InvoiceHolds, references, validAllocations } from './invoice-holds'
import { signal } from './observability'
import type { Registration } from './recovery'

export function backoff(attempts: number) {
  const delay = Math.min(900_000, 2000 * 2 ** Math.min(attempts, 9))
  return Date.now() + Math.ceil(delay * (0.75 + Math.random() * 0.25))
}

function failure(row: QueueRow, err: unknown, backup: boolean): Partial<QueueRow> {
  const code = err instanceof ApiError ? err.code : 0
  const auth = code === 401 || code === 403
  const conflict = !backup && code === 409
  const permanent = !auth && code >= 400 && code < 500 && code !== 408 && code !== 429
  const attempts = (row.attempts ?? 0) + 1
  const retryAt = permanent ? undefined : Math.max(backoff(attempts), err instanceof ApiError ? err.retryAt ?? 0 : 0)
  if (conflict || (backup && row.status === 'Conflict')) {
    const rejected = err instanceof ApiError && err.message.startsWith('Supervisor rejected')
    return {
      ...(conflict && err instanceof ApiError && err.needsReview ? { backedUp: false } : {}),
      status: 'Conflict', issue: rejected ? 'rejected' : 'review', attempts, retryAt,
      error: conflict && err instanceof ApiError ? err.message : 'Review required. Keep this record on the device.',
    }
  }
  return {
    attempts, retryAt,
    status: permanent ? 'Failed' : 'Pending',
    issue: auth ? 'auth' : permanent ? 'validation' : backup ? 'backup' : 'temporary',
    error: auth ? 'Sign in again to resume synchronisation.'
      : permanent ? 'Request rejected. Ask your supervisor to check the original. Do not re-enter it.'
      : backup ? 'Backup not confirmed. Saved on this device. Retrying automatically.'
      : 'Saved on this device. Retrying automatically.',
  }
}

export function pauseFor(error: unknown, attempts: number): SyncHealth | undefined {
  if (!(error instanceof ApiError) || (error.code !== 429 && !error.retryAt)) return
  return { lastAttempt: Date.now(), serverLimit: true, attempts, retryAt: Math.max(backoff(attempts), error.retryAt ?? 0) }
}

// A failed visit anchor, allocation or approval can block more than one record.
// Check local dependencies before sending. ERP document names need no local event.
function prerequisites(e: FieldEvent) {
  const ids = references(e)
  if (e.stopId && e.stopId !== e.id) ids.push(e.stopId)
  if ('customerId' in e.payload && e.payload.customerId !== e.id) ids.push(e.payload.customerId)
  if (e.type !== 'checkin') ids.push(e.sessionId)
  return ids
}

// ERPNext checks the vehicle empties balance when a bottle transfer arrives.
// Collected bottles reach that balance only with their sale, so a transfer
// waits for every earlier unsent collection or transfer in the same shift.
// Keep in step with Ledger.kt.
function movesEmpties(e: FieldEvent) {
  return e.type === 'bottle_transfer' || (e.type === 'sale' && Array.isArray(e.payload?.bottleReturns) && e.payload.bottleReturns.length > 0)
}

// Holding these lets independent stops continue. A shift close still stops.
const holdable = ['sale', 'payment', 'return', 'customer', 'visit', 'bottle_transfer']

type Save = (id: string, patch: Partial<QueueRow>, pause?: SyncHealth) => Promise<void>

export async function drainBrowser(
  session: Session, access: Registration, queue: QueueRow[], events: FieldEvent[], manual: boolean,
  save: Save, check: () => void,
) {
  // Work on the captured batch. New transactions keep their own durable state.
  const pending = new Map(queue.filter(q => q.status !== 'Synced').map(q => [q.id, q]))
  if (!pending.size) return
  const byId = new Map(events.map(e => [e.id, e]))
  if (byId.size !== events.length || new Set(queue.map(q => q.id)).size !== queue.length)
    throw new Error('Duplicate local record. Keep this device and contact support.')
  const approved = new Set(access.approvedIds)
  const blocked = new Set<string>()
  const holds = new InvoiceHolds()
  const mark = async (row: QueueRow, patch: Partial<QueueRow>, pause?: SyncHealth) => {
    await save(row.id, patch, pause)
    if (patch.status === 'Synced') pending.delete(row.id)
    else pending.set(row.id, { ...row, ...patch })
  }
  let consecutiveFailures = 0
  const failed = async (row: QueueRow, err: unknown, backup: boolean) => {
    const patch = failure(row, err, backup)
    consecutiveFailures = err instanceof ApiError && err.code >= 500 ? consecutiveFailures + 1 : 0
    const attempts = patch.attempts ?? 1
    const pause = pauseFor(err, attempts) ?? (consecutiveFailures >= 3
      ? { lastAttempt: Date.now(), retryAt: backoff(attempts), attempts, serverLimit: false } : undefined)
    await mark(row, { ...patch, lastAttempt: Date.now() }, pause)
    if (err instanceof ApiError && [401, 403].includes(err.code)) throw err
    // Loss of connectivity affects the entire pass. A record-specific rejection
    // or a transient upstream response can leave independent stops eligible.
    return !!pause || !(err instanceof ApiError) || err.code === 408
  }

  // Protect the unsent tail first. A failed checkpoint is never a posting grant.
  for (const row of pending.values()) {
    check()
    const event = byId.get(row.id)
    if (!event || event.deviceId !== session.deviceId || !event.payload ||
        typeof event.payload !== 'object' || !event.sessionId ||
        (event.type === 'payment' && !validAllocations(event.payload))) {
      if (row.issue !== 'damaged') await mark(row, { status: 'Failed', issue: 'damaged',
        error: 'Local record incomplete. Keep this device and contact support.' })
      blocked.add(row.id)
      continue
    }
    if (row.issue === 'damaged' || row.backedUp || (!access.recovery && (row.status !== 'Conflict' || approved.has(row.id)))) continue
    if (!manual && ((row.retryAt ?? 0) > Date.now() || row.status === 'Failed')) {
      blocked.add(row.id)
      continue
    }
    let state: string
    try {
      const result = await rpc<{ state: string; eventId?: string }>('backup_pending', session, { event, conflict: row.status === 'Conflict' })
      // Match native acknowledgement rules: optional echoes must identify this
      // event, and checkpoint replies cannot also claim a posted/conflict receipt.
      if (!['Saved', 'Approved', 'Recorded', 'Pending', 'Rejected'].includes(result?.state) ||
          (result.eventId !== undefined && result.eventId !== event.id) ||
          ['reference', 'conflict', 'error', 'exception', 'exc', 'exc_type'].some(key => key in result))
        throw new ApiError(502, 'Backup not confirmed.')
      state = result.state
      consecutiveFailures = 0
    } catch (err) {
      if (await failed(row, err, true)) return
      blocked.add(row.id)
      continue
    }
    const review = state === 'Pending' || state === 'Rejected'
    await mark(row, review ? {
      backedUp: true, status: 'Conflict', issue: state === 'Rejected' ? 'rejected' : 'review',
      error: state === 'Rejected' ? 'Supervisor rejected this record. Contact support.' : 'Waiting for supervisor approval.',
    } : state === 'Recorded'
      ? { backedUp: true, status: 'Pending', issue: undefined, retryAt: undefined }
      : { backedUp: true })
    if (review) blocked.add(row.id)
  }

  const empties: FieldEvent[] = []
  for (const row of pending.values()) {
    check()
    const event = byId.get(row.id)
    if (!event) break // Without the original event, the shift and effects are unknown.
    const awaitsEmpties = event.type === 'bottle_transfer' &&
      empties.some(e => e.sessionId === event.sessionId && pending.has(e.id))
    if (movesEmpties(event)) empties.push(event)
    if (row.issue === 'damaged') {
      if (!event.sessionId || event.deviceId !== session.deviceId || !event.payload ||
          !['sale', 'return', 'visit', 'payment', 'customer'].includes(event.type)) break
      if (holds.next(event) === 'stop') break
      holds.hold(event, true)
      continue
    }
    const action = holds.next(event)
    if (action === 'stop') break
    if (action === 'wait') {
      if (row.status === 'Pending' && !row.issue)
        await mark(row, { issue: 'dependency', error: 'Waiting for a linked transaction. If this persists, contact your supervisor.' })
      continue
    }
    const legacy = event.type === 'order' && event.payload.special === true && !event.payload.review
    const allowed = row.status === 'Conflict' && approved.has(row.id)
    const review = (row.status === 'Conflict' && !allowed) || (row.status === 'Failed' && !manual)
    if (legacy && review) continue
    const dependent = !legacy && (awaitsEmpties || prerequisites(event).some(id => id && pending.has(id)))
    if (dependent && row.issue !== 'dependency' && row.status === 'Pending') {
      await mark(row, { issue: 'dependency', error: 'Waiting for a linked transaction. If this persists, contact your supervisor.' })
    }
    if (blocked.has(row.id) || dependent || review || (!manual && !allowed && (row.retryAt ?? 0) > Date.now())) {
      if (!holdable.includes(event.type)) break
      holds.hold(event)
      continue
    }

    const lastAttempt = Date.now()
    await mark(row, { status: 'Syncing', lastAttempt, retryAt: undefined, error: undefined, issue: undefined })
    check()
    const operation = event.type === 'sale' ? 'invoice' : event.type
    const measured = ['invoice', 'payment', 'return'].includes(operation)
    let reference: string
    try {
      const response = await push(session, event)
      if (!validReference(response?.reference)) throw new ApiError(502, 'Unconfirmed receipt.')
      reference = response.reference
      consecutiveFailures = 0
    } catch (err) {
      if (measured) signal(operation, true)
      if (await failed(row, err, false)) return
      if (legacy && err instanceof ApiError && err.code < 500) continue
      if (!holdable.includes(event.type)) break
      holds.hold(event)
      continue
    }
    // Persistence failure after an ERP commit is not a server rejection. A
    // restart must replay the untouched UUID from the durable Syncing state.
    await mark(row, { status: 'Synced', lastAttempt, reference, error: undefined, issue: undefined, retryAt: undefined })
    if (measured) signal(operation)
  }
}
