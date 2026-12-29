import { visits as visitRows } from './visits'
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
const reach = z.object({ sku: z.string().min(1), units: count })
const metrics = z
  .object({
    date: isoDate,
    calls: count,
    skuCount: count,
    visits: count,
    gross: count,
    discount: count,
    buyers: z.array(count),
    units: z.array(reach),
  })
  .refine((d) => d.calls <= d.visits && d.discount <= d.gross && new Set(d.buyers).size === d.buyers.length)
const goal = z
  .object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    route: z.string(),
    product: z.string(),
    category: z.string(),
    sales: count,
    collections: count,
    days: z.array(daily.pick({ date: true, sales: true, collections: true })).max(31),
  })
  .refine(
    (g) =>
      g.days.every((d) => d.date.startsWith(g.month)) &&
      new Set(g.days.map((d) => d.date)).size === g.days.length,
  )
export const reportSchema = z
  .object({
    start: isoDate,
    end: isoDate,
    assigned: count.optional(),
    metrics: z.array(metrics).max(62).optional(),
    targets: z.array(goal).optional(),
    // Accept old downloads, but legacy choices no longer redefine client KPIs.
    productiveCall: z.enum(['invoice', 'outlet-day']).optional(),
    coverage: z.enum(['visited', 'productive']).optional(),
    days: z.array(daily).max(62),
    orders: z.record(z.string(), z.string()).optional(),
    receipts: z.record(z.string(), z.record(z.string(), z.string())).optional(),
  })
  .refine(
    ({ start, end, days, metrics }) =>
      start <= end &&
      days.every((d) => d.date >= start && d.date <= end) &&
      new Set(days.map((d) => d.date)).size === days.length &&
      (!metrics ||
        (metrics.every((d) => d.date >= start && d.date <= end) &&
          new Set(metrics.map((d) => d.date)).size === metrics.length)),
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

function indicators(
  calls: number,
  skuCount: number,
  visits: number,
  productiveOutlets: number,
  assigned: number,
  gross: number,
  discount: number,
  units: Map<string, number>,
) {
  return {
    productiveCalls: calls,
    skusPerCall: calls ? skuCount / calls : undefined,
    visits,
    productiveOutlets,
    coverage: basisPoints(productiveOutlets, assigned),
    utilisation: basisPoints(discount, gross),
    reach: Array.from(units, ([sku, units]) => ({ sku, units })).sort(
      (a, b) => b.units - a.units || a.sku.localeCompare(b.sku),
    ),
  }
}

export function postedIndicators(report: Report | undefined, period: Period) {
  if (!report?.metrics || report.assigned === undefined || !postedTotals(report, period)) return
  const units = new Map<string, number>()
  const outlets = new Set<number>()
  let calls = 0,
    skuCount = 0,
    visits = 0,
    gross = 0,
    discount = 0
  for (const d of report.metrics) {
    if (d.date < period.start || d.date > period.end) continue
    calls += d.calls
    skuCount += d.skuCount
    visits += d.visits
    gross += d.gross
    discount += d.discount
    for (const id of d.buyers) outlets.add(id)
    for (const row of d.units) units.set(row.sku, (units.get(row.sku) ?? 0) + row.units)
  }
  return indicators(calls, skuCount, visits, outlets.size, report.assigned, gross, discount, units)
}

export function monthlyProgress(report: Report | undefined, end: string) {
  if (!report || !postedTotals(report, monthToDate(end))) return []
  return (report.targets ?? [])
    .filter((t) => t.month === end.slice(0, 7))
    .map((t) => {
      const scope = [t.route, t.product, t.category].filter(Boolean).join(' · ')
      let sales = 0,
        collections = 0
      const days = t.days
        .filter((d) => d.date <= end)
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((d) => {
          sales += d.sales
          collections += d.collections
          return {
            ...d,
            salesProgress: basisPoints(sales, t.sales),
            collectionProgress: basisPoints(collections, t.collections),
          }
        })
      return {
        scope,
        key: JSON.stringify([t.route, t.product, t.category]),
        sales,
        collections,
        salesTarget: t.sales,
        collectionTarget: t.collections,
        salesProgress: basisPoints(sales, t.sales),
        collectionProgress: basisPoints(collections, t.collections),
        days,
      }
    })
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
    if (e.type === 'checkin') sessions.set(e.sessionId, e.route || e.payload.route)
    const row = status.get(e.id)
    if (e.type === 'customer' && row?.status === 'Synced' && row.reference && outlets.has(row.reference))
      aliases.set(e.id, row.reference)
  }
  const history: HistoryRow[] = []
  const calls = new Map<string, Set<string>>()
  const matches = new Map<string, { id: string; time: number }[]>()
  const candidates: { key: string; time: number; skus: string[] }[] = []
  const units = new Map<string, number>()
  const seen = new Set<string>()
  const productive = new Set<string>()

  let sales = 0,
    cash = 0,
    other = 0,
    visits = 0,
    pending = 0,
    gross = 0,
    discounted = 0
  const stops = visitRows(state.events)
  for (const stop of stops) {
    const rows = stop.links.map(link => status.get(link.id))
    const row = rows.find(r => r?.status !== 'Synced') ?? rows[0]
    if (row) status.set(stop.id, row)
  }
  for (const e of [...state.events.filter(e => e.type !== 'visit'), ...stops]) {
    if (e.deviceId !== state.deviceId || seen.has(e.id)) continue
    seen.add(e.id)
    // Only legacy records inherit the check-in route. A shift may cover several routes.
    const route = e.route || sessions.get(e.sessionId)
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
    if (!outlets.has(id) && e.type !== 'visit') continue
    const key = JSON.stringify([e.sessionId, id])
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
      if (e.payload.outcome === 'sale') {
        const list = matches.get(key) ?? []
        list.push({ id: e.id, time: Date.parse(e.createdAt) })
        matches.set(key, list)
      }
      visits++
      continue
    }
    if (e.type === 'sale' && state.cancelledSales?.includes(e.id)) continue
    if (sync !== 'Synced') pending++
    const payments = paymentTotals(e.payload)
    cash += payments.cash
    other += payments.other
    if (e.type !== 'sale') continue
    sales += e.payload.total
    productive.add(id)
    const skus: string[] = []
    for (const line of e.payload.lines) {
      if (line.freeIssue || !line.qty || !line.price) continue
      gross += line.qty * line.price
      discounted += line.qty * (line.discountAmount || Math.round((line.price * line.discountBps) / 10000))
      skus.push(line.sku)
      units.set(line.sku, (units.get(line.sku) ?? 0) + line.qty)
    }
    if (e.stopId) {
      const id = 'visit-' + e.stopId
      const items = calls.get(id) ?? new Set<string>()
      for (const sku of skus) items.add(sku)
      calls.set(id, items)
    } else candidates.push({ key, time: Date.parse(e.createdAt), skus })
  }
  for (const sale of candidates) {
    const list = matches.get(sale.key)
    if (!list?.length) continue
    const visit = list.reduce((best, row) => {
      const delta = Math.abs(row.time - sale.time) - Math.abs(best.time - sale.time)
      return delta < 0 || (!delta && (row.time > best.time || (row.time === best.time && row.id < best.id)))
        ? row
        : best
    })
    const skus = calls.get(visit.id) ?? new Set<string>()
    for (const sku of sale.skus) skus.add(sku)
    calls.set(visit.id, skus)
  }
  history.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  const skuCount = [...calls.values()].reduce((sum, set) => sum + set.size, 0)
  return {
    sales,
    cash,
    other,
    pending,
    history,
    ...indicators(calls.size, skuCount, visits, productive.size, outlets.size, gross, discounted, units),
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
