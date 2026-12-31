import { z } from 'zod'
import type { BottleReturn, Payloads, State } from './contracts'
import type { Policy } from './policy'

/** Mirrors newsis_field_sales/bottle_rules.py. Integer LKR cents and whole bottles. */
export const MAX_BOTTLE_LINES = 20
export const MAX_BOTTLE_QTY = 100_000
export const MAX_BOTTLE_VALUE = 10_000_000

export type BottleType = NonNullable<Policy['bottleTypes']>[number]

const whole = (max: number, min = 0) => z.number().int().min(min).max(max)

export const bottleReturnSchema = z.strictObject({
  sku: z.string().min(1).max(140),
  qty: whole(MAX_BOTTLE_QTY, 1),
  baseValue: whole(MAX_BOTTLE_VALUE),
  value: whole(MAX_BOTTLE_VALUE),
  reason: z.string().max(140).optional(),
})

export const bottleTransferSchema = z.strictObject({
  lines: z
    .array(z.strictObject({ sku: z.string().min(1).max(140), qty: whole(MAX_BOTTLE_QTY, 1) }))
    .min(1)
    .max(MAX_BOTTLE_LINES),
  remark: z.string().max(500).optional(),
})

export function bottleTypes(policy?: Policy): BottleType[] {
  return policy?.bottleTypes ?? []
}

/** Credit for one row is quantity × the value edited for this transaction. */
export function bottleCredit(rows: BottleReturn[] = []) {
  return rows.reduce((sum, row) => sum + row.qty * row.value, 0)
}

export function bottleSummary(gross: number, rows: BottleReturn[] = []) {
  const credit = bottleCredit(rows)
  return { gross, bottleCredit: credit, net: gross - credit }
}

export function hasOverride(row: BottleReturn) {
  return row.value !== row.baseValue
}

/** Validate the bottle rows of a sale against the downloaded master. Throws a user message. */
export function validateBottleReturns(rows: BottleReturn[] | undefined, policy: Policy | undefined, total: number) {
  if (rows === undefined) return 0
  const types = new Map(bottleTypes(policy).map((t) => [t.sku, t]))
  if (!types.size) throw new Error('Bottle returns are not enabled for this vehicle')
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > MAX_BOTTLE_LINES)
    throw new Error('Enter 1 to 20 bottle sizes')
  const seen = new Set<string>()
  for (const row of rows) {
    if (!bottleReturnSchema.safeParse(row).success) throw new Error('Check bottle quantities and values')
    const type = types.get(row.sku)
    if (!type) throw new Error('Bottle type is not enabled for returns')
    if (seen.has(row.sku)) throw new Error('Enter each bottle size once')
    seen.add(row.sku)
    // The base is what the device displayed. Editing it would hide an override.
    if (row.baseValue !== type.baseValue) throw new Error('Bottle base value changed. Refresh and re-enter.')
  }
  const credit = bottleCredit(rows)
  if (credit > total) throw new Error('Bottle return credit cannot exceed the invoice total')
  return credit
}

/** Empty bottles held in the vehicle: last download plus unsent local returns and transfers. */
export function vehicleBottles(policy?: Policy): Record<string, number> {
  const stock = { ...(policy?.bottleStock ?? {}) }
  for (const type of bottleTypes(policy)) stock[type.sku] ??= 0
  return stock
}

export function applyBottleReturns(policy: Policy, rows: BottleReturn[]): Policy {
  const stock = vehicleBottles(policy)
  for (const row of rows) stock[row.sku] = (stock[row.sku] ?? 0) + row.qty
  return { ...policy, bottleStock: stock }
}

export function applyBottleTransfer(policy: Policy | undefined, p: Payloads['bottle_transfer'], id: string, at: string) {
  if (!bottleTransferSchema.safeParse(p).success) throw new Error('Check the bottle transfer')
  const types = new Set(bottleTypes(policy).map((t) => t.sku))
  if (!policy || !types.size) throw new Error('Bottle returns are not enabled for this vehicle')
  const stock = vehicleBottles(policy)
  const seen = new Set<string>()
  for (const line of p.lines) {
    if (!types.has(line.sku)) throw new Error('Bottle type is not enabled for returns')
    if (seen.has(line.sku)) throw new Error('Enter each bottle size once')
    seen.add(line.sku)
    if ((stock[line.sku] ?? 0) < line.qty) throw new Error('Not enough empty bottles in the vehicle')
    stock[line.sku] -= line.qty
  }
  const pending = { id, at, status: 'Pending' as const, note: '', lines: p.lines.map((l) => ({ sku: l.sku, sent: l.qty, received: 0, shortage: 0, excess: 0 })) }
  return { ...policy, bottleStock: stock, bottleTransfers: [pending, ...(policy.bottleTransfers ?? [])] }
}

/** Transfer status shown to the representative, including work still in the local queue. */
export function transferStatus(
  transfer: NonNullable<Policy['bottleTransfers']>[number],
  queue: { id: string; status: string }[] = [],
) {
  const row = queue.find((q) => q.id === transfer.id)
  if (row && row.status !== 'Synced') return row.status === 'Failed' || row.status === 'Conflict' ? 'Failed' : 'Pending sync'
  switch (transfer.status) {
    case 'Pending':
      return row?.status === 'Synced' ? 'Synced, awaiting storekeeper' : 'Pending sync'
    case 'Pending Acceptance':
      return 'Synced, awaiting storekeeper'
    default:
      return transfer.status
  }
}

export function bottleState(s: State) {
  return { types: bottleTypes(s.policy), stock: vehicleBottles(s.policy), transfers: s.policy?.bottleTransfers ?? [] }
}
