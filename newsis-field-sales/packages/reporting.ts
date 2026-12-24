import { z } from 'zod'
import type { Payloads, QueueRow, State } from './contracts'
import { paymentTotals } from './payments'

const count = z.number().int().nonnegative()
const isoDate = z.iso.date()
const daily = z.object({
  date: isoDate,
  sales: z.number().int(),
  collections: count,
  invoices: count,
  cancelled: count,
})
export const reportSchema = z
  .object({
    start: isoDate,
    end: isoDate,
    productiveCall: z.enum(['invoice', 'outlet-day']).optional(),
    coverage: z.enum(['visited', 'productive']).optional(),
    days: z.array(daily).max(62),
    orders: z.record(z.string(), z.string()).optional(),
    receipts: z.record(z.string(), z.record(z.string(), z.string())).optional(),
  })
  .refine(
    ({ start, end, days }) =>
      start <= end &&
      days.every((d) => d.date >= start && d.date <= end) &&
      new Set(days.map((d) => d.date)).size === days.length,
  )
export type Report = z.infer<typeof reportSchema>
export type Period = { start: string; end: string }
const calendar = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' })
export const salesDay = (stamp: number | string = Date.now()) => calendar.format(new Date(stamp))
export const monthToDate = (end: string) => ({ start: `${end.slice(0, 8)}01`, end })
export const validPeriod = ({ start, end }: Period) =>
  isoDate.safeParse(start).success && isoDate.safeParse(end).success && start <= end

/** A missing day inside the server window means zero. Outside it the total is unknown. */
export function postedTotals(report: Report | undefined, period: Period) {
  if (!report || !validPeriod(period) || period.start < report.start || period.end > report.end)
    return undefined
  const totals = { sales: 0, collections: 0, invoices: 0, cancelled: 0 }
  for (const d of report.days) {
    if (d.date < period.start || d.date > period.end) continue
    totals.sales += d.sales
    totals.collections += d.collections
    totals.invoices += d.invoices
    totals.cancelled += d.cancelled
  }
  return totals
}

export function basisPoints(value: number, total: number) {
  if (total <= 0) return undefined
  const rate = (BigInt(Math.abs(value)) * 10000n + BigInt(total) / 2n) / BigInt(total)
  return Math.sign(value) * Number(rate)
}

// History needs no evidence, coordinates, QR proofs, remarks or stock ledgers.
type HistoryRow = { id: string; createdAt: string; status: string } & (
  | { type: 'visit'; customerId: string; arrival: string; outcome: Payloads['visit']['outcome'] }
  | { type: 'checkin' | 'checkout' }
)
export function deviceTotals(state: State, queue: QueueRow[], period: Period) {
  const outlets = new Set(state.customers.map((c) => c.id))
  const status = new Map(queue.map((q) => [q.id, q]))
  // Registration UUIDs survive in old events even after refresh assigns ERP customer names.
  const sessions = new Map<string, string | undefined>()
  const aliases = new Map<string, string>()
  for (const e of state.events) {
    if (e.deviceId !== state.deviceId) continue
    if (e.type === 'checkin') sessions.set(e.sessionId, e.payload.route)
    const row = status.get(e.id)
    if (e.type === 'customer' && row?.status === 'Synced' && row.reference && outlets.has(row.reference))
      aliases.set(e.id, row.reference)
  }
  const history: HistoryRow[] = []
  const calls = new Map<string, Set<string>>()
  const reach = new Map<string, Set<string>>()
  const productive = new Set<string>()
  const visited = new Set<string>()
  let sales = 0,
    cash = 0,
    other = 0,
    visits = 0,
    pending = 0,
    billed = 0,
    discounted = 0
  for (const e of state.events) {
    if (e.deviceId !== state.deviceId) continue
    const route = sessions.get(e.sessionId)
    if (route ? route !== state.route : (state.routes?.length ?? 1) > 1) continue
    const date = salesDay(e.createdAt)
    if (date < period.start || date > period.end) continue
    const sync = status.get(e.id)?.status ?? 'On device'
    if (e.type === 'checkin' || e.type === 'checkout') {
      history.push({ id: e.id, createdAt: e.createdAt, type: e.type, status: sync })
      continue
    }
    if (e.type !== 'visit' && e.type !== 'payment' && e.type !== 'sale') continue
    const id = aliases.get(e.payload.customerId) ?? e.payload.customerId
    if (!outlets.has(id)) continue
    if (e.type === 'visit') {
      history.push({
        id: e.id,
        createdAt: e.createdAt,
        type: e.type,
        customerId: id,
        status: sync,
        arrival: e.payload.arrival,
        outcome: e.payload.outcome,
      })
      visited.add(id)
      visits++
      continue
    }
    if (sync !== 'Synced') pending++
    const payments = paymentTotals(e.payload)
    cash += payments.cash
    other += payments.other
    if (e.type !== 'sale') continue
    sales += e.payload.total
    for (const line of e.payload.lines) {
      if (line.freeIssue || !line.qty || !line.price) continue
      billed++
      if (line.discountAmount || line.discountBps) discounted++
      productive.add(id)
      const key = state.report?.productiveCall === 'invoice' ? e.id : `${date}:${id}`
      if (!calls.has(key)) calls.set(key, new Set())
      calls.get(key)?.add(line.sku)
      if (!reach.has(line.sku)) reach.set(line.sku, new Set())
      reach.get(line.sku)?.add(id)
    }
  }
  history.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  const skuCount = [...calls.values()].reduce((sum, set) => sum + set.size, 0)
  return {
    sales,
    cash,
    other,
    pending,
    visits,
    history,
    productiveCalls: calls.size,
    productiveOutlets: productive.size,
    coverage: basisPoints(
      state.report?.coverage === 'visited' ? visited.size : productive.size,
      outlets.size,
    ),
    skusPerCall: calls.size ? skuCount / calls.size : undefined,
    utilisation: basisPoints(discounted, billed),
    reach: [...reach]
      .map(([sku, shops]) => ({ sku, outlets: shops.size }))
      .sort((a, b) => b.outlets - a.outlets),
  }
}

export function outstanding(state: State) {
  if (
    state.readOnly ||
    !state.downloadedAt ||
    (state.customers.length && !state.customers.some((c) => c.serverDue != null))
  )
    return undefined
  return state.customers.reduce((sum, c) => sum + Math.max(0, c.serverDue ?? 0), 0)
}

export function ageing(state: State) {
  const total = outstanding(state)
  if (total === undefined) return
  const asOf = state.report?.end ?? salesDay(state.downloadedAt)
  const buckets = ['Current', '1–30 days', '31–60 days', '61–90 days', 'Over 90 days', 'No due date'].map(
    (label) => ({ label, amount: 0 }),
  )
  const names = new Map(state.customers.map((c) => [c.id, c.name]))
  const rows = []
  for (const inv of state.invoices) {
    const amount = inv.serverDue
    if (!amount || amount < 0 || !names.has(inv.customerId)) continue
    const due = isoDate.safeParse(inv.dueDate).data
    const days = due ? (Date.parse(asOf) - Date.parse(due)) / 86_400_000 : undefined
    const index = days === undefined ? 5 : days <= 0 ? 0 : Math.min(4, Math.ceil(days / 30))
    buckets[index].amount += amount
    rows.push({
      id: inv.id,
      reference: inv.reference,
      customer: names.get(inv.customerId),
      due,
      amount,
      index,
    })
  }
  rows.sort((a, b) => (a.due ?? 'z').localeCompare(b.due ?? 'z'))
  return { total, asOf, buckets, rows, difference: total - buckets.reduce((sum, b) => sum + b.amount, 0) }
}
