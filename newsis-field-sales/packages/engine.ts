import { z } from 'zod'
import type { Line, State, FieldEvent, Kind, Payloads, Invoice, Bootstrap } from './contracts'
const integer = z.number().int().min(0).max(1_000_000_000)
const qty = integer.positive().max(100000)
const bps = z.number().int().min(0).max(10000)
const line = z.object({
  sku: z.string().min(1),
  price: integer.positive(),
  qty,
  discountBps: bps,
  taxBps: bps,
  batch: z.string().optional(),
})
const uuid = z.string().uuid()
export const bootstrapSchema = z.object({
  user: z.string().min(1),
  salesperson: z.string().min(1),
  route: z.string().min(1),
  warehouse: z.string().min(1),
  products: z.array(
    z.object({
      sku: z.string().min(1),
      name: z.string(),
      unit: z.string(),
      group: z.string(),
      price: integer.positive(),
      stock: integer,
      barcode: z
        .string()
        .nullish()
        .transform((v) => v ?? undefined),
      image: z
        .string()
        .nullish()
        .transform((v) => v ?? undefined),
      taxBps: bps.optional(),
      discountBps: bps.optional(),
      batch: z.string().optional(),
      expiry: z.string().optional(),
    }),
  ),
  customers: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      address: z.string(),
      phone: z.string(),
      latitude: z
        .number()
        .nullish()
        .transform((v) => v ?? undefined),
      longitude: z
        .number()
        .nullish()
        .transform((v) => v ?? undefined),
      creditLimit: integer,
      outstanding: z.number().int(),
    }),
  ),
  invoices: z.array(
    z.object({
      id: z.string(),
      reference: z.string(),
      customerId: z.string(),
      createdAt: z.string(),
      total: integer,
      paid: integer,
      lines: z.array(line),
      returned: z.record(z.string(), integer).optional(),
    }),
  ),
})
export function requireRule(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message)
}
const fraction = (amount: number, rate: number) => Number((BigInt(amount) * BigInt(rate) + 5000n) / 10000n)
export function calculate(lines: Line[]) {
  let subtotal = 0,
    discount = 0,
    tax = 0
  for (const l of lines) {
    const gross = l.price * l.qty
    requireRule(
      Number.isSafeInteger(gross) && bps.safeParse(l.discountBps).success && bps.safeParse(l.taxBps).success,
      'Check price, quantity and rate',
    )
    const d = fraction(gross, l.discountBps)
    subtotal += gross
    discount += d
    tax += fraction(gross - d, l.taxBps)
  }
  const total = subtotal - discount + tax
  requireRule(Number.isSafeInteger(total) && total >= 0, 'Invalid total')
  return { subtotal, discount, tax, total }
}
const evidence = z
  .string()
  .max(2_800_000)
  .regex(/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/)
