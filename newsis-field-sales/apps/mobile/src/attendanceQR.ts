import type { Payloads, State } from '../../../packages/contracts'

// Only the proof goes into the offline event. Verification happens during sync.
export async function attendanceQR(
  code: string,
  { deviceId, route, sessionId, policy, readOnly }: State,
): Promise<NonNullable<Payloads['checkin']['qrProof']>> {
  if (readOnly || policy?.qr !== true || !code.trim())
    throw new Error('Check the assigned route and scan its attendance QR.')
  const scannedAt = new Date().toISOString()
  const action = sessionId ? 'checkout' : 'checkin'
  const message = JSON.stringify([deviceId, route, action, sessionId ?? '', scannedAt])
  const utf8 = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    utf8.encode(code),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, utf8.encode(message))
  const digest = Array.from(new Uint8Array(signature), (v) => v.toString(16).padStart(2, '0')).join('')
  return { scannedAt, digest }
}
