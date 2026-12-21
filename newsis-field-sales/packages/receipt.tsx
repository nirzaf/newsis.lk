import { useState } from 'react'
import { Native, isAndroid } from '../plugins/native'
import { calculate, requireRule, unitDiscount } from './engine'
import type { Snapshot } from './store'
const fmt = (n: number) => (n / 100).toFixed(2)
export function receipt(data: Snapshot, id: string) {
  const { state, queue } = data
  const event = state.events.find((e) => e.id === id)
  requireRule(
    event && (event.type === 'sale' || event.type === 'payment'),
    'Choose a saved invoice or collection',
  )
  const customerId = event.payload.customerId
  const customer = state.customers.find((c) => c.id === customerId)
  const doc = queue.find((x) => x.id === id)?.reference
  const rows = [
    'NEWSIS CEYLON HERBAL (PVT)LTD',
    'TRAINING ONLY · NO COMMERCIAL VALUE',
    '406/2 A, Batugoda, Kandy',
    '+94 76 7929085',
    event.type === 'sale' ? 'SALES INVOICE' : 'COLLECTION RECEIPT',
    doc || 'PROVISIONAL · NOT SYNCED',
    event.type === 'sale' ? event.payload.reference : event.id,
    new Date(event.createdAt).toLocaleString('en-GB', { timeZone: 'Asia/Colombo' }),
    state.salesperson,
    customer?.name,
    customer?.address,
    '--------------------------------',
  ]
  if (event.type === 'sale') {
    const p = event.payload
    for (const line of p.lines) {
      const item = state.products.find((x) => x.sku === line.sku)
      rows.push(line.itemName || item?.name || line.sku)
      if (line.freeIssue) {
        rows.push(line.qty + ' x FREE ISSUE    0.00')
        continue
      }
      const discount = unitDiscount(line)
      if (line.discountBps) rows.push('Discount ' + line.discountBps / 100 + '% per piece')
      if (line.discountAmount) rows.push('Discount LKR ' + fmt(line.discountAmount) + ' per piece')
      rows.push(line.qty + ' x ' + fmt(line.price - discount) + '   ' + fmt(calculate([line]).total))
    }
    const summary = calculate(p.lines)
    rows.push(
      'Discount   ' + fmt(summary.discount),
      'Tax        ' + fmt(summary.tax),
      'TOTAL LKR  ' + fmt(p.total),
      'Cash       ' + fmt(p.cash),
      'Due        ' + fmt(p.total - p.cash),
    )
  } else {
    const p = event.payload
    for (const a of p.allocations)
      rows.push(
        (state.invoices.find((i) => i.id === a.invoiceId)?.reference || a.invoiceId) + ' ' + fmt(a.amount),
      )
    rows.push(
      p.method + ' LKR ' + fmt(p.amount),
      p.method === 'Cash' ? 'Cash received' : 'Pending verification',
    )
  }
  return rows.filter(Boolean).join('\n')
}
const config = () => ({
  address: localStorage.getItem('ns-printer') || '',
  width: localStorage.getItem('ns-paper') === '58' ? (58 as const) : (80 as const),
})
export async function printEvent(data: Snapshot, id: string, duplicate = false) {
  const text = receipt(data, id)
  const key = 'newsis-printed-' + id
  const copy = duplicate || !!localStorage.getItem(key)
  if (copy && !confirm('Print a copy marked DUPLICATE?')) return
  localStorage.setItem(key, '1')
  if (isAndroid) {
    const settings = config()
    requireRule(settings.address, 'Choose a paired printer under More.')
    await Native.print({ ...settings, text, duplicate: copy, qr: id })
  } else {
    const sheet = document.createElement('pre')
    sheet.id = 'field-print'
    sheet.textContent = (copy ? 'DUPLICATE\n' : '') + text
    document.body.append(sheet)
    try {
      window.print()
    } finally {
      sheet.remove()
    }
  }
}
export function PrinterSettings() {
  const [options, setOptions] = useState<{ name: string; address: string }[]>([])
  const [err, setErr] = useState('')
  const [selected, setSelected] = useState(config)
  const run = async (fn: () => Promise<void>) => {
    try {
      setErr('')
      await fn()
    } catch {
      setErr('Check Bluetooth permissions, pairing and printer power.')
    }
  }
  return (
    <section className="nf-stack">
      <button className="nf-secondary" type="button" onClick={() => run(() => Native.pair())}>
        Pair a Bluetooth printer
      </button>
      <button
        className="nf-secondary"
        type="button"
        onClick={() =>
          run(async () => {
            const { printers } = await Native.printers()
            setOptions(printers)
            if (!printers.length) setErr('No paired printers found.')
          })
        }
      >
        Find paired printers
      </button>
      {options.map((p) => (
        <button
          key={p.address}
          type="button"
          aria-pressed={selected.address === p.address}
          className={selected.address === p.address ? 'nf-primary' : 'nf-secondary'}
          onClick={() => {
            localStorage.setItem('ns-printer', p.address)
            setSelected(config())
          }}
        >
          {p.name} · {p.address.slice(-5)}
        </button>
      ))}
      <label>
        Paper width{' '}
        <select
          value={selected.width}
          onChange={(e) => {
            localStorage.setItem('ns-paper', e.target.value)
            setSelected(config())
          }}
        >
          <option value="80">80 mm</option>
          <option value="58">58 mm</option>
        </select>
      </label>
      <button
        className="nf-primary"
        disabled={!selected.address}
        type="button"
        onClick={() =>
          run(() => Native.print({ ...config(), text: 'NEWSIS · Test\nපරීක්ෂණය\nசோதனை', qr: 'NEWSIS' }))
        }
      >
        Test print
      </button>
      {err && <p role="alert">{err}</p>}
    </section>
  )
}
