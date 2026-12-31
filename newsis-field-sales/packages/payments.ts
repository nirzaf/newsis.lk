import { bottleCredit } from './bottles'
import { z } from 'zod'
import type { Payloads, Customer, Invoice } from './contracts'
import type { Policy } from './policy'

export function paymentBanks(policy: Policy | undefined, method: Method) {
  if (!policy) return []
  if (method !== 'Cheque') return policy.banks
  // Snapshots predating cheque approval cannot authorize additional institutions.
  const approved = policy.chequeBanks ?? ['Bank of Ceylon']
  return policy.banks.filter((name) => approved.includes(name))
}

const amount = z.number().int().positive().max(1_000_000_000)
const name = z.string().trim().min(1).max(140)
const photo = z
  .string()
  .max(2_799_999)
  .regex(/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/)
const transfer = z.strictObject({
  method: z.literal('Bank'),
  amount,
  bankId: name,
  photo,
  referenceNo: z.string().trim().min(1).max(40),
})
const cheque = z.strictObject({
  method: z.literal('Cheque'),
  amount,
  bankId: name,
  photo,
  backPhoto: photo,
  branch: name,
  chequeNo: name,
  chequeDate: z.iso.date(),
})
const paymentLine = z.discriminatedUnion('method', [
  z.strictObject({ method: z.literal('Cash'), amount }),
  transfer,
  cheque,
])
type ActiveLine = z.infer<typeof paymentLine>
// Historical records and reprints retain their original tender.
export type PaymentLine = ActiveLine | { method: 'Card'; amount: number; referenceNo: string }
export type Method = ActiveLine['method']

export function lastChequeDate(collected: string, days = 120) {
  if (!Number.isInteger(days) || days < 0 || days > 120) throw new Error('Refresh cheque settings')
  const date = Date.parse(collected)
  if (!Number.isFinite(date)) throw new Error('Invalid collection date')
  // Calendar boundaries are in Colombo, independent of the handset time zone.
  return new Date(date + 19800000 + days * 86400000).toISOString().slice(0, 10)
}

export function collectable(invoice: Invoice, outstanding: number) {
  return Math.max(0, outstanding - (invoice.pendingCheque ?? 0) - (invoice.pendingBank ?? 0))
}

export function operatingBalance(customer: Customer) {
  return Math.max(0, customer.outstanding - (customer.pendingCheque ?? 0))
}

export function recordPending(customer: Customer, invoice: Invoice, lines: PaymentLine[]) {
  for (const line of lines) {
    if (line.method !== 'Bank' && line.method !== 'Cheque') continue
    const key = line.method === 'Bank' ? 'pendingBank' : 'pendingCheque'
    invoice[key] = (invoice[key] ?? 0) + line.amount
    customer[key] = (customer[key] ?? 0) + line.amount
  }
}

/** Reserve evidence-backed allocations separately from ERP-confirmed balances. */
export function distributePayment(p: Payloads['payment'], customer: Customer) {
  const lines = p.method === 'Split' ? (p.payments ?? []) : [p as PaymentLine]
  const remaining = lines.map((line) => ({ ...line }))
  return {
    apply(invoice: Invoice, amount: number) {
      for (const line of remaining) {
        if (!amount || !line.amount) continue
        const part = Math.min(line.amount, amount)
        if (line.method === 'Cash') {
          // A stale or damaged snapshot must not turn an allocation into
          // negative receivables and unintentionally release offline credit.
          if (!Number.isSafeInteger(customer.outstanding) || part > customer.outstanding)
            throw new Error('Customer balance changed. Sync and check the invoice before collecting.')
          invoice.paid += part
          if (invoice.outstanding != null) invoice.outstanding -= part
          customer.outstanding -= part
        } else recordPending(customer, invoice, [{ ...line, amount: part }])
        line.amount -= part
        amount -= part
      }
    },
    advance() {
      const unallocated = remaining.reduce((total, line) => total + line.amount, 0)
      if (unallocated) customer.pendingAdvance = (customer.pendingAdvance ?? 0) + unallocated
    },
  }
}

