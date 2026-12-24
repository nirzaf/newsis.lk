import { policySchema } from './policy'
import { reportSchema } from './reporting'
import { validateCollection, validateSalePayments } from './payments'
import { z } from 'zod'
import type { Line, State, FieldEvent, Kind, Payloads, Invoice, Bootstrap } from './contracts'
const integer = z.number().int().min(0).max(1_000_000_000)
const qty = integer.positive().max(100000)
const bps = z.number().int().min(0).max(10000)
const line = z.object({
  sku: z.string().min(1),
  caseSize: qty.min(2).optional(),
  price: integer,
  qty,
  discountBps: bps,
  discountAmount: integer.optional(),
  freeIssue: z.boolean().optional(),
  itemName: z.string().optional(),
  unit: z.string().optional(),
  taxBps: bps,
  batch: z.string().optional(),
})
const uuid = z.string().uuid()
export const bootstrapSchema = z.object({
  policy: policySchema.optional(),
  report: reportSchema.optional(),
  readOnly: z.boolean().optional(),
  user: z.string().min(1),
  salesperson: z.string().min(1),
  route: z.string().min(1),
  routes: z.array(z.string().min(1)).optional(),
  warehouse: z.string().min(1),
  products: z.array(
    z.object({
      sku: z.string().min(1),
      name: z.string(),
      unit: z.string(),
      group: z.string(),
      price: integer,
      stock: integer,
      caseSize: qty.min(2).optional(),
      customerPrices: z.record(z.string(), integer).optional(),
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
      maxDiscountBps: bps.optional(),
      freeIssueAllowed: z.boolean().optional(),
      catalogOnly: z.boolean().optional(),
      batch: z.string().optional(),
      expiry: z.string().optional(),
    }),
  ),
  customers: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      address: z.string(),
      area: z.string().optional(),
      phone: z.string(),
      email: z.string().optional(),
      mobile: z.string().optional(),
      contactName: z.string().optional(),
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
      dueDate: z.string().optional(),
      total: integer,
      paid: integer,
      outstanding: z.number().int().optional(),
      returnEligible: z.boolean().optional(),
      lines: z.array(
        line.extend({
          qty: z.number().nonnegative(),
          amount: z.number().int().optional(),
        }),
      ),
      returned: z.record(z.string(), z.number().nonnegative()).optional(),
    }),
  ),
})
export function requireRule(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message)
}
const fraction = (amount: number, rate: number) => Number((BigInt(amount) * BigInt(rate) + 5000n) / 10000n)
export function sellingPrice(product: State['products'][number], customerId: string) {
  return product.customerPrices && Object.hasOwn(product.customerPrices, customerId)
    ? product.customerPrices[customerId]
    : product.price
}
export function lineKey(line: Pick<Line, 'sku' | 'freeIssue'>) {
  return line.freeIssue ? 'free:' + line.sku : line.sku
}

// ERP posts a net unit rate. Round before extending so a partial return always
// reverses exactly the amount charged for that piece.
export function unitDiscount(l: Line) {
  const fixed = l.discountAmount ?? 0
  requireRule(
    integer.safeParse(fixed).success &&
      bps.safeParse(l.discountBps).success &&
      !(fixed && l.discountBps) &&
      !(l.freeIssue && (fixed || l.discountBps)),
    'Choose a percentage, a fixed amount or a free issue',
  )
  const amount = fixed || fraction(l.price, l.discountBps)
  requireRule(
    !amount || amount < l.price,
    'Discount must leave a positive price. Use Free issue for free stock.',
  )
  return amount
}

