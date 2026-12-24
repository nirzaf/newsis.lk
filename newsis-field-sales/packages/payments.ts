import { z } from 'zod'
import type { Payloads } from './contracts'
import type { Policy } from './policy'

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
// Terminal transaction identifiers only. Never accept a PAN, image or arbitrary slip text.
export const terminalReference = /^(?![0-9]{12}$)(?=.*[A-Za-z0-9])[A-Za-z0-9_-]{1,12}$/
const paymentLine = z.discriminatedUnion('method', [
  z.strictObject({ method: z.literal('Cash'), amount }),
  transfer,
  cheque,
  z.strictObject({ method: z.literal('Card'), amount, referenceNo: z.string().regex(terminalReference) }),
])
export type PaymentLine = z.infer<typeof paymentLine>
export type Method = PaymentLine['method']

export function paymentTotals(p: Payloads['sale'] | Payloads['payment']) {
  const totals = { cash: 'cash' in p ? p.cash : 0, other: 0 }
  if ('method' in p && p.method !== 'Split') {
    totals[p.method === 'Cash' ? 'cash' : 'other'] = p.amount
  } else {
    for (const line of p.payments ?? []) totals[line.method === 'Cash' ? 'cash' : 'other'] += line.amount
  }
  return totals
}

function validateLines(value: unknown, policy: Policy | undefined, sale: boolean, cash = 0) {
  const parsed = z.array(paymentLine).min(1).max(4).safeParse(value)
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
    if (line.method === 'Card') {
      if (!policy?.cardEnabled) throw new Error('Card payments need approval')
    } else if (!policy?.banks.includes(line.bankId)) throw new Error('Choose a bank from the master list')
  }
  return lines.reduce((sum, line) => sum + line.amount, 0)
}

export function validateSalePayments(p: Payloads['sale'], policy?: Policy) {
  if (p.payments === undefined) return
  if (validateLines(p.payments, policy, true, p.cash) + p.cash > p.total)
    throw new Error('Payments exceed invoice total')
}

export function validateCollection(p: Payloads['payment'], policy?: Policy) {
  if (p.allocations.length > 100) throw new Error('Allocate up to 100 invoices at once')
  const { customerId: _customer, allocations: _allocations, payments, ...line } = p
  if (p.method === 'Split') {
    if (
      Object.keys(line).length !== 2 ||
      validateLines(payments, policy, false) !== p.amount ||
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
      if (!schema.safeParse({ ...legacy, bankId: bank }).success) throw new Error('Payment evidence required')
    } else validateLines([line], policy, false)
  }
  return paymentTotals(p).cash
}
