import wordmark from '../newsis_field_sales/newsis_field_sales/public/invoice-wordmark.png?inline'
import { bottleCredit, bottleSummary } from './bottles'
import { validAllocations } from './invoice-holds'
import { BarcodeFormat, QRCodeWriter } from '@zxing/library'
import { confirmedReference, projectedInvoices } from './confirmation'
import { calculate, lineKey, requireRule } from './engine'
import { production } from './environment'
import type { Snapshot } from './store'
import type { Line, Payloads } from './contracts'

export const thermalModel = 'CX80B'
export const invoiceModel = 'Epson LQ-310'
const company = 'Newsis Ceylon Herbal (Pvt) Ltd.'
const contact = 'Tel: +94 76 792 90 85'
const address = 'No. 406/2 A, Batugoda, Kandy, Sri Lanka'
const note = 'Cheques in favour of Newsis Ceylon Herbal (Pvt) Ltd. and crossed "Account Payee".'
const heading = `<header><h1>INVOICE</h1><img alt="NEWSIS" src="${wordmark}"><b>${company}</b>
  <div>${address}</div><div>${contact} &nbsp; info@newsis.lk</div></header>`
const signatures = '<div class="sign"><span>Customer Signature and Seal</span><span>Sales Person Signature</span></div>'
const training = 'TRAINING ONLY · NO COMMERCIAL VALUE'
const money = (cents: number) =>
  (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const clean = (v: unknown) =>
  String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
const esc = (v: unknown) =>
  clean(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
function codeSvg(value: string) {
  const matrix = new QRCodeWriter().encode(value, BarcodeFormat.QR_CODE, 1, 1, new Map())
  const n = matrix.getWidth()
  let path = ''
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (matrix.get(x, y)) path += `M${x} ${y}h1v1h-1z`
  return (
    '<svg aria-label="Document QR" xmlns="http://www.w3.org/2000/svg" width="22mm" height="22mm" viewBox="0 0 ' +
    n +
    ' ' +
    n +
    '" shape-rendering="crispEdges"><path d="' +
    path +
    '"/></svg>'
  )
}
// Freeze the operational balance at issue. A bank transfer reserves its allocation
// but does not reduce outstanding until finance settles it. An advance is separate.
function balanceChange(p: Payloads['sale'] | Payloads['payment']) {
  if ('total' in p) {
    const cheques = (p.payments ?? []).reduce((n, l) => n + (l.method === 'Cheque' ? l.amount : 0), 0)
    return p.total - p.cash - (p.returnCredit?.amount ?? 0) - bottleCredit(p.bottleReturns) - cheques
  }
  let allocated = p.allocations.reduce((n, a) => n + a.amount, 0)
  let change = 0
  for (const part of p.method === 'Split' ? (p.payments ?? []) : [p]) {
    const applied = Math.min(allocated, part.amount)
    if (part.method === 'Cash' || part.method === 'Cheque') change -= applied
    allocated -= applied
  }
  return change
}
function record({ state, queue }: Snapshot, id: string) {
  requireRule(!state.readOnly, 'Printing is unavailable in browse-only mode')
  const event = state.events.find((e) => e.id === id)
  requireRule(
    event && (event.type === 'sale' || event.type === 'payment'),
    'Choose a saved invoice or collection',
  )
  const code = event.payload.customerId
  const customer = state.customers.find((c) => c.id === code)
  requireRule(customer, 'Document is outside the assigned route')
  requireRule(!state.cancelledSales?.includes(id) && !state.policy?.returnStock?.cancelledSales?.includes(id),
    'This invoice was cancelled. Check the customer history.')
  const row = queue.find(q => q.id === id)
  requireRule(row?.issue !== 'damaged' && (event.type !== 'payment' || validAllocations(event.payload)),
    'Keep this record. Contact support before printing.')
  const official = confirmedReference(row)
  const pending = projectedInvoices(state, queue)
  const projected = !official || pending.has(id) || pending.has(official)
  const local = event.type === 'sale' ? event.payload.reference : id
  const date = new Date(event.createdAt)
    .toLocaleString('en-GB', { timeZone: 'Asia/Colombo', hour12: false })
    .replaceAll('/', '-')
  const agent = state.salesperson
  const phone = customer.mobile || customer.phone
  const term =
    event.type === 'sale'
      ? event.payload.cash === event.payload.total
        ? 'Cash'
        : event.payload.payments?.length
          ? 'Non-cash'
          : event.payload.cash
            ? projected
              ? 'Mixed'
              : 'Part paid'
            : 'Credit'
      : ''
  const territory = event.route || (event.sessionId === state.sessionId ? state.route : '') || customer.area
  const customerFields = [['Customer Name', customer.name], ['Customer Address', customer.address], ['Phone Number', phone]]
  const fields = term ? [
    ['Invoice No', official || local], ['Invoice Date', date], ['Term', term],
    ['Sales Person Name', agent], ['Sales Territory', territory],
  ] : [['Receipt No', official || local], ['Date', date], ['Sales Person', agent]]
  const previous = event.previousBalance
  const balances =
    previous == null
      ? []
      : [
          ['Previous outstanding', money(previous)],
          ['Updated balance', money(Math.max(0, previous + balanceChange(event.payload)))],
        ]
  const status = (method: string) => {
    if (!official) return method === 'Cash' ? 'recorded' : 'pending verification'
    return state.report?.receipts?.[id]?.[method] ?? (method === 'Cash' ? 'received' : 'pending verification')
  }
  return {
    event,
    customer,
    phone,
    code,
    agent,
    date,
    fields,
    customerFields,
    term,
    official,
    local,
    projected,
    balances,
    status,
  }
}
function totals(data: Snapshot, id: string, lines: Line[], cash: number) {
  const inv = data.state.invoices.find(
    (i) => i.id === id || i.id === data.queue.find((q) => q.id === id)?.reference,
  )
  const sum = calculate(lines)
  const returned = lines.reduce(
    (n, l) => n + calculate([{ ...l, qty: inv?.returned?.[lineKey(l)] ?? 0 }]).total,
    0,
  )
  const net = sum.total - returned
  const paid = inv?.paid ?? cash
  const due = inv?.outstanding ?? net - paid
  const items = new Map<
    string,
    { name: string; qty: number; free: number; price: number; gross: number; disc: string; net: number }
  >()
  for (const l of lines) {
    const row = items.get(l.sku) ?? {
      name: l.itemName || data.state.products.find((p) => p.sku === l.sku)?.name || l.sku,
      qty: 0,
      free: 0,
      price: 0,
      gross: 0,
      disc: '0%',
      net: 0,
    }
    if (l.freeIssue) row.free += l.qty
    else
      Object.assign(row, {
        qty: l.qty,
        price: l.price,
        gross: l.price * l.qty,
        disc: l.discountAmount ? money(l.discountAmount) + ' per piece' : l.discountBps / 100 + '%',
        net: calculate([l]).total,
      })
    items.set(l.sku, row)
  }
  return { items: [...items.values()], ...sum, returned, net, paid, due }
}
export function receipt(data: Snapshot, id: string, copy = false, width = 80, sample = false) {
  const r = record(data, id)
  const { event } = r
  const n = width === 58 ? 30 : 42
  const rule = '-'.repeat(n)
  const center = (s: string) => ' '.repeat(Math.max(0, Math.floor((n - s.length) / 2))) + s
  const pair = (a: string, b: string) =>
    a.length + b.length < n ? a + b.padStart(n - a.length) : a + '\n' + b.padStart(n)
  function wrap(value: string, size = n) {
    const rows: string[] = []
    let rest = value
    while (rest.length > size) {
      const space = rest.lastIndexOf(' ', size)
      const cut = space > 0 ? space : size
      rows.push(rest.slice(0, cut))
      rest = rest.slice(cut).trimStart()
    }
    if (rest) rows.push(rest)
    return rows
  }
  const out = ['NEWSIS', company, address, contact, 'info@newsis.lk',
    (event.type === 'sale' ? 'SALES INVOICE' : 'COLLECTION RECEIPT') +
      (sample ? ' (TEST)' : copy ? ' (Copy)' : ' (Original)'),
  ].flatMap(line => wrap(line).map(center))
  if (sample) out.push(center('SAMPLE - NO COMMERCIAL VALUE'))
  else if (!production) out.push(...wrap(training).map(center))
  if (!r.official) out.push(center('PROVISIONAL · NOT SYNCED'))
  else if (r.projected) out.push(...wrap('PROVISIONAL · ADJUSTMENT PENDING').map(center))
  for (const group of [r.fields, r.customerFields]) {
    out.push(rule)
    for (const [name, value] of group) {
      const label = clean(name)
      const text = clean(value) || '-'
      const prefix = label.padEnd(17) + ': '
      if (n === 30 && prefix.length + text.length > n) out.push(...wrap(label + ': ' + text))
      else out.push(...wrap(text,n - prefix.length).map((part,i) => (i ? ' '.repeat(prefix.length) : prefix) + part))
    }
  }
  out.push(rule)
  if (event.type === 'sale') {
    const p = event.payload
    const t = totals(data, id, p.lines, p.cash + (p.returnCredit?.amount ?? 0) + bottleCredit(p.bottleReturns))
    const columns = (v: string[]) => v.map((s, i) => s.padStart([3, 6, 8, 9, 7, 9][i])).join('')
    out.push(
      'Description',
      ...(n === 42 ? [columns(['', 'Free', 'Unit', 'Gross', 'Line', 'Net']),
        columns(['Qty', 'Issue', 'Price', 'Value', p.lines.some(line => line.discountAmount) ? 'Disc.' : 'Disc %', 'Value'])] : ['Qty / Free issue    Unit price', 'Gross / Discount     Net value']),
      rule,
    )
    t.items.forEach((l, i) => {
      out.push(...wrap(i + 1 + '. ' + clean(l.name)))
      const values = [String(l.qty), String(l.free), money(l.price), money(l.gross), l.disc, money(l.net)]
      if (n === 42 && values.every((v, j) => v.length < [4, 6, 8, 9, 7, 9][j])) out.push(columns(values))
      else
        out.push(
          pair('Qty ' + l.qty + '  Free ' + l.free, 'Rate ' + money(l.price)),
          pair('Gross ' + money(l.gross), 'Net ' + money(l.net)),
          'Discount ' + l.disc,
        )
      if (l.free) out.push(l.free + ' x FREE ISSUE')
    })
    out.push(rule, pair('Total No of Items', String(t.items.length)), pair('Total Gross Value', money(t.subtotal)),
      pair('Total Discount', money(t.discount)), pair('Total Net Value', money(t.subtotal - t.discount)), rule)
    if (t.tax) out.push(pair('Tax', money(t.tax)))
    out.push(
      pair('Total Invoice Value', money(t.total)),
      pair('Total Return Value', money(t.returned)),
      pair('Net Invoice Value', money(t.net)),
      rule,
      center('Payment Summary'),
      pair(r.projected ? 'Recorded incl. credits' : 'Paid Amount', money(t.paid)),
      pair(t.due < 0 ? 'Credit Balance' : 'Balance Amount', money(Math.abs(t.due))),
      rule,
    )
    if (p.returnCredit) out.push(pair('Includes return credit', money(p.returnCredit.amount)))
    if (p.bottleReturns?.length) {
      const bottles = bottleSummary(t.total, p.bottleReturns)
      out.push(center('Empty Bottle Returns'))
      for (const b of p.bottleReturns) {
        const type = data.state.policy?.bottleTypes?.find((x) => x.sku === b.sku)
        out.push(pair(clean(type ? type.sizeMl + ' ml' : b.sku) + ' ' + b.qty + ' x ' + money(b.value), money(b.qty * b.value)))
      }
      out.push(
        pair('Product Gross Total', money(bottles.gross)),
        pair('Bottle Return Credit', money(bottles.bottleCredit)),
        pair('Net Amount Payable', money(bottles.net)),
      )
    }
  } else {
    const p = event.payload
    for (const a of p.allocations)
      out.push(
        pair(
          clean(data.state.invoices.find((i) => i.id === a.invoiceId)?.reference || a.invoiceId),
          money(a.amount),
        ),
      )
    out.push(
      rule,
      pair(p.method + ' LKR', money(p.amount)),
      p.method === 'Cash'
        ? r.official
          ? 'Cash received'
          : 'Cash pending confirmation'
        : p.method === 'Split'
          ? 'Payment breakdown'
          : 'Finance status: ' + clean(r.status(p.method)),
    )
  }
  for (const [label, value] of r.balances) out.push(pair(label, value))
  if (r.balances.length) out.push('At issue · cheques subject to clearance')
  if (data.state.policy?.bankDetails) out.push('Bank: ' + clean(data.state.policy.bankDetails))
  if (event.type === 'payment') {
    const advance = event.payload.amount - event.payload.allocations.reduce((n, a) => n + a.amount, 0)
    if (advance > 0) out.push(pair('Customer advance', money(advance)))
  }
  for (const part of event.payload.payments ?? []) {
    out.push(pair(part.method + ' ' + clean(r.status(part.method)), money(part.amount)))
  }
  out.push(rule, ...wrap(note), rule, '', '', '', '.'.repeat(27),
    'Customer Signature and Seal', '', '', 'Sales Person Signature', '.'.repeat(27))
  if (sample) out.push(rule, center('SAMPLE - NO COMMERCIAL VALUE'))
  return out.join('\n').split('\n').flatMap(line => line.length > n ? wrap(line) : [line]).join('\n')
}

export function invoiceHtml(data: Snapshot, id: string, copy = false, sample = false) {
  const historical = data.state.invoices.find((i) => i.id === id && i.serverDue != null)
  if (historical && !data.state.events.some((e) => e.id === id)) {
    requireRule(!data.state.readOnly, 'Invoice access is unavailable')
    const customer = data.state.customers.find((c) => c.id === historical.customerId)
    requireRule(customer, 'Invoice is outside the assigned route')
    // ERP history can include fractional UOMs, taxes and rounding unknown to this device.
    const rows = historical.lines.map(
      (l) =>
        `<tr><td>${esc(l.itemName || l.sku)}</td><td>${esc(l.qty)} ${esc(l.unit)}</td><td>${money(l.price)}</td><td>${l.amount == null ? '—' : money(l.amount)}</td></tr>`,
    )
    return `<article class="bill">${heading}
      <aside>${production ? '' : training + ' · '}COPY · ERPNext history</aside>
      <main><section><b>Customer Name:</b> ${esc(customer.name)}<br>${esc(customer.address)}<br>${esc(customer.mobile || customer.phone)}</section>
      <section><b>Invoice No:</b> ${esc(historical.reference)}<br><b>Invoice Date:</b> ${esc(historical.createdAt.slice(0, 10))}</section></main>
      <table><thead><tr><th>Description</th><th>Qty</th><th>Rate</th><th>Value</th></tr></thead><tbody>${rows.join('')}</tbody></table>
      <footer>ERPNext invoice total · LKR ${money(historical.total)}<br>Outstanding · LKR ${money(historical.serverDue ?? 0)}<br>${esc(data.state.policy?.bankDetails)}${codeSvg(historical.reference)}${signatures}</footer></article>`
  }
  const r = record(data, id)
  requireRule(r.event.type === 'sale', 'Invoices require a saved sale')
  const p = r.event.payload
  const t = totals(data, id, p.lines, p.cash + (p.returnCredit?.amount ?? 0) + bottleCredit(p.bottleReturns))
  const field = (name: string, v: unknown) => '<div><strong>' + name + '</strong> ' + esc(v || '—') + '</div>'
  const amounts = (name: string, value: number) => '<div>' + name + '<span>' + money(value) + '</span></div>'
  const pages: string[][] = [[]]
  let used = 0
  for (const i of t.items) {
    const height = Math.max(
      Math.ceil(clean(i.name).length / 14),
      Math.ceil(String(i.qty).length / 4),
      Math.ceil(i.disc.length / 7),
      2,
    )
    if (used + height > 14 && used) {
      pages.push([])
      used = 0
    }
    pages[pages.length - 1].push(
      '<tr>' +
        [i.name, i.qty, i.free, money(i.price), money(i.gross), i.disc, money(i.net)].map((v) => '<td>' + esc(v) + '</td>').join('') +
        '</tr>',
    )
    used += height
  }
  const discountLabel = p.lines.some(line => line.discountAmount) ? 'Disc.' : 'Disc %'
  const footer =
    '<footer><div class="totals"><b>Total No of Items &nbsp; ' +
    t.items.length +
    '</b><section>' +
    amounts('Total Gross Value', t.subtotal) +
    amounts('Total Discount', t.discount) +
    (t.tax ? amounts('Tax', t.tax) : '') +
    amounts('Total Return Value', t.returned) +
    amounts('Total Net Value', t.net) +
    '</section></div><div class="payment"><b>Payment Summary</b><section>' +
    amounts(r.projected ? 'Recorded incl. credits' : 'Paid Amount', t.paid) +
    (p.returnCredit ? amounts('Includes return credit', p.returnCredit.amount) : '') +
    (p.bottleReturns?.length
      ? amounts('Product gross total', t.total) +
        amounts('Bottle return credit', bottleCredit(p.bottleReturns)) +
        amounts('Net amount payable', t.total - bottleCredit(p.bottleReturns))
      : '') +
    (p.payments ?? [])
      .map((part) => amounts(esc(part.method) + ' ' + esc(r.status(part.method)), part.amount))
      .join('') +
    amounts(t.due < 0 ? 'Credit Balance' : 'Balance Amount', Math.abs(t.due)) +
    '</section></div><div class="totals"><b>Customer balance at issue</b><section>' +
    (r.balances.length
      ? r.balances.map(([label, value]) => '<div>' + label + '<span>' + value + '</span></div>').join('')
      : 'Unavailable on this record') +
    '</section></div><div class="note">' + codeSvg(r.official || r.local) +
    esc(note) + '<br>Cheques subject to clearance.' +
    (data.state.policy?.bankDetails ? '<br>Bank: ' + esc(data.state.policy.bankDetails) : '') +
    '</div>' + signatures + '</footer>'
  return pages
    .map(
      (
        rows,
        k,
      ) => `<article class="bill">${heading}
 <aside>${sample ? 'SAMPLE - NO COMMERCIAL VALUE' : (!production ? training + ' · ' : '') + (copy ? 'COPY · DUPLICATE' : 'Original')}${!r.official ? ' · PROVISIONAL · NOT SYNCED' : r.projected ? ' · PROVISIONAL · ADJUSTMENT PENDING' : ''} <span>${k + 1} / ${pages.length}</span></aside>
 <main><section>${r.customerFields.map(([name, v]) => field(clean(name),v)).join('')}</section><section>${r.fields.map(([name,v]) => field(clean(name),v)).join('')}</section></main>
 <table class="lines"><thead><tr><th>Description</th><th>QTY</th><th>Free<br>Issue</th><th>Unit<br>Price</th><th>Gross<br>Value</th><th>Line<br>${discountLabel}</th><th>Net<br>Value</th></tr></thead><tbody>${rows.join('')}</tbody></table>
 ${k + 1 === pages.length ? footer : '<footer>Continued on next page</footer>'}</article>`,
    )
    .join('')
}
export function printMarkup(
  content: string | string[],
  invoice: boolean,
  width: number,
  reference?: string,
  sheet = invoice,
) {
  // The LQ-310 uses continuous stock. Small roll settings never shrink its invoice grid.
  const paper = Number.isInteger(width) && width >= 140 && width <= 240 ? width + 'mm' : '5.5in'
  const css = `@page{size:${sheet ? paper + ' 11in' : 'auto'};margin:0}
 *{box-sizing:border-box}body{margin:0;color:black;background:white}
 .bill{font:${paper === '5.5in' || width < 180 ? '8' : '9.5'}pt/1.32 Arial,sans-serif;overflow-wrap:anywhere;width:${paper};min-height:10.95in;padding:6mm ${paper === '5.5in' || width < 180 ? 7 : 11}mm;display:flex;flex-direction:column;break-after:page}
 .bill:last-child{break-after:auto}header{text-align:center;position:relative;padding-top:6mm;font-size:1.03em}
 header img{display:block;width:23%;max-width:44mm;margin:0 auto 1mm;filter:brightness(0)}
 header b{font-size:1.35em}h1{position:absolute;top:0;left:0;margin:0;font:700 1.6em Georgia,serif}
 aside{font-size:.9em;font-weight:bold;padding:2mm 0}aside span,section span{float:right}
 main,.totals{display:grid;grid-template-columns:1fr 1fr;gap:5%;align-items:center;border-top:1px solid;padding:2.5mm 0}
 main section div{display:flex;gap:1mm}strong{flex:none;font-weight:bold}
 strong:after{content:':'}section{min-width:0}table{width:100%;table-layout:fixed;border-collapse:collapse}
 th,td{padding:1.4mm .45mm;text-align:right;vertical-align:top}
 th{border-block:1px solid;vertical-align:middle;line-height:1.05}
 th:first-child,td:first-child{text-align:left;width:34%}
 .lines th:nth-child(2),.lines th:nth-child(3){width:7%}
 .lines th:nth-child(6){width:10%}.lines th:last-child{width:15%}
 tr,footer{break-inside:avoid}footer{margin-top:auto}.totals section div,.payment section div{display:flex;justify-content:space-between;gap:2mm}
 .totals:first-child section,.payment{font-weight:bold}.payment{text-align:center;border-top:1px solid;padding:2mm 0}
 .payment section{text-align:left;width:55%}.note{border-top:1px solid;padding:3mm 0;min-height:20mm}
 .sign{display:flex;justify-content:space-between;clear:both;margin:8mm 0 2mm}
 .sign span{border-top:1px dotted;padding:1mm 2mm}svg{display:block;margin:auto;break-inside:avoid}
 footer svg{width:17mm;height:17mm;float:right;margin-left:5mm}
 .slip{break-after:page}.slip:last-child{break-after:auto}
 pre{margin:0 auto;padding:2mm 0;white-space:pre-wrap;overflow-wrap:anywhere;font:${width === 58 ? '7.2pt' : '7.8pt'}/1.35 monospace;width:${width === 58 ? 49 : 72}mm}
 pre b{font-weight:700}
 `
  return (
    '<!doctype html><html><head><meta charset="UTF-8"><title>' +
    (sheet ? invoiceModel : thermalModel) +
    '</title><style>' +
    css +
    '</style></head><body>' +
    (Array.isArray(content) ? content : [content])
      .map((page) =>
        invoice
          ? page
          : '<section class="slip"><pre>' +
            page
              .split('\n')
              .map((s, i) =>
                i === 0 || i === 1
                  ? '<b>' + s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') + '</b>'
                  : s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
              )
              .join('\n') +
            '</pre>' +
            (reference ? codeSvg(reference) : '') +
            '</section>',
      )
      .join('') +
    '</body></html>'
  )
}

export function preOrderReceipt({ state, queue }: Snapshot, id: string, copy: boolean, width: 58 | 80) {
  requireRule(!state.readOnly, 'Printing is unavailable in browse-only mode')
  const event = state.events.find((e) => e.id === id)
  requireRule(
    event?.type === 'order' && event.payload.special === false && !event.payload.review,
    'Choose a saved Pre Order',
  )
  const order = event.payload
  const customer = state.customers.find((c) => c.id === order.customerId)
  requireRule(customer && (!event.route || event.route === state.route), 'Document is outside the assigned route')
  const row = queue.find((q) => q.id === id)
  const decision = customer.saleReviews?.find((entry) => entry.id === id)
  const status = decision?.status || state.report?.orders?.[id]
  const reference = decision?.reference || confirmedReference(row)
  const sync = row?.status ?? (status ? 'Synced' : 'Saved locally')
  const columns = width === 58 ? 30 : 42
  const rule = '-'.repeat(columns)
  const out = [company, contact, rule, 'PRE ORDER CONFIRMATION', copy ? '(Copy)' : '(Original)']
  if (!production) out.push(training)
  out.push(rule, reference ? 'Sales Order: ' + reference : 'Order reference: ' + id)
  if (status) out.push('ERPNext: ' + status)
  out.push(
    'Sync: ' + (sync === 'Pending' ? 'Pending Sync' : sync),
    'Customer: ' + customer.name,
    'Customer code: ' + customer.id,
  )
  if (customer.address) out.push('Address: ' + customer.address)
  if (customer.mobile || customer.phone) out.push('Tel: ' + (customer.mobile || customer.phone))
  out.push(
    'Sales rep: ' + state.salesperson,
    'Order date: ' + (decision?.orderDate || new Date(event.createdAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' })),
    'Requested delivery: ' + order.delivery,
    rule,
  )
  for (const line of order.lines) {
    const name = line.itemName || state.products.find((p) => p.sku === line.sku)?.name
    out.push(name ? line.sku + ' ' + name : line.sku)
    if (line.freeIssue) out.push('Qty ' + line.qty + ' FREE ISSUE')
    else {
      out.push('Qty ' + line.qty + ' x LKR ' + money(line.price))
      const discount = line.discountAmount ? money(line.discountAmount) + ' per piece' : line.discountBps / 100 + '%'
      out.push('Discount: ' + discount)
    }
  }
  const { discount, tax } = calculate(order.lines)
  out.push(rule, 'Total discount: LKR ' + money(discount))
  if (tax) out.push('Tax: LKR ' + money(tax))
  out.push('Estimated order total: LKR ' + money(order.total))
  if (order.reason.trim()) out.push('Notes: ' + order.reason)
  out.push(rule, 'Order confirmation only. No invoice issued or payment received for this order.')

  // Wrap before the printer splits words or shrinks a long multilingual line.
  return out.map((value) => {
    let line = ''
    const lines: string[] = []
    for (const word of clean(value).replace(/\p{Cc}/gu, '').split(' ')) {
      if (line && line.length + word.length + 1 > columns) {
        lines.push(line)
        line = ''
      }
      if (line) line += ' '
      for (const char of word) {
        if (line.length + char.length > columns) {
          lines.push(line)
          line = ''
        }
        line += char
      }
    }
    return [...lines, line].join('\n')
  }).join('\n')
}