export function calculate(lines: Line[]) {
  let subtotal = 0,
    discount = 0,
    tax = 0
  for (const l of lines) {
    const gross = l.price * l.qty
    requireRule(
      Number.isSafeInteger(gross) &&
        Number.isSafeInteger(l.price) &&
        l.price >= 0 &&
        Number.isSafeInteger(l.qty) &&
        l.qty >= 0 &&
        bps.safeParse(l.taxBps).success,
      'Check price, quantity and rate',
    )
    const d = unitDiscount(l) * l.qty
    if (l.freeIssue) continue
    subtotal += gross
    discount += d
    tax += fraction(gross - d, l.taxBps)
  }
  const total = subtotal - discount + tax
  requireRule([subtotal, discount, tax, total].every(Number.isSafeInteger) && total >= 0, 'Invalid total')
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
  const assigned = new Set(parsed.customers.map((customer) => customer.id))
  requireRule(
    parsed.invoices.every((invoice) => assigned.has(invoice.customerId)),
    'Invoice outside the assigned route',
  )
  for (const shop of parsed.customers) Object.assign(shop, { serverDue: shop.outstanding })
  for (const inv of parsed.invoices) Object.assign(inv, { serverDue: inv.outstanding })
  return { ...parsed, downloadedAt: Date.now(), deviceId, sessionId: null, events: [] }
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
  requireRule(!s.readOnly, 'Posting disabled')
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
  // A new event invalidates any prior draft backup, including a posted copy.
  delete next.recovery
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
      requireRule(
        gps.extend({ photo: evidence.optional() }).safeParse(p).success,
        'Provide a valid GPS location and check any attached selfie',
      )
      requireRule(!('qr' in p), 'Do not save the raw attendance QR')
      const start =
        e.type === 'checkout' && s.events.find((x) => x.type === 'checkin' && x.sessionId === e.sessionId)
      requireRule(!start || Date.parse(start.createdAt) <= Date.parse(e.createdAt), 'Check the tour end time')
      if ('qrProof' in p) {
        requireRule(s.policy?.qr === true, 'Attendance QR is not enabled')
        const scan = z
          .strictObject({
            scannedAt: z.iso.datetime({ precision: 3 }),
            digest: z.string().regex(/^[0-9a-f]{64}$/),
          })
          .safeParse(p.qrProof)
        requireRule(
          scan.success &&
            Date.parse(scan.data.scannedAt) <= Date.parse(e.createdAt) &&
            (!start || Date.parse(start.createdAt) <= Date.parse(scan.data.scannedAt)),
          'Invalid attendance QR evidence',
        )
      }
      requireRule(
        Object.keys(p.stock).length === s.products.length &&
          s.products.every((item) => integer.safeParse(p.stock[item.sku]).success),
        'Count every product',
      )
      if (e.type === 'checkin') {
        requireRule(
          (!s.routes || s.routes.includes(s.route)) &&
            (e.payload.route === s.route || (e.payload.route === undefined && (s.routes?.length ?? 0) <= 1)),
          'Confirm your assigned route before check-in',
        )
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
      const field = z.string().trim().min(1).max(140)
      const registration = z.strictObject({
        id: uuid,
        name: field,
        address: field,
        address2: field.optional(),
        town: field.optional(),
        category: field.optional(),
        channel: field.optional(),
        phone: field.max(30),
        mobile: field.max(30).optional(),
        contactName: field.optional(),
        email: z.email().max(140).optional(),
        creditLimit: z.literal(0),
        outstanding: z.literal(0),
        latitude: z.number(),
        longitude: z.number(),
        photo: evidence,
      })
      requireRule(
        p.id === e.id && registration.safeParse(p).success,
        'Complete customer details. New customers require cash.',
      )
      for (const [key, list] of [
        ['town', s.policy?.towns],
        ['category', s.policy?.categories],
        ['channel', s.policy?.channels],
      ] as const) {
        requireRule(
          list?.length ? list.includes(p[key] ?? '') : p[key] === undefined,
          `Choose a valid outlet ${key} from the downloaded list.`,
        )
      }
      requireRule(
        z.number().min(-90).max(90).safeParse(p.latitude).success &&
          z.number().min(-180).max(180).safeParse(p.longitude).success,
        'Pin the customer location',
      )
      const compact = (number: string) => number.trim().replace(/[ -]/g, '')
      requireRule(
        /^(?:0|(?:\+|00)?94)[1-9]\d{8}$/.test(compact(p.phone)) &&
          (!p.mobile || /^(?:0|(?:\+|00)?94)7\d{8}$/.test(compact(p.mobile))),
        'Enter a Sri Lankan phone number, such as 081 000 0101, and check the optional mobile.',
      )
      const numbers = [p.phone, p.mobile].map((n) => n && compact(n).slice(-9))
      const norm = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase()
      requireRule(
        ![...s.customers, ...s.events.filter((e) => e.type === 'customer').map((e) => e.payload)].some(
          (c) =>
            norm(c.name) === norm(p.name) ||
            (p.email && c.email && norm(c.email) === norm(p.email)) ||
            [c.phone, c.mobile].some((n) => n && numbers.includes(n.replace(/\D/g, '').slice(-9))),
        ),
        'A customer with this name, phone number or email already exists.',
      )
      if (s.policy?.outletApproval) break
      next.customers.push({
        id: p.id,
        name: p.name,
        phone: p.phone,
        mobile: p.mobile,
        email: p.email,
        contactName: p.contactName,
        address: [p.address, p.address2, p.town].filter(Boolean).join(', '),
        area: p.town,
        latitude: p.latitude,
        longitude: p.longitude,
        creditLimit: 0,
        outstanding: 0,
      })
      break
    }
    case 'visit': {
      const p = e.payload
      customer(p.customerId)
      const field = z.string().trim().min(1).max(140)
      const observations = gps
        .extend({
          customerId: field,
          arrival: z.iso.datetime({ offset: true }),
          outcome: z.enum([
            'sale',
            'no_sale',
            'no_stock',
            'closed',
            'collection',
            'return',
            'stock_available',
            'non_usable',
          ]),
          remark: z.string().max(500),
          competitor: z.strictObject({ product: field, stock: integer, price: integer }).optional(),
          survey: z
            .array(z.strictObject({ question: field, answer: field }))
            .min(1)
            .optional(),
          displays: z.array(field).min(1).optional(),
        })
        .strict()
      requireRule(
        observations.safeParse(p).success && Date.parse(p.arrival) <= Date.parse(e.createdAt),
        'Check visit evidence, time and observation fields.',
      )
      if (p.outcome === 'non_usable' || p.outcome === 'stock_available') {
        requireRule(s.policy?.outcomes.includes(p.outcome), 'This outcome is unavailable.')
        requireRule(p.remark.trim(), 'Explain this visit outcome.')
      }
      const questions = p.survey?.map((entry) => entry.question) ?? []
      const displays = p.displays ?? []
      requireRule(
        (!p.competitor || s.policy?.competitor) &&
          questions.every((q) => s.policy?.surveys.includes(q)) &&
          new Set(questions).size === questions.length &&
          displays.every((d) => s.policy?.displays.includes(d)) &&
          new Set(displays).size === displays.length,
        'Use only the current visit questions and merchandising checklist.',
      )
      break
    }
    case 'order':
    case 'sale': {
      const { lines, total, customerId } = e.payload
      const cash = e.type === 'sale' ? e.payload.cash : 0
      const c = customer(customerId)
      requireRule(
        lines.length && lines.length <= 200 && new Set(lines.map(lineKey)).size === lines.length,
        'Use at most one paid and one free row per item',
      )
      if (e.type === 'order') {
        const { special, reason, delivery } = e.payload
        requireRule(total > 0, 'An order needs a paid item')
        requireRule(s.policy?.orders && (!special || s.policy.specialOrders), 'Orders need authorisation')
        requireRule(reason.length <= 500 && (!special || reason.trim()), 'Explain the special order')
        requireRule(
          z.iso.date().safeParse(delivery).success &&
            delivery >= new Date(Date.parse(e.createdAt) + 19800000).toISOString().slice(0, 10),
          'Check the delivery date',
        )
      } else {
        const { reference } = e.payload
        requireRule(
          reference.trim() && !s.invoices.some((i) => i.reference === reference),
          'Duplicate or missing invoice reference',
        )
      }
      for (const l of lines) {
        const item = product(l.sku)
        requireRule(
          line.safeParse(l).success &&
            (l.caseSize === undefined || l.caseSize === item.caseSize) &&
            l.amount === undefined &&
            !item.catalogOnly &&
            l.price > 0 &&
            l.price === sellingPrice(item, customerId) &&
            (!l.freeIssue || item.freeIssueAllowed === true) &&
            l.discountBps <= (item.maxDiscountBps ?? 0) &&
            (l.discountAmount ?? 0) * 10000 <= (item.maxDiscountBps ?? 0) * l.price &&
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
          (total > 0 || lines.every((l) => l.freeIssue)) &&
          total === calculate(lines).total &&
          cash <= total,
        'Invoice total does not match',
      )
      requireRule(total === cash || c.outstanding + total - cash <= c.creditLimit, 'Credit limit exceeded')
      next.draft = undefined
      if (e.type === 'order') {
        // Stock validation used the private clone. A request never moves stock or receivables.
        next.products = s.products
        break
      }
      validateSalePayments(e.payload, s.policy)
      c.outstanding += total - cash
      next.invoices.push({
        id: e.id,
        customerId,
        reference: e.payload.reference,
        createdAt: e.createdAt,
        total,
        paid: cash,
        lines: structuredClone(lines),
      })
      break
    }
    case 'payment': {
      const p = e.payload,
        c = customer(p.customerId)
      requireRule(
        integer.safeParse(p.amount).success &&
          p.amount > 0 &&
          Array.isArray(p.allocations) &&
          p.allocations.every((a) => a && typeof a.invoiceId === 'string' && Object.keys(a).length === 2) &&
          new Set(p.allocations.map((a) => a.invoiceId)).size === p.allocations.length,
        'Invalid payment or repeated invoice',
      )
      let remainingCash = validateCollection(p, s.policy)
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
        // Split collections allocate cash first, in the displayed invoice order.
        const applied = Math.min(remainingCash, a.amount)
        inv.paid += applied
        if (inv.outstanding != null) inv.outstanding -= applied
        c.outstanding -= applied
        remainingCash -= applied
      }
      requireRule(allocated <= p.amount, 'Allocation exceeds payment')
      requireRule(p.method !== 'Split' || allocated === p.amount, 'Allocate the entire split payment')
      break
    }
    case 'return': {
      const p = e.payload,
        inv = invoice(p.invoiceId),
        item = product(p.sku)
      const originals = inv.lines.filter((x) => x.sku === p.sku && !!x.freeIssue === !!p.freeIssue)
      const l = lookup(originals[0], 'Not sold on this invoice')
      requireRule(
        inv.returnEligible !== false &&
          originals.length === 1 &&
          !item.catalogOnly &&
          Number.isSafeInteger(l.qty) &&
          (!l.unit || l.unit === item.unit),
        'This return requires ERPNext review',
      )
      inv.returned ??= {}
      const key = lineKey(l)
      const returned = inv.returned,
        old = Object.hasOwn(returned, key) ? returned[key] : 0
      requireRule(
        qty.safeParse(p.qty).success && Number.isSafeInteger(old) && old + p.qty <= l.qty && p.reason.trim(),
        'Check eligible quantity and reason',
      )
      requireRule(!p.damaged || evidence.safeParse(p.photo).success, 'Photograph damaged goods')
      const due = balance(inv)
      returned[key] = old + p.qty
      if (inv.outstanding != null) {
        inv.outstanding = Math.max(0, due - calculate([{ ...l, qty: p.qty }]).total)
      }
      customer(inv.customerId).outstanding -= due - balance(inv)
      if (!p.damaged) item.stock += p.qty
      break
    }
  }
  return next
}
export function balance(i: Invoice) {
  // The server balance already includes all earlier ERP credit notes.
  if (i.outstanding != null) return Math.max(0, i.outstanding)
  const refunds = i.lines.reduce(
    (sum, l) => sum + calculate([{ ...l, qty: i.returned?.[lineKey(l)] ?? 0 }]).total,
    0,
  )
  return Math.max(0, i.total - i.paid - refunds)
}