export function paymentTotals(p: Payloads['sale'] | Payloads['payment']) {
  const totals = { cash: 'cash' in p ? p.cash : 0, other: 0 }
  if ('method' in p && p.method !== 'Split') {
    totals[p.method === 'Cash' ? 'cash' : 'other'] = p.amount
  } else {
    for (const line of p.payments ?? []) totals[line.method === 'Cash' ? 'cash' : 'other'] += line.amount
  }
  return totals
}

function validateLines(
  value: unknown,
  policy: Policy | undefined,
  sale: boolean,
  collected: string,
  cash = 0,
) {
  if (Array.isArray(value) && value.some((line) => line?.method === 'Card'))
    throw new Error('Card payments are disabled')
  const parsed = z.array(paymentLine).min(1).max(3).safeParse(value)
  if (!parsed.success) throw new Error('Check payment amounts, references and evidence')
  const lines = parsed.data
  const count = lines.length + Number(cash > 0)
  if (count > 1 && !policy?.splitPayments) throw new Error('Split payments need approval')
  if (new Set(lines.map((l) => l.method)).size !== lines.length) throw new Error('Repeated payment method')
  if (JSON.stringify(lines).length > 5_600_000) throw new Error('Retake the photos to reduce upload size')
  for (const line of lines) {
    if (line.method === 'Cash') {
      if (sale || line !== lines[0]) throw new Error('Enter cash first and only once')
      continue
    }
    if (sale && !policy?.checkoutMethods?.includes(line.method))
      throw new Error('Payment method not approved for checkout')
    if (!policy || !paymentBanks(policy, line.method).includes(line.bankId))
      throw new Error('Choose a bank from the master list')
    if (line.method === 'Cheque' && line.chequeDate > lastChequeDate(collected, policy.chequeDays))
      throw new Error('Cheque date exceeds the permitted period')
  }
  return lines.reduce((sum, line) => sum + line.amount, 0)
}

export function validateSalePayments(
  p: Payloads['sale'],
  policy?: Policy,
  collected = new Date().toISOString(),
) {
  const credit = (p.returnCredit?.amount ?? 0) + bottleCredit(p.bottleReturns)
  const pending = p.payments === undefined ? 0 : validateLines(p.payments, policy, true, collected, p.cash)
  if (pending + p.cash + credit > p.total) throw new Error('Payments exceed invoice total')
}

export function validateCollection(
  p: Payloads['payment'],
  policy?: Policy,
  collected = new Date().toISOString(),
) {
  if (p.allocations.length > 100) throw new Error('Allocate up to 100 invoices at once')
  const advance = p.amount - p.allocations.reduce((sum, a) => sum + a.amount, 0)
  if (advance > 0 && policy?.advances === false) throw new Error('Customer advances are disabled')
  if (
    (p.advance !== undefined || (p.method === 'Split' && advance > 0)) &&
    (p.advance !== advance || !Number.isSafeInteger(advance) || advance <= 0)
  )
    throw new Error('Allocate the entire payment or confirm the advance')
  const { customerId: _customer, allocations: _allocations, advance: _advance, payments, ...line } = p
  if (p.method === 'Split') {
    if (
      Object.keys(line).length !== 2 ||
      validateLines(payments, policy, false, collected) !== p.amount ||
      !payments ||
      payments.length < 2
    )
      throw new Error('Split lines must match the collection amount')
  } else {
    if (payments !== undefined) throw new Error('Unexpected payment lines')
    if ((p.method === 'Bank' || p.method === 'Cheque') && !('bankId' in line) && !('referenceNo' in line)) {
      // Pre-master offline events retained their bank label and evidence.
      const { bank, ...legacy } = line
      const schema = p.method === 'Cheque' ? cheque : transfer.omit({ referenceNo: true })
      if (
        p.method === 'Cheque' &&
        p.chequeDate &&
        p.chequeDate > lastChequeDate(collected, policy?.chequeDays)
      )
        throw new Error('Cheque date exceeds the permitted period')
      if (!schema.safeParse({ ...legacy, bankId: bank }).success) throw new Error('Payment evidence required')
    } else validateLines([line], policy, false, collected)
  }
  return paymentTotals(p).cash
}
