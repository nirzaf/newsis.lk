import { production } from './environment'

export function signal(name: string, failed = false, value = 0) {
  if (!production || import.meta.env.VITE_NEWSIS_TELEMETRY !== '1') return
  try {
    if (location.origin !== 'https://sales.newsis.lk' || !navigator.onLine) return
    void fetch('/_field-signal', {
      method: 'POST',
      body: JSON.stringify([name, failed, value]),
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(1500),
    }).catch(() => {})
  } catch {
    // Never enqueue diagnostic data in the transaction outbox.
  }
}