const gps = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(5000),
  photo: evidence,
})
function lookup<T>(value: T | undefined, message: string): T {
  requireRule(value, message)
  return value
}
export function setup(data: Bootstrap, deviceId: string): State {
  const parsed = bootstrapSchema.parse(data)
  requireRule(
    new Set(parsed.products.map((p) => p.sku)).size === parsed.products.length,
    'Duplicate SKU in allocation',
  )
  return { ...parsed, deviceId, sessionId: null, events: [] }
}
export function newEvent<K extends Kind>(
  s: State,
  type: K,
  input: Payloads[K],
): Extract<FieldEvent, { type: K }> {
  const id = crypto.randomUUID(),
    createdAt = new Date().toISOString(),
    payload = structuredClone(input)
  if (type === 'customer') (payload as Payloads['customer']).id = id
  if (type === 'sale') (payload as Payloads['sale']).reference ||= 'NS-' + id.toUpperCase()
  return {
    id,
    createdAt,
    deviceId: s.deviceId,
    sessionId: type === 'checkin' ? id : s.sessionId || '',
    type,
    payload,
  } as Extract<FieldEvent, { type: K }>
}
// All changes are prepared on a private snapshot, then committed with the same outbox row.
export function apply(s: State, e: FieldEvent): State {
  requireRule(uuid.safeParse(e.id).success && e.deviceId === s.deviceId, 'Wrong device or transaction ID')
  const prior = s.events.find((x) => x.id === e.id)
  if (prior) {
    requireRule(JSON.stringify(prior) === JSON.stringify(e), 'Transaction ID collision')
    return s
  }
  if (e.type === 'checkin')
    requireRule(!s.sessionId && e.sessionId === e.id, 'An active shift already exists')
  else requireRule(s.sessionId && e.sessionId === s.sessionId, 'Check in before recording this transaction')
  const next: State = {
    ...s,
    products: structuredClone(s.products),
    customers: structuredClone(s.customers),
    invoices: structuredClone(s.invoices),
    events: [...s.events, structuredClone(e)],
  }
  const product = (sku: string) =>
    lookup(
      next.products.find((p) => p.sku === sku),
      'Product not allocated',
    )
  const customer = (id: string) =>
    lookup(
      next.customers.find((c) => c.id === id),
      'Customer not assigned',
    )
  const invoice = (id: string) =>
    lookup(
      next.invoices.find((i) => i.id === id),
      'Invoice unavailable',
    )
  switch (e.type) {
    case 'checkin':
    case 'checkout': {
      const p = e.payload
      requireRule(gps.safeParse(p).success, 'Provide a selfie and valid location')
      requireRule(
        Object.keys(p.stock).length === s.products.length &&
          s.products.every((item) => integer.safeParse(p.stock[item.sku]).success),
        'Count every product',
      )
      if (e.type === 'checkin') {
        requireRule(
          s.products.every((item) => p.stock[item.sku] === item.stock),
          'Opening stock mismatch. Contact the warehouse.',
        )
        next.sessionId = e.id
      } else {
        requireRule(integer.safeParse(e.payload.cash).success, 'Check cash declaration')
        next.sessionId = null
      }
      break
    }
    case 'customer': {
      const p = e.payload
      requireRule(
        p.id === e.id &&
          p.name.trim() &&
          p.address.trim() &&
          p.phone.trim() &&
          evidence.safeParse(p.photo).success &&
          p.creditLimit === 0 &&
          p.outstanding === 0,
        'Complete customer details. New customers require cash.',
      )
      requireRule(
        z.number().min(-90).max(90).safeParse(p.latitude).success &&
          z.number().min(-180).max(180).safeParse(p.longitude).success,
        'Pin the customer location',
      )
      const norm = (phone: string) => phone.replace(/\D/g, '').slice(-9)
      requireRule(
        !s.customers.some(
          (c) =>
            norm(c.phone) === norm(p.phone) || c.name.toLowerCase().trim() === p.name.toLowerCase().trim(),
        ),
        'Customer already registered',
      )
      next.customers.push({ ...p })
      break
    }
    case 'visit': {
      const p = e.payload
      customer(p.customerId)
      requireRule(
        gps.safeParse(p).success && Date.parse(p.arrival) <= Date.parse(e.createdAt),
        'Invalid visit evidence or time',
      )
      break
    }
    case 'sale': {
      const { lines, cash, total, reference, customerId } = e.payload
      const c = customer(customerId)
      requireRule(
        lines.length && lines.length <= 250 && new Set(lines.map((l) => l.sku)).size === lines.length,
        'Select each product once',
      )
      requireRule(
        reference.trim() && !s.invoices.some((i) => i.reference === reference),
        'Duplicate or missing invoice reference',
      )
      for (const l of lines) {
        const item = product(l.sku)
        requireRule(
          line.safeParse(l).success &&
            l.price === item.price &&
            l.discountBps <= (item.discountBps ?? 0) &&
            l.taxBps === (item.taxBps ?? 0) &&
            l.batch === item.batch,
          'Check allocated price and units',
        )
        requireRule(
          !item.expiry ||
            item.expiry >= new Date(Date.parse(e.createdAt) + 19800000).toISOString().slice(0, 10),
          'Expired batch',
        )
        requireRule(l.qty <= item.stock, 'Not enough vehicle stock for ' + item.name)
        item.stock -= l.qty
      }
      requireRule(
        integer.safeParse(cash).success &&
          integer.safeParse(total).success &&
          total > 0 &&
          total === calculate(lines).total &&
          cash <= total,
        'Invoice total does not match',
      )
      requireRule(total === cash || c.outstanding + total - cash <= c.creditLimit, 'Credit limit exceeded')
      c.outstanding += total - cash
      next.invoices.push({
        id: e.id,
        customerId,
        reference,
        createdAt: e.createdAt,
        total,
        paid: cash,
        lines: structuredClone(lines),
      })
      next.draft = undefined
      break
    }
    case 'payment': {
      const p = e.payload,
        c = customer(p.customerId)
      requireRule(
        integer.safeParse(p.amount).success &&
          p.amount > 0 &&
          new Set(p.allocations.map((a) => a.invoiceId)).size === p.allocations.length,
        'Invalid payment or repeated invoice',
      )
      if (p.method !== 'Cash') {
        requireRule(
          ['Bank', 'Cheque'].includes(p.method) && evidence.safeParse(p.photo).success,
          'Payment evidence required',
        )
        if (p.method === 'Cheque')
          requireRule(
            p.bank && p.branch && p.chequeNo && p.chequeDate && evidence.safeParse(p.backPhoto).success,
            'Complete cheque details',
          )
      }
      let allocated = 0
      for (const a of p.allocations) {
        const inv = invoice(a.invoiceId)
        requireRule(
          inv.customerId === p.customerId &&
            integer.safeParse(a.amount).success &&
            a.amount > 0 &&
            a.amount <= balance(inv),
          'Check invoice allocation',
        )
        allocated += a.amount
        if (p.method === 'Cash') inv.paid += a.amount
      }
      requireRule(allocated <= p.amount, 'Allocation exceeds payment')
      if (p.method === 'Cash') c.outstanding -= allocated
      break
    }
    case 'return': {
      const p = e.payload,
        inv = invoice(p.invoiceId),
        item = product(p.sku)
      const l = lookup(
        inv.lines.find((x) => x.sku === p.sku),
        'Not sold on this invoice',
      )
      inv.returned ??= {}
      const returned = inv.returned,
        old = returned[p.sku] || 0
      requireRule(
        qty.safeParse(p.qty).success && old + p.qty <= l.qty && p.reason.trim(),
        'Check eligible quantity and reason',
      )
      requireRule(!p.damaged || evidence.safeParse(p.photo).success, 'Photograph damaged goods')
      const due = balance(inv)
      returned[p.sku] = old + p.qty
      customer(inv.customerId).outstanding -= due - balance(inv)
      if (!p.damaged) item.stock += p.qty
      break
    }
  }
  return next
}
export function balance(i: Invoice) {
  const refunds = i.lines.reduce(
    (sum, l) => sum + calculate([{ ...l, qty: i.returned?.[l.sku] ?? 0 }]).total,
    0,
  )
  return Math.max(0, i.total - i.paid - refunds)
}
