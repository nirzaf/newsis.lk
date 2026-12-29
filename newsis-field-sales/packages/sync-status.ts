import { confirmedReference } from './confirmation'
import type { QueueRow, SyncHealth } from './contracts'

// This is a display-only projection. Never edit saved events or old database
// rows to redact errors from earlier application releases.
export function syncStatus(queue: QueueRow[], health?: SyncHealth, now = Date.now()) {
  let synced = 0, approval = 0, attention = 0
  let last = health?.lastAttempt ?? 0
  let next = Infinity
  for (const q of queue) {
    if (confirmedReference(q)) synced++
    else if (q.status === 'Synced') attention++
    else if (q.status === 'Conflict' && q.issue !== 'rejected') approval++
    else if (q.status === 'Failed' || q.issue === 'rejected' || q.issue === 'damaged') attention++
    if (q.lastAttempt && Number.isFinite(q.lastAttempt)) last = Math.max(last, q.lastAttempt)
    if (q.status === 'Pending' && q.retryAt && q.retryAt > now) next = Math.min(next, q.retryAt)
  }
  if (health && health.retryAt > now) next = health.retryAt
  return { synced, approval, attention, pending: queue.length - synced, last, next: Number.isFinite(next) ? next : 0 }
}

export function displayError(error: unknown, fallback = 'Unable to complete this request. Check Sync activity before retrying.') {
  if (!(error instanceof Error) && !(error instanceof DOMException)) return fallback
  if (error instanceof TypeError || error.name === 'TimeoutError')
    return 'Could not reach the service. Check your connection and retry.'
  if (error.name === 'QuotaExceededError') return 'Storage full. Keep app data and free space elsewhere before retrying.'
  if (error.name !== 'Error' && error.name !== 'CapacitorException') return fallback
  const message = error.message
  if (!message || message.length > 420 || /[<>\r\n{}]|(?:traceback|exception|sqlite|sqlcipher|syntaxerror|databaseerror|operationalerror|select .+ from |at Object\.|undefined is|cannot read properties)/i.test(message))
    return fallback
  return message
}

export function rowError(row: QueueRow) {
  if (!row.error) return undefined
  return displayError(new Error(row.error), 'Keep the original record. Ask your supervisor to check Sync activity.')
}
