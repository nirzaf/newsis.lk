import { stopId } from './visits'
import { validLocation } from './locations'
import { duplicateOutlet, nextStop, outletPhone, validBr, validNic } from './outlets'
import { policySchema } from './policy'
import { applyBottleReturns, applyBottleTransfer, validateBottleReturns } from './bottles'
import { businessDay, creditCheck, grant, invoiceCreditBlock, needsDiscount } from './sale-rules'
import { reportSchema } from './reporting'
import {
  collectable,
  distributePayment,
  recordPending,
  validateCollection,
  validateSalePayments,
} from './payments'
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
const occurred = z.iso.datetime({ offset: true })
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
      stock: z.number().int().min(-1_000_000_000).max(1_000_000_000),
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
      freeLimit: integer.optional(),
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
      creditApproved: z.boolean().optional(),
      overdue: z.boolean().optional(),
      saleReviews: z
        .array(
          z.object({
            id: uuid,
            kind: z.enum(['discount', 'overdue', 'special_order', 'cancel_invoice', 'cancel_order', 'order']),
            status: z.string(),
            resolution: z.string().optional(),
            reference: z.string().optional(),
            lines: z.array(line).optional(),
            docstatus: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
            orderDate: z.iso.date().optional(),
            delivered: bps.optional(),
            billed: bps.optional(),
            delivery: z.string().optional(),
            consumed: z.boolean().optional(),
          }),
        )
        .optional(),
      bouncedCheque: z.boolean().optional(),
      pendingCheque: z.number().int().nonnegative().optional(),
      pendingBank: z.number().int().nonnegative().optional(),
      advanceBalance: z.number().int().nonnegative().optional(),
      pendingAdvance: z.number().int().nonnegative().optional(),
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
      pendingCheque: z.number().int().nonnegative().optional(),
      pendingBank: z.number().int().nonnegative().optional(),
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
  const result = bootstrapSchema.safeParse(data)
  requireRule(result.success, 'Route data is incomplete. Reconnect and refresh before continuing.')
  const parsed = result.data
  requireRule(
    new Set(parsed.products.map((p) => p.sku)).size === parsed.products.length,
    'Duplicate SKU in allocation',
  )
  const assigned = new Set(parsed.customers.map((customer) => customer.id))
  requireRule(!assigned.has('') && assigned.size === parsed.customers.length, 'Missing or duplicate customer ID')
  const bills = new Set(parsed.invoices.map((invoice) => invoice.id))
  requireRule(!bills.has('') && bills.size === parsed.invoices.length, 'Missing or duplicate invoice ID')
  const credits = parsed.policy?.returnCredits ?? []
  requireRule(new Set(credits.map((r) => r.note)).size === credits.length &&
    credits.every((r) => r.note.trim() && assigned.has(r.customerId)), 'Check credit note references and customers')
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
  // Do this only for new work. Replaying an existing event must never depend on
  // the current device clock or today's shift.
  if (s.sessionId) {
    const opening = s.events.findLast(x => x.type === 'checkin' && x.sessionId === s.sessionId)
    requireRule(!opening || Date.parse(opening.createdAt) <= Date.parse(createdAt),
      'Transaction time precedes check-in. Check your device clock.')
  }
  if (type === 'customer') (payload as Payloads['customer']).id = id
  if (type === 'sale') (payload as Payloads['sale']).reference ||= 'NS-' + id.toUpperCase()
  if (type === 'sale' || type === 'order') {
    const p = payload as Payloads['sale' | 'order']
    const shop = s.customers.find((c) => c.id === p.customerId)
    p.offline = s.online === false
    if (shop && !('review' in p && p.review)) {
      const discount = grant(shop, p.lines, 'discount')
      if (discount && !('special' in p && p.special)) p.discountApproval = discount
    }
  }
  const buyer =
    (type === 'sale' || type === 'payment') &&
    'customerId' in payload &&
    s.customers.find((c) => c.id === payload.customerId)
  return {
    stopId: stopId(s, type, payload, id, createdAt),
    ...(buyer ? { previousBalance: Math.max(0, buyer.outstanding - (buyer.pendingCheque ?? 0)) } : {}),
    id,
    createdAt,
    deviceId: s.deviceId,
    route: s.route,
    sessionId: type === 'checkin' ? id : s.sessionId || '',
    type,
    payload,
  } as Extract<FieldEvent, { type: K }>
}
// ERP backup serialises object keys in sorted order. Preserve array order, including
// invoice allocations, and compare only on the duplicate path.
function canonicalEvent(event: FieldEvent) {
  return JSON.stringify(event, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
      : value,
  )
}

