import type { Customer, Line, Product, State } from './contracts'

export interface SaleReview {
  id: string
  kind: 'discount' | 'overdue' | 'special_order' | 'cancel_invoice' | 'cancel_order' | 'order'
  status: string
  resolution?: string
  reference?: string
  lines?: Line[]
  docstatus?: 0 | 1 | 2
  orderDate?: string
  delivered?: number
  billed?: number
  delivery?: string
  consumed?: boolean
}

export function businessDay(time: string | number = Date.now(), days = 0) {
  const stamp = typeof time === 'string' ? Date.parse(time) : time
  return new Date(stamp + 19_800_000 + 86_400_000 * days).toISOString().slice(0, 10)
}

export function needsDiscount(line: Line, item: Product) {
  const cap = item.maxDiscountBps ?? 0
  return line.discountBps > cap || (line.discountAmount ?? 0) * 10000 > line.price * cap
}

export function stockLimit(product: Product, other: number, negative: boolean, free = false) {
  const available = negative && !product.batch ? 100000 : Math.max(0, product.stock - other)
  return Math.min(100000, available, free ? (product.freeLimit ?? 100000) : 100000)
}

// A grant covers one exact basket. Price, quantity or promotion edits require a fresh decision.
export function matchesQuote(quote: Line[] | undefined, lines: Line[]) {
  return (
    quote?.length === lines.length &&
    quote.every((q, i) => {
      const l = lines[i]
      return (
        q.sku === l.sku &&
        q.qty === l.qty &&
        q.price === l.price &&
        q.taxBps === l.taxBps &&
        q.caseSize === l.caseSize &&
        q.batch === l.batch &&
        !!q.freeIssue === !!l.freeIssue &&
        q.discountBps === l.discountBps &&
        (q.discountAmount ?? 0) === (l.discountAmount ?? 0)
      )
    })
  )
}

export function grant(customer: Customer, lines: Line[], kind: 'discount' | 'overdue') {
  return customer.saleReviews?.find(
    (r) => r.kind === kind && r.status === 'Approved' && !r.consumed && matchesQuote(r.lines, lines),
  )?.id
}

export function overdue(s: State, customer: Customer, today = businessDay()) {
  return (
    customer.overdue ||
    s.invoices.some(
      (i) =>
        i.customerId === customer.id &&
        i.dueDate &&
        i.dueDate < today &&
        (i.serverDue ?? i.outstanding ?? i.total - i.paid) > 0,
    )
  )
}

export function invoiceCreditBlock(policy: State['policy'], unpaid: number) {
  return policy?.creditSales === false && unpaid > 0
    ? 'Credit sales are disabled. Pay the invoice in full.'
    : ''
}

export function creditCheck(
  s: State,
  customer: Customer,
  lines: Line[],
  amount: number,
  today = businessDay(),
) {
  if (amount <= 0) return ''
  if (!(customer.creditApproved ?? customer.creditLimit > 0))
    return 'Credit needs an approved credit limit. Use cash.'
  if (customer.bouncedCheque) return 'Credit on hold after a bounced cheque. Contact finance or pay cash.'
  if (overdue(s, customer, today) && !grant(customer, lines, 'overdue'))
    return 'Overdue invoices. Request approval or pay cash.'
  if (s.online === false) {
    const max = s.policy?.offlineCreditLimit ?? 0
    if (amount > max || customer.outstanding + amount > customer.creditLimit)
      return 'Credit exceeds the offline allowance. Connect or pay cash.'
  }
  return ''
}

export function shortages(products: Product[], lines: Line[]) {
  const quantities = new Map<string, number>()
  for (const line of lines) quantities.set(line.sku, (quantities.get(line.sku) ?? 0) + line.qty)
  return products.flatMap(({ sku, name, stock, unit }) => {
    const qty = quantities.get(sku) ?? 0
    return qty > 0 && qty > stock ? [{ sku, name, unit, projected: stock - qty }] : []
  })
}
