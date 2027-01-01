import { useCallback, useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { App } from '@capacitor/app'
import { Native, isAndroid } from '../plugins/native'
import { ApiError, rpc, type Session } from './client'
import { production } from './environment'

const maxCents = 999_999_999_999_999 // representation bound, not a business spending limit
const maxJournal = 12_000_000
const amountSchema = z.number().int().positive().max(maxCents)
const uuid = z.string().uuid()
const statuses = z.enum(['Pending', 'Approved', 'Rejected'])
const categorySchema = z.object({
  id: z.string(), label: z.string(), enabled: z.boolean(),
  limit: amountSchema.nullable(), approvalRequired: z.boolean(), autoApprove: amountSchema.nullable(),
  receiptRequired: z.boolean(), editPending: z.boolean(), resubmitRejected: z.boolean(),
})
const expenseSchema = z.object({
  id: uuid, agent: z.string(), salesperson: z.string(), category: z.string(), categoryLabel: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), amount: amountSchema, description: z.string(), status: statuses,
  revision: z.number().int().positive(), hasReceipt: z.boolean(), reason: z.string(),
})
const snapshotSchema = z.object({ enabled: z.boolean(), newEntriesAllowed: z.boolean().default(false), categories: z.array(categorySchema), expenses: z.array(expenseSchema) })
const submissionSchema = z.object({
  id: uuid, mutationId: uuid, revision: z.number().int().nonnegative(), category: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), amount: amountSchema, description: z.string().min(1).max(1000),
  receipt: z.string().startsWith('data:image/jpeg;base64,').max(2_799_999).optional(),
})
const journalSchema = z.object({
  snapshot: snapshotSchema.nullable(),
  serverPauseUntil: z.number().nonnegative().default(0),
  nextSnapshotAt: z.number().nonnegative().default(0),
  queue: z.array(z.object({ entry: submissionSchema, attempts: z.number().int().nonnegative(),
    retryAt: z.number().nonnegative(), review: z.boolean(), paused: z.boolean().default(false) })),
})
export type ExpenseCategory = z.infer<typeof categorySchema>
export type Expense = z.infer<typeof expenseSchema>
export type ExpenseInput = z.infer<typeof submissionSchema>
export type ExpenseJournal = z.infer<typeof journalSchema>
type Stored = { version: number; journal: ExpenseJournal }
const empty = (): ExpenseJournal => ({ snapshot: null, serverPauseUntil: 0, nextSnapshotAt: 0, queue: [] })
export const expenseToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
export function expenseCents(raw: string) {
  if (!/^\d{1,13}(?:\.\d{1,2})?$/.test(raw)) throw Error('Enter a positive amount with up to two decimal places.')
  const [whole, decimal = ''] = raw.split('.')
  return amountSchema.parse(Number(whole) * 100 + Number(decimal.padEnd(2, '0')))
}
export function expenseMoney(cents: number | string) {
  const n = BigInt(cents)
  return 'LKR ' + (n / 100n).toLocaleString('en-LK') + '.' + String(n % 100n).padStart(2, '0')
}
export const expenseAmountInput = (cents: number) => String(BigInt(cents) / 100n) + '.' + String(BigInt(cents) % 100n).padStart(2, '0')
export const expenseEditable = (row: Expense, category?: ExpenseCategory) =>
  !!category && ((row.status === 'Pending' && category.editPending) || (row.status === 'Rejected' && category.resubmitRejected))