// All changes are prepared on a private snapshot, then committed with the same outbox row.
export function apply(s: State, e: FieldEvent): State {
  requireRule(uuid.safeParse(e.id).success && e.deviceId === s.deviceId, 'Wrong device or transaction ID')
  const prior = s.events.find((x) => x.id === e.id)
  if (prior) {
    requireRule(canonicalEvent(prior) === canonicalEvent(e), 'Transaction ID collision')
    return s
  }
  requireRule(e.route === undefined || e.route === s.route, 'Wrong route for this transaction')
  requireRule(!s.readOnly, 'Posting disabled')
  requireRule(!('pendingRecovery' in s && s.pendingRecovery), 'Sync the recovered queue before recording new work.')
  requireRule(occurred.safeParse(e.createdAt).success, 'Check the transaction time and device clock.')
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
    case 'load': {
      const { source, destination, lines } = e.payload
      const depot = s.policy?.depot
      requireRule(s.policy && depot && source === depot.source && destination === s.warehouse && source !== destination,
        'Use the assigned vehicle and depot')
      requireRule(Array.isArray(lines) && lines.length > 0 && lines.length <= 200 &&
        new Set(lines.map((l) => l.sku)).size === lines.length, 'Select 1–200 distinct items')
      const available = { ...depot.available }
      for (const line of lines) {
        const item = product(line.sku)
        requireRule(!item.catalogOnly && !item.batch && qty.safeParse(line.qty).success, 'Check load quantity and item')
        requireRule(Object.hasOwn(available, line.sku) && available[line.sku] >= line.qty,
          'Insufficient depot stock for ' + item.name)
        available[line.sku] -= line.qty
      }
      next.policy = { ...s.policy, depot: { ...depot, available } }
      break
    }
    case 'transfer': {
      const p = e.payload
      const item = product(p.sku)
      requireRule(
        s.policy?.vehicles?.includes(p.destination) && p.destination !== s.warehouse,
        'Select another assigned vehicle',
      )
      requireRule(
        !item.catalogOnly && !item.batch && qty.safeParse(p.qty).success && item.stock >= p.qty,
        'Insufficient transferable stock',
      )
      requireRule(
        z.string().trim().min(1).max(400).safeParse(p.reason).success,
        'Give the reason for transfer',
      )
      break
    }
    case 'bottle_transfer': {
      next.policy = applyBottleTransfer(s.policy, e.payload, e.id, e.createdAt)
      break
    }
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
        (e.type === 'checkout' && Object.keys(p.stock).length === 0) ||
          (Object.keys(p.stock).length === s.products.length &&
            s.products.every((item) => integer.safeParse(p.stock[item.sku]).success)),
        'Count every product',
      )
      if (e.type === 'checkin') {
        requireRule(
          (!s.routes || s.routes.includes(s.route)) &&
            (e.payload.route === s.route || (e.payload.route === undefined && (s.routes?.length ?? 0) <= 1)),
          'Confirm your assigned route before check-in',
        )
        // Compare submitted counts to ERP under warehouse lock. Only approval can adjust stock.
        if (s.policy?.version !== undefined) requireRule(!!p.photo, 'Take a selfie before duty')
        next.sessionId = e.id
      } else {
        if (s.policy?.version !== undefined) requireRule(!!p.photo, 'Take a selfie before checkout')
        requireRule(integer.safeParse(e.payload.cash).success, 'Check cash declaration')
        next.sessionId = null
      }
      break
    }
    case 'customer': {
      const p = e.payload
      const field = z.string().trim().min(1).max(140)
      if ('request' in p) {
        const changes = z.strictObject({
          name: field.optional(),
          contactName: field.optional(),
          address: field.optional(),
          district: field.optional(),
          town: field.optional(),
          phone: field.refine((value) => outletPhone.test(value.replace(/[ -]/g, ''))).optional(),
          mobile: field
            .refine((value) => /^(?:0|(?:\+|00)?94)7\d{8}$/.test(value.replace(/[ -]/g, '')))
            .optional(),
          email: z.email().max(140).optional(),
        })
        requireRule(
          p.id === e.id &&
            z
              .strictObject({
                id: uuid,
                request: z.enum(['customer_change', 'shared_customer', 'out_of_route', 'route_change']),
                target: field,
                reason: z.string().trim().min(1).max(500),
                changes: changes.optional(),
              })
              .safeParse(p).success,
          'Check your request and give a reason.',
        )
        if (p.request === 'customer_change') {
          customer(p.target)
          if (p.changes?.district !== undefined || p.changes?.town !== undefined) {
            requireRule(
              p.changes.address && validLocation(p.changes.district, p.changes.town, s.policy?.towns),
              'Choose the district and city for this address.',
            )
          }
          requireRule(p.changes && Object.values(p.changes).some(Boolean), 'Add a change for review.')
        } else {
          requireRule(!p.changes, 'Customer changes require a separate request.')
          if (p.request === 'route_change') {
            requireRule(
              s.routes?.includes(p.target) && s.route !== p.target,
              'Choose a different assigned route.',
            )
            requireRule(!s.draft, 'Finish your draft before changing routes.')
          } else {
            requireRule(
              !s.customers.some((c) => c.id === p.target),
              'This customer is already on your route.',
            )
          }
        }
        break
      }
      const registration = z.strictObject({
        id: uuid,
        name: field,
        address: field,
        address2: field.optional(),
        district: field.optional(),
        town: field.optional(),
        category: field.optional(),
        channel: field.optional(),
        phone: field.max(30),
        mobile: field.max(30).optional(),
        contactName: field,
        accuracy: z.number().min(0).max(10000).optional(),
        nic: field.refine(validNic).optional(),
        brNumber: field.refine(validBr).optional(),
        duplicateReason: z.string().trim().min(1).max(500).optional(),
        email: z.email().max(140).optional(),
        creditLimit: z.literal(0),
        outstanding: z.literal(0),
        latitude: z.number(),
        longitude: z.number(),
        photo: evidence,
      })
      requireRule(
        p.id === e.id && registration.safeParse(p).success,
        'Check the owner, phone, optional IDs and shop details. New customers require cash.',
      )
      for (const [key, list] of [
        ['town', s.policy?.towns],
        ['category', s.policy?.categories],
        ['channel', s.policy?.channels],
      ] as const) {
        if (key === 'town' && p.district !== undefined) {
          requireRule(validLocation(p.district, p.town, list), 'Choose a city in the selected district.')
          continue
        }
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
      requireRule(
        s.policy?.identification !== false || !(p.nic || p.brNumber),
        'Identification collection is disabled.',
      )
      const duplicate = duplicateOutlet(s, p)
      requireRule(
        !duplicate || (s.policy?.duplicateApproval !== false && p.duplicateReason),
        'A customer with these details already exists. Request management approval.',
      )
      if (s.policy?.outletApproval || duplicate || p.duplicateReason) break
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
      if (!s.customers.some((shop) => shop.id === p.customerId)) {
        requireRule(
          s.policy?.approvedVisits?.includes(p.customerId) &&
            !s.events.some(
              (event) =>
                event.type === 'visit' &&
                event.sessionId === e.sessionId &&
                event.payload.customerId === p.customerId,
            ),
          'Ask a supervisor to approve this out-of-route visit.',
        )
      } else {
        const expected = nextStop(s)
        requireRule(
          !expected || expected.id === p.customerId || p.sequenceReason?.trim() ||
            (e.stopId && e.stopId === stopId(s, 'visit', p, e.id, e.createdAt)),
          'Explain why you changed the visit sequence.',
        )
      }
      const field = z.string().trim().min(1).max(140)
      const observations = gps.partial()
        .extend({
          customerId: field,
          sequenceReason: z.string().trim().min(1).max(500).optional(),
          photo: evidence.optional(),
          followUp: z.iso.date().optional(),
          reasonCode: z.enum(['competitor_stock', 'owner_away', 'no_demand', 'debt', 'other']).optional(),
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
          competitor: z
            .strictObject({ brand: field, promotion: field, product: field, stock: integer, price: integer })
            .optional(),
          survey: z
            .array(z.strictObject({ question: field, answer: field }))
            .min(1)
            .optional(),
          displays: z.array(field).min(1).optional(),
        })
        .strict()
      requireRule(
        observations.safeParse(p).success &&
          ([p.latitude, p.longitude, p.accuracy].every(v => v === undefined) ||
            [p.latitude, p.longitude, p.accuracy].every(Number.isFinite)) && Date.parse(p.arrival) <= Date.parse(e.createdAt),
        'Check visit evidence, time and observation fields.',
      )
      if (p.outcome === 'non_usable' || p.outcome === 'stock_available') {
        requireRule(s.policy?.outcomes.includes(p.outcome), 'This outcome is unavailable.')
      }
      requireRule(!p.reasonCode || p.outcome === 'no_sale', 'Choose one visit reason.')
      if (p.competitor || (p.outcome === 'no_sale' && ['debt', 'no_demand'].includes(p.reasonCode ?? '')))
        requireRule(p.remark.trim(), 'Explain this visit outcome.')
      requireRule(!p.competitor || p.photo, 'Photograph the competitor product.')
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
      const review = e.type === 'order' ? e.payload.review : undefined
      if (e.type === 'order')
        requireRule(e.payload.special === false, 'This order type is retired. Contact your supervisor.')
      const day = businessDay(e.createdAt)
      if (e.type === 'order' && review) {
        requireRule(
          ['cancel_invoice', 'cancel_order', 'discount', 'overdue'].includes(review) &&
            e.payload.reason.trim() &&
            e.payload.reason.length <= 500,
          'Explain your approval request',
        )
        if (review === 'cancel_invoice' || review === 'cancel_order') {
          requireRule(
            uuid.safeParse(e.payload.targetId).success && lines.length === 0 && total === 0,
            'Choose your original transaction',
          )
          break
        }
      }
      requireRule(
        lines.length && lines.length <= 200 && new Set(lines.map(lineKey)).size === lines.length,
        'Use at most one paid and one free row per item',
      )
      if (e.type === 'order') {
        const { reason, delivery } = e.payload
        requireRule(total > 0, 'A Pre Order needs a paid item')
        requireRule(review || s.policy?.orders, 'Pre Orders need authorisation')
        requireRule(reason.length <= 500, 'Keep notes within 500 characters')
        requireRule(
          z.iso.date().safeParse(delivery).success && (review || delivery >= day),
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
            (l.unit === undefined || l.unit === item.unit) &&
            l.amount === undefined &&
            !item.catalogOnly &&
            l.price > 0 &&
            l.price === sellingPrice(item, customerId) &&
            (!l.freeIssue || (item.freeIssueAllowed === true && l.qty <= (item.freeLimit ?? 100000))) &&
            l.taxBps === (item.taxBps ?? 0) &&
            l.batch === item.batch,
          'Check allocated price and units',
        )
        requireRule(
          !item.expiry ||
            item.expiry >= new Date(Date.parse(e.createdAt) + 19800000).toISOString().slice(0, 10),
          'Expired batch',
        )
        if (needsDiscount(l, item) && !review)
          requireRule(
            e.payload.discountApproval && e.payload.discountApproval === grant(c, lines, 'discount'),
            'Discount exceeds the item limit. Edit the discount before continuing.',
          )
        requireRule(
          l.qty <= item.stock || (e.type === 'order' && review),
          e.type === 'order'
            ? 'Not enough stock for ' + item.name + '. Reduce the Pre Order quantity.'
            : 'Not enough vehicle stock for ' + item.name,
        )
        item.stock -= l.qty
      }
      requireRule(
        integer.safeParse(cash).success &&
          integer.safeParse(total).success &&
          (total > 0 || lines.every((l) => l.freeIssue)) &&
          total === calculate(lines).total &&
          cash <= total,
        e.type === 'order' ? 'Order total does not match' : 'Invoice total does not match',
      )
      if (review) {
        next.products = s.products
        // The event already contains the basket. Holding an active draft prevents a decision refresh.
        next.draft = undefined
        break
      }
      const note = e.type === 'sale' ? e.payload.returnCredit : undefined
      const offset = note?.amount ?? 0
      const tender =
        e.type === 'sale' ? (e.payload.payments?.reduce((sum, line) => sum + line.amount, 0) ?? 0) : 0
      if (e.type === 'sale' && note !== undefined) {
        const available = s.policy?.returnCredits?.find(
          (r) => r.note === note?.note && r.customerId === customerId,
        )
        requireRule(
          available &&
            integer.positive().safeParse(offset).success &&
            offset <= available.amount &&
            offset + cash + tender <= total,
          'Check approved credit note and payment amounts',
        )
        next.policy = structuredClone(s.policy)
        const reserved = next.policy?.returnCredits?.find(
          (r) => r.note === note.note && r.customerId === customerId,
        )
        if (reserved) {
          reserved.amount -= offset
          if (!reserved.amount && next.policy)
            next.policy.returnCredits = next.policy.returnCredits?.filter((r) => r !== reserved)
        }
      }
      const bottles = e.type === 'sale' ? e.payload.bottleReturns : undefined
      let bottleCredit = 0
      if (bottles !== undefined) {
        bottleCredit = validateBottleReturns(bottles, s.policy, total)
        requireRule(offset + cash + tender + bottleCredit <= total, 'Payments and bottle credit exceed invoice total')
      }
      const owing = total - cash - offset - bottleCredit
      if (e.type === 'sale') {
        validateSalePayments(e.payload, s.policy, e.createdAt)
        // Evidence covers tender at checkout but remains outstanding until confirmed.
        const restriction = invoiceCreditBlock(s.policy, owing - tender)
        requireRule(!restriction, restriction)
      }
      const blocked = creditCheck(e.payload.offline ? { ...s, online: false } : s, c, owing)
      requireRule(!blocked, blocked)
      for (const [kind, id] of [
        ['discount', e.payload.discountApproval],
        ['overdue', e.payload.creditApproval],
      ] as const) {
        if (!id) continue
        requireRule(id === grant(c, lines, kind), 'Approval does not cover this transaction')
        const item = c.saleReviews?.find((r) => r.id === id)
        if (item) item.consumed = true
      }
      next.draft = undefined
      if (e.type === 'order') {
        // Stock validation used the private clone. A request never moves stock or receivables.
        next.products = s.products
        break
      }
      c.outstanding += owing
      next.invoices.push({
        id: e.id,
        customerId,
        reference: e.payload.reference,
        createdAt: e.createdAt,
        dueDate: businessDay(e.createdAt, s.policy?.creditDays ?? 30),
        total,
        paid: cash + offset + bottleCredit,
        ...(bottles ? { bottleCredit } : {}),
        lines: structuredClone(lines),
      })
      // Collected empties join the vehicle's bottle balance once, with the invoice.
      const bottlePolicy = next.policy ?? s.policy
      if (bottles && bottlePolicy) next.policy = applyBottleReturns(bottlePolicy, bottles)
      if (e.payload.payments) recordPending(c, next.invoices[next.invoices.length - 1], e.payload.payments)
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
      validateCollection(p, s.policy, e.createdAt)
      const distribution = distributePayment(p, c)
      let allocated = 0
      for (const a of p.allocations) {
        const inv = invoice(a.invoiceId)
        requireRule(
          inv.customerId === p.customerId &&
            integer.safeParse(a.amount).success &&
            a.amount > 0 &&
            a.amount <= collectable(inv, balance(inv)),
          'Check invoice allocation',
        )
        allocated += a.amount
        distribution.apply(inv, a.amount)
      }
      requireRule(allocated <= p.amount, 'Allocation exceeds payment')
      distribution.advance()
      break
    }
    case 'return': {
      const p = e.payload
      const category = p.category ?? (p.damaged ? 'Damage' : 'Other')
      const condition = p.condition ?? (p.damaged ? 'Damaged' : 'Good')
      const resolution = p.resolution ?? 'credit'
      requireRule(
        typeof p.invoiceId === 'string' &&
          typeof p.damaged === 'boolean' &&
          (p.freeIssue === undefined || typeof p.freeIssue === 'boolean') &&
          ['Damage', 'Expiry', 'Incorrect item', 'Excess supply', 'Manufacturing defect', 'Other',
            'Leaking / packaging defect', 'Near expiry', 'Customer complaint / quality issue', 'Unsold stock'].includes(
            category,
          ) &&
          ['Good', 'Damaged', 'Expired'].includes(condition) &&
          p.damaged === (condition !== 'Good') &&
          (category !== 'Unsold stock' || s.policy?.allowUnsoldReturns === true) &&
          (!['Leaking / packaging defect', 'Near expiry', 'Customer complaint / quality issue'].includes(category) || p.damaged) &&
          (p.warehouse === undefined || (!!p.category && !!p.warehouse &&
            (p.warehouse === s.policy?.returnWarehouses?.[condition] ||
              (condition === 'Good' && p.warehouse === s.policy?.returnWarehouses?.Damaged)))) &&
          (category !== 'Damage' || condition === 'Damaged') &&
          (category !== 'Expiry' || condition === 'Expired'),
        'Check return reason and condition',
      )
      requireRule(
        z.string().trim().min(1).max(500).safeParse(p.reason).success &&
          (category !== 'Other' || p.reason.trim().toLowerCase() !== 'other'),
        'Check eligible quantity and reason',
      )
      requireRule(
        p.photo === undefined || evidence.safeParse(p.photo).success,
        'Photograph must be a valid JPEG',
      )
      const inv = p.invoiceId ? invoice(p.invoiceId) : undefined
      const shop = customer(inv?.customerId ?? p.customerId ?? '')
      requireRule(!p.customerId || p.customerId === shop.id, 'Check the invoice customer')
      requireRule(
        resolution === 'credit' ||
          (resolution === 'replacement' && s.policy?.allowReplacements !== false) ||
          (resolution === 'refund' &&
            s.policy?.allowReturnRefunds !== false &&
            !p.freeIssue &&
            (!inv || (inv.outstanding ?? balance(inv)) === 0)),
        'Check the selected return settlement. Refunds require a paid invoice.',
      )
      // Approval reserves pieces only. It never changes ERP balances or vehicle stock on the device.
      const pending =
        s.policy?.pendingReturns ??
        s.events.flatMap((entry) =>
          entry.type === 'return' && entry.sessionId === e.sessionId
            ? [entry.payload, ...(entry.payload.additionalItems ?? [])].map((part) => ({
                id: entry.id, invoiceId: entry.payload.invoiceId, sku: part.sku,
                customerId: entry.payload.customerId ??
                  s.invoices.find((i) => i.id === entry.payload.invoiceId)?.customerId ?? '',
                freeIssue: !!part.freeIssue, qty: part.qty,
              }))
            : [],
        )
      const extra = p.additionalItems ?? []
      requireRule(Array.isArray(extra) && extra.length <= 19 &&
        (!extra.length || (inv && resolution === 'credit' && p.category && p.warehouse)), 'Use a linked credit note')
      const seen = new Set<string>()
      const reservations = [p, ...extra].map((part) => {
        requireRule(part && qty.safeParse(part.qty).success &&
          (part.freeIssue === undefined || typeof part.freeIssue === 'boolean'), 'Check eligible quantity')
        requireRule(!seen.has(lineKey(part)), 'Duplicate return line')
        seen.add(lineKey(part))
        const item = product(part.sku)
        requireRule(
          !item.catalogOnly && ['pcs', 'nos'].includes(item.unit.toLowerCase()),
          'This return requires ERPNext review',
        )
        const reserved = pending.reduce(
          (n, r) =>
            r.invoiceId === p.invoiceId &&
            r.customerId === shop.id &&
            r.sku === part.sku &&
            r.freeIssue === !!part.freeIssue
              ? n + r.qty
              : n,
          0,
        )
        if (inv) {
          const originals = inv.lines.filter((x) => x.sku === part.sku && !!x.freeIssue === !!part.freeIssue)
          const l = lookup(originals[0], 'Not sold on this invoice')
          requireRule(
            inv.returnEligible !== false &&
              originals.length === 1 &&
              Number.isSafeInteger(l.qty) &&
              (!l.unit || l.unit === item.unit) &&
              (l.freeIssue || l.price > 0),
            'This return requires ERPNext review',
          )
          const old = inv.returned?.[lineKey(l)] ?? 0
          requireRule(Number.isSafeInteger(old) && old + reserved + part.qty <= l.qty, 'Check eligible quantity')
        } else {
          requireRule(
            s.policy?.allowUnlinkedReturns !== false &&
              !part.freeIssue &&
              integer.safeParse(sellingPrice(item, shop.id) * part.qty).success &&
              sellingPrice(item, shop.id) > 0,
            'Select a priced product or use the original invoice',
          )
          requireRule(!reserved, 'This item is already awaiting management approval')
        }
        return { id: e.id, invoiceId: p.invoiceId, customerId: shop.id,
          sku: part.sku, freeIssue: !!part.freeIssue, qty: part.qty }
      })
      if (s.policy) next.policy = { ...s.policy, pendingReturns: [...pending, ...reservations] }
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
