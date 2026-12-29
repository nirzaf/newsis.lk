import { production } from './environment'
// Browser workspaces and local practice. Signed-in Android data and its outbox always use the native encrypted database.
import type { NativeSnapshot } from '../plugins/native'
interface Encrypted {
  key: CryptoKey
  iv: Uint8Array<ArrayBuffer>
  bytes: ArrayBuffer
  version: number
}
const db = new Promise<IDBDatabase>((resolve, reject) => {
  const open = indexedDB.open(production ? 'newsis-sales-live' : 'newsis-sales', 1)
  open.onupgradeneeded = () => open.result.createObjectStore('snapshots')
  open.onsuccess = () => resolve(open.result)
  open.onerror = () => reject(open.error)
})
export async function loadBrowser(owner: string): Promise<NativeSnapshot> {
  const store = (await db).transaction('snapshots').objectStore('snapshots')
  const row = await new Promise<Encrypted | undefined>((resolve, reject) => {
    const r = store.get(owner)
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
  if (row === undefined) return { version: 0, state: null, queue: [] }
  const damaged = 'Saved work cannot be read. Keep this browser profile and contact support.'
  if (!row || !Number.isSafeInteger(row.version) || row.version < 1) throw Error(damaged)
  const data = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: row.iv, additionalData: new TextEncoder().encode(owner) },
    row.key,
    row.bytes,
  ).catch(() => { throw Error(damaged) })
  const snapshot = JSON.parse(new TextDecoder().decode(data))
  if (snapshot?.version !== row.version || typeof snapshot.state !== 'string' || !Array.isArray(snapshot.queue))
    throw Error(damaged)
  return snapshot
}
export async function saveBrowser(owner: string, snapshot: NativeSnapshot) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const version = snapshot.version + 1
  const bytes = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(owner) },
    key,
    new TextEncoder().encode(JSON.stringify({ ...snapshot, version })),
  )
  const connection = await db
  await new Promise<void>((resolve, reject) => {
    const tx = connection.transaction('snapshots', 'readwrite', { durability: 'strict' })
    const store = tx.objectStore('snapshots')
    const r = store.get(owner)
    r.onsuccess = () => {
      if ((r.result === undefined ? 0 : r.result?.version) !== snapshot.version) {
        tx.abort()
        return
      }
      store.put({ version, key, iv, bytes }, owner)
    }
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(Error('Cannot save this transaction. Check storage and other open tabs.'))
  })
  return { ...snapshot, version }
}