type CipherRow = { version: number; key: CryptoKey; iv: Uint8Array<ArrayBuffer>; bytes: ArrayBuffer }
let browserDB: Promise<IDBDatabase> | undefined
function db() {
  if (!browserDB) browserDB = new Promise((resolve, reject) => {
    const open = indexedDB.open(production ? 'newsis-expenses-live' : 'newsis-expenses-training', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('journals')
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => { browserDB = undefined; reject(open.error) }
  })
  return browserDB
}
const associated = (owner: string, version: number) => new TextEncoder().encode(JSON.stringify([owner, version]))
async function load(owner: string): Promise<Stored> {
  if (isAndroid) {
    const saved = await Native.expenseLoad({ owner })
    return { version: saved.version, journal: saved.version ? journalSchema.parse(JSON.parse(saved.body)) : empty() }
  }
  const connection = await db()
  const row = await new Promise<CipherRow | undefined>((resolve, reject) => {
    const r = connection.transaction('journals').objectStore('journals').get(owner)
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error)
  })
  if (!row) return { version: 0, journal: empty() }
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: row.iv, additionalData: associated(owner, row.version) }, row.key, row.bytes)
  return { version: row.version, journal: journalSchema.parse(JSON.parse(new TextDecoder().decode(bytes))) }
}
async function save(owner: string, previous: Stored, journal: ExpenseJournal): Promise<Stored> {
  const body = JSON.stringify(journal)
  if (body.length > maxJournal) throw Error('Expense storage is full. Sync existing receipts before adding another.')
  if (isAndroid) {
    const result = await Native.expenseSave({ owner, version: previous.version, body })
    if (result.version !== previous.version + 1) throw Error('Expense storage not confirmed.')
    return { version: result.version, journal }
  }
  const version = previous.version + 1
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const bytes = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: associated(owner, version) }, key, new TextEncoder().encode(body))
  const connection = await db()
  await new Promise<void>((resolve, reject) => {
    const tx = connection.transaction('journals', 'readwrite', { durability: 'strict' })
    const store = tx.objectStore('journals')
    const read = store.get(owner)
    read.onsuccess = () => {
      if ((read.result?.version ?? 0) !== previous.version) tx.abort()
      else store.put({ version, key, iv, bytes }, owner)
    }
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(Error('Expense changed in another tab or storage is unavailable. No new expense was committed.'))
    tx.onerror = () => reject(tx.error)
  })
  return { version, journal }
}
type ExpenseMethod = 'expense_snapshot' | 'expense_submit' | 'expense_receipt'
async function request(session: Session, method: ExpenseMethod, args: object = {}) {
  if (session.demo || session.expiresAt <= Date.now()) throw new ApiError(401, 'Sign in again.')
  if (isAndroid) {
    if (method !== 'expense_receipt') throw Error('Expense delivery belongs to the native drain.')
    try { return await Native.expenseRpc({ owner: JSON.stringify([session.user, session.deviceId]), method, arguments: args }) }
    catch (error) {
      const e = error as { code?: string; data?: { status?: number; retryAt?: number } }
      if (e.code === 'EXPENSE_HTTP' && typeof e.data?.status === 'number' && Number.isInteger(e.data.status))
        throw new ApiError(e.data.status, 'Expense server response requires attention.', e.data?.retryAt)
      throw error
    }
  }
  const deviceId = session.deviceId
  if (method === 'expense_submit') return rpc<unknown>(method, session, { deviceId, ...args })
  return rpc<unknown>(method + '?' + new URLSearchParams({ deviceId, ...args } as Record<string, string>), session)
}
export function checkSnapshot(raw: unknown, user: string) {
  const data = snapshotSchema.parse(raw)
  if (data.expenses.some(row => row.agent !== user) ||
      new Set(data.expenses.map(row => row.id)).size !== data.expenses.length ||
      new Set(data.categories.map(row => row.id)).size !== data.categories.length)
    throw Error('Unconfirmed expense snapshot.')
  return data
}
export function checkAcknowledgement(raw: unknown, entry: ExpenseInput, user: string) {
  const data = z.object({ mutationId: uuid, expense: expenseSchema }).parse(raw)
  if (data.mutationId !== entry.mutationId || data.expense.id !== entry.id || data.expense.agent !== user ||
      data.expense.revision < entry.revision + 1) throw Error('Unconfirmed expense receipt.')
  return data.expense
}
export function retryExpense(error: unknown, attempts: number, now: number) {
  // A timeout/missing response is never evidence that the write did not happen.
  const code = error instanceof ApiError ? error.code : undefined
  const review = code != null && [400, 409, 413, 417, 422].includes(code)
  return { review, attempts: attempts + 1,
    retryAt: Math.max(now + Math.min(15 * 60_000, 15_000 * 2 ** Math.min(attempts, 6)), error instanceof ApiError ? error.retryAt ?? 0 : 0) }
}
export interface ExpenseModule {
  journal: ExpenseJournal
  available: boolean
  error: string
  syncing: boolean
  save: (entry: ExpenseInput) => Promise<void>
  retry: () => void
  receipt: (id: string) => Promise<string>
}
export function useExpenses(session: Session): ExpenseModule {
  const owner = JSON.stringify([session.user, session.deviceId])
  const [journal, setJournal] = useState<ExpenseJournal>(empty)
  const [error, setError] = useState('')
  const [syncing, setSyncing] = useState(false)
  const alive = useRef(true)
  const cached = useRef<ExpenseJournal>(empty())
  const running = useRef(false)
  const nextPull = useRef(0)
  const wake = useRef(false)
  const chain = useRef<Promise<unknown>>(Promise.resolve())
  // Only hold the short durable-state lock during read+write, never HTTP.
  const mutate = useCallback(<T,>(fn: (current: ExpenseJournal) => { journal: ExpenseJournal; result: T }): Promise<T> => {
    const task = chain.current.catch(() => undefined).then(async () => {
      const action = async () => {
        if (!alive.current) throw Error('Session closed.')
        // Native delivery can commit while a form is being saved. Rebase
        // only explicit CAS conflicts against the latest journal, retaining
        // the identical immutable mutation rather than inventing a new one.
        for (let attempt = 0; ; attempt++) {
          if (!alive.current) throw Error('Session closed.')
          const current = await load(owner)
          const changed = fn(current.journal)
          try {
            const stored = changed.journal === current.journal ? current : await save(owner, current, changed.journal)
            if (alive.current) { cached.current = stored.journal; setJournal(stored.journal) }
            return changed.result
          } catch (failure) {
            if (!isAndroid || (failure as { code?: string })?.code !== 'EXPENSE_CAS' || attempt >= 3) throw failure
          }
        }
      }
      return !isAndroid && navigator.locks ? navigator.locks.request('expense-state:' + owner, action) : action()
    })
    chain.current = task
    return task
  }, [owner])
  const run = useCallback(async function drain(manual = false) {
    if (session.demo || !alive.current || session.readOnly || session.expiresAt <= Date.now()) return
    if (isAndroid) {
      // Read the shared encrypted journal even when offline; the worker may
      // have completed during backgrounding. There is no second JS drain.
      if (running.current) { wake.current = true; return }
      running.current = true
      try {
        const current = await mutate(j => ({ journal: j, result: j }))
        if (navigator.onLine && alive.current) {
          if (manual || Date.now() >= current.nextSnapshotAt || current.queue.some(row => !row.review && !row.paused && row.retryAt <= Date.now())) setSyncing(true)
          const result = await Native.expenseSync({ owner, manual })
          await mutate(j => ({ journal: j, result: undefined }))
          if (alive.current) setError(result.error)
        }
      } catch {
        if (alive.current) setError('Expense storage or sync unavailable. Keep app data and retry.')
      } finally {
        running.current = false
        if (alive.current) setSyncing(false)
        if (wake.current && alive.current) { wake.current = false; void drain() }
      }
      return
    }
    if (!navigator.onLine || cached.current.serverPauseUntil > Date.now()) return
    if (!manual && Date.now() < nextPull.current && !cached.current.queue.some(row => !row.review && !row.paused && row.retryAt <= Date.now())) return
    if (running.current) { wake.current = true; return }
    running.current = true
    setSyncing(true)
    const work = async () => {
      const current = await mutate(j => ({ journal: j, result: j }))
      if (current.serverPauseUntil > Date.now()) return
      if (manual || Date.now() >= nextPull.current) {
        nextPull.current = Date.now() + 60_000
        try {
          const snapshot = checkSnapshot(await request(session, 'expense_snapshot'), session.user)
          if (!alive.current) return
          if (!snapshot.enabled && !current.queue.length) nextPull.current = Date.now() + 15 * 60_000
          await mutate(j => {
            const reopened = snapshot.enabled && snapshot.newEntriesAllowed && j.queue.some(row => row.paused)
            return { journal: JSON.stringify(j.snapshot) === JSON.stringify(snapshot) && !reopened ? j : {
              ...j, snapshot,
              queue: reopened ? j.queue.map(row => row.paused ? { ...row, paused: false, retryAt: 0 } : row) : j.queue,
            }, result: undefined }
          })
          setError('')
        } catch (failure) {
          if (failure instanceof ApiError && failure.code === 429) {
            const pause = retryExpense(failure, 0, Date.now()).retryAt
            await mutate(j => ({ journal: { ...j, serverPauseUntil: Math.max(j.serverPauseUntil, pause) }, result: undefined }))
            return
          }
          // An unavailable module or disabled proxy must never interfere with sales.
          if (current.snapshot || current.queue.length) setError('Expense refresh unavailable. Saved work is preserved.')
        }
      }
      // Retry independent records, never block sales nor let one validation failure stop others.
      const pending = await mutate(j => ({ journal: j, result: j.queue.filter(row => !row.review && !row.paused && Date.now() >= row.retryAt).slice(0, 3) }))
      for (const row of pending) {
        if (!alive.current || !navigator.onLine) break
        try {
          const result = checkAcknowledgement(await request(session, 'expense_submit', { entry: row.entry }), row.entry, session.user)
          if (!alive.current) return
          await mutate(j => {
            const snapshot = j.snapshot
            return { journal: { ...j, queue: j.queue.filter(p => p.entry.mutationId !== row.entry.mutationId),
              snapshot: snapshot ? { ...snapshot, expenses: [result, ...snapshot.expenses.filter(r => r.id !== result.id)] } : null }, result: undefined }
          })
          setError('')
        } catch (e) {
          const paused = e instanceof ApiError && e.code === 423 && row.entry.revision === 0
          const next = paused ? { review: false, attempts: row.attempts, retryAt: 0 } : retryExpense(e, row.attempts, Date.now())
          if (!alive.current) return
          await mutate(j => ({ journal: { ...j,
            snapshot: paused && j.snapshot ? { ...j.snapshot, newEntriesAllowed: false } : j.snapshot,
            serverPauseUntil: e instanceof ApiError && e.code === 429 ? Math.max(j.serverPauseUntil, next.retryAt) : j.serverPauseUntil,
            queue: j.queue.map(p => p.entry.mutationId === row.entry.mutationId ? { ...p, ...next, paused } : p) }, result: undefined }))
          // The server checked exact replay first. Hold a confirmed-unaccepted
          // original without repeatedly submitting or discarding it. Still pull
          // status and deliver permitted corrections/other rows normally.
          setError(paused ? 'New expense entry is paused. Original saved work will resume after authorised reopening.' :
            next.review ? 'An expense needs review. Open it to check the current policy.' : 'Expense delivery delayed. Original records will retry.')
          if (e instanceof ApiError && [401, 403, 429].includes(e.code)) break
        }
      }
    }
    try {
      if (!isAndroid && navigator.locks) await navigator.locks.request('expense-sync:' + owner, { ifAvailable: true }, lock => lock ? work() : Promise.resolve())
      else await work()
    } catch {
      if (alive.current) setError('Expense storage or sync unavailable. Keep app data and retry.')
    } finally {
      running.current = false
      if (alive.current) setSyncing(false)
      if (wake.current && alive.current) { wake.current = false; void drain() }
    }
  }, [session, owner, mutate])
  useEffect(() => {
    if (session.demo) return
    alive.current = true
    void mutate(j => ({ journal: j, result: undefined })).then(() => run()).catch(() => setError('Expense storage could not be opened. Keep app data and contact support.'))
    const trigger = () => { if (document.visibilityState !== 'hidden') void run() }
    const interval = window.setInterval(trigger, 15_000)
    window.addEventListener('online', trigger)
    document.addEventListener('visibilitychange', trigger)
    const listener = isAndroid ? App.addListener('appStateChange', ({ isActive }) => { if (isActive) trigger() }) : undefined
    return () => {
      alive.current = false
      clearInterval(interval)
      window.removeEventListener('online', trigger)
      document.removeEventListener('visibilitychange', trigger)
      if (listener) void listener.then(l => l.remove())
    }
  }, [session, mutate, run])
  return {
    journal, available: !!journal.snapshot?.enabled || !!journal.snapshot?.expenses.length || !!journal.queue.length,
    error, syncing,
    save: async input => {
      const entry = submissionSchema.parse(input)
      await mutate(j => {
        if (!j.snapshot?.enabled) throw Error('Expense management is not currently enabled.')
        if (entry.revision === 0 && !j.snapshot.newEntriesAllowed) throw Error('New expense entry is paused. Keep your existing saved work.')
        if (j.queue.some(p => p.entry.id === entry.id && !p.review)) throw Error('Original expense is awaiting confirmation. Do not re-enter it.')
        return { journal: { ...j, queue: [...j.queue.filter(p => p.entry.id !== entry.id), { entry, attempts: 0, retryAt: 0, review: false, paused: false }] }, result: undefined }
      })
      void run()
    },
    retry: () => { void run(true) },
    receipt: async id => {
      const response = z.object({ id: uuid, data: z.string().startsWith('data:image/jpeg;base64,').max(4_000_000) }).parse(await request(session, 'expense_receipt', { expenseId: id }))
      if (response.id !== id) throw Error('Receipt unavailable.')
      return response.data
    },
  }
}
