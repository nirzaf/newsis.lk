import { expect, test } from '@playwright/test'

test('IndexedDB fences stale tabs and preserves inaccessible ciphertext for support', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async () => {
    const module = '/packages/browser-store.ts'
    const { loadBrowser, saveBrowser } = await import(module)
    const key = 'fixture|owner'
    const original = { version: 0, state: '{}', queue: [{ id: 'fixture', status: 'Pending' }] }
    const writes = await Promise.allSettled([saveBrowser(key, original), saveBrowser(key, original)])
    const saved = await loadBrowser(key)
    const dbs = await indexedDB.databases()
    const db = await new Promise<IDBDatabase>((resolve,reject) => {
      const request = indexedDB.open(dbs.find(d => d.name?.startsWith('newsis-sales'))!.name!)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const read = () => new Promise<{ version: number; bytes: ArrayBuffer }>((resolve, reject) => {
      const row = db.transaction('snapshots').objectStore('snapshots').get(key)
      row.onsuccess = () => resolve(row.result)
      row.onerror = () => reject(row.error)
    })
    const encrypted = await read()
    const tx = db.transaction('snapshots', 'readwrite')
    tx.objectStore('snapshots').put(encrypted, 'fixture|wrong')
    tx.objectStore('snapshots').put({ ...encrypted, version: 2 }, key)
    await new Promise<void>((resolve,reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
    const invalid = await Promise.allSettled([loadBrowser('fixture|wrong'), loadBrowser(key), saveBrowser(key, saved)])
    const remaining = await read()
    db.close()
    return {
      writes: writes.filter(r => r.status === 'fulfilled').length,
      version: saved.version, id: saved.queue[0].id, rejected: invalid.every(r => r.status === 'rejected'),
      kept: remaining.version === 2 && new Uint8Array(encrypted.bytes).every((b,i) => b === new Uint8Array(remaining.bytes)[i]),
    }
  })
  expect(result).toEqual({ writes: 1, version: 1, id: 'fixture', rejected: true, kept: true })
})
