import { choosePrinter, printerLabel, sendThermal, ThermalError } from './cx80b'
import { samplePage, type SampleKind } from './print-sample'
import { useState } from 'react'
import { Native, isAndroid } from '../plugins/native'
import { requireRule } from './engine'
import type { Snapshot } from './store'
import { thermalModel, invoiceModel, preOrderReceipt, receipt, invoiceHtml, printMarkup } from './print-layout'
export { receipt } from './print-layout'

export function defaultPrinter(options: { name: string; address: string }[]) {
  const matches = options.filter((p) =>
    /^(?:PRINTER)?(?:CX80B|MPTIII)(?:[0-9A-F]{4,12})?$/i.test(p.name.normalize('NFKC').replace(/[^a-z0-9]/gi, '')),
  )
  return matches.length === 1 ? matches[0].address : ''
}
function config(paperWidth?: number) {
  const selected = localStorage.getItem('ns-paper')
  const width: 58 | 80 = selected === '58' || (!selected && paperWidth === 58) ? 58 : 80
  return { address: localStorage.getItem('ns-printer') || '', width, selected: selected ?? '' } as const
}
function systemPrint(html: string) {
  return new Promise<void>((resolve, reject) => {
    const frame = document.createElement('iframe')
    frame.setAttribute('title', 'NEWSIS print preview')
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;border:none;width:5.5in;height:11in'
    frame.onload = () => {
      try {
        const win = frame.contentWindow
        if (!win) throw Error('Print preview unavailable.')
        win.onafterprint = () => setTimeout(() => frame.remove(), 100)
        win.focus()
        win.print()
        setTimeout(() => frame.remove(), 120000)
        resolve()
      } catch (error) {
        frame.remove()
        reject(error)
      }
    }
    frame.srcdoc = html
    document.body.append(frame)
  })
}
export async function printEvent(
  data: Snapshot,
  id: string,
  duplicate = false,
  kind?: 'receipt' | 'invoice',
) {
  const { policy } = data.state
  const event = data.state.events.find((e) => e.id === id)
  const sale = event?.type === 'sale'
  const sheet = kind === 'invoice' || (!kind && (policy?.printer === invoiceModel || !event))
  const invoice = sheet && event?.type !== 'payment'
  const key = (invoice ? 'newsis-invoice-printed-' : 'newsis-printed-') + id
  // Old versions tracked the two layouts separately. Changing printers must
  // never turn a second print of the same sale into a new original.
  const copy =
    duplicate ||
    !event ||
    !!localStorage.getItem('newsis-printed-' + id) ||
    !!localStorage.getItem('newsis-invoice-printed-' + id)
  const count = !copy && sale && (policy?.copies === 2 || policy?.copies === 3) ? policy.copies : 1
  const settings = config(policy?.paperWidth)
  // Resolve permissions before touching Bluetooth or opening any print dialog.
  const pages = Array.from({ length: count }, (_, index) =>
    invoice ? invoiceHtml(data, id, copy || index > 0) : receipt(data, id, copy || index > 0, settings.width),
  )
  const confirmed = data.queue.find((q) => q.id === id && q.status === 'Synced')?.reference
  const qr = confirmed || (sale ? event.payload.reference : id)
  if (!sheet) return printThermal(pages, settings, key, copy)
  const width = !isAndroid ? (policy?.paperWidth ?? 80) : settings.width
  const html = printMarkup(pages, invoice, width, qr, sheet)
  localStorage.setItem(key, '1')
  if (isAndroid) await Native.invoice({ html })
  else await systemPrint(html)
}
export async function printOrderConfirmation(data: Snapshot, id: string, duplicate: boolean) {
  const settings = config(data.state.policy?.paperWidth)
  const key = 'newsis-pre-order-printed-' + id
  const copy = duplicate || !!localStorage.getItem(key)
  const text = preOrderReceipt(data, id, copy, settings.width)
  await printThermal([text], settings, key, copy)
}

async function printThermal(pages: string[], settings: ReturnType<typeof config>, key: string, copy: boolean) {
  if (!isAndroid) {
    return sendThermal(pages, settings.width, () => localStorage.setItem(key, '1'))
  }
  let address = settings.address
  if (!address) {
    address = defaultPrinter((await Native.printers()).printers)
    requireRule(address, 'Select a Classic or BLE printer under More → Printer.')
    localStorage.setItem('ns-printer', address)
  }
  // Never retry a partially printed set as another original.
  localStorage.setItem(key, '1')
  for (const [index, text] of pages.entries())
    await Native.print({ address, width: settings.width, text, duplicate: copy || index > 0 })
}

export function PrinterSettings({ paperWidth }: { paperWidth?: number } = {}) {
  const [connection, setConnection] = useState(printerLabel)
  const [searching, setSearching] = useState(false)
  const [options, setOptions] = useState<{ name: string; address: string }[]>([])
  const [err, setErr] = useState('')
  const [selected, setSelected] = useState(() => config(paperWidth))
  const run = async (fn: () => Promise<void>) => {
    try {
      setErr('')
      await fn()
    } catch (error) {
      setErr(error instanceof ThermalError ? error.message : 'Allow Nearby devices and turn on Bluetooth. On Android 11 or earlier, enable location for BLE scans.')
    }
  }
  return (
    <section className="nf-stack">
      <strong>Receipts · {thermalModel} / MPT-III</strong>
      <p>
        Use the company roll width or select the width fitted to this printer.{' '}
        {isAndroid
          ? 'For Classic, pair the printer in Android. A single paired CX80B or MPT-III is selected automatically unless you chose another device.'
          : 'For Classic, pair your printer in Bluetooth settings. Choose its serial port in Chrome when prompted. Keep this tab open between receipts.'}
      </p>
      <strong>Invoices · {invoiceModel}</strong>
      <p>
        Choose Epson LQ-310 in the system print dialog. Use blank 5.5 × 11 inch continuous paper, portrait,
        actual size and no browser headers or footers.
      </p>
      <strong>Printer connection</strong>
      <p>For Bluetooth Low Energy (BLE), turn on the printer and select only your receipt printer. Test with a sample first.</p>
      {!isAndroid && <button className="nf-secondary" type="button" disabled={searching}
        onClick={() => run(async () => {
          setConnection('')
          await choosePrinter(false)
          setConnection(printerLabel())
        })}>Choose Bluetooth Classic printer</button>}
      <button className="nf-secondary" type="button" disabled={searching}
        onClick={() => run(async () => {
          setSearching(true)
          setOptions([])
          try {
            if (isAndroid) {
              const { printers } = await Native.scanBle()
              setOptions(printers)
              if (!printers.length) setErr('No BLE devices found. Check Bluetooth, permissions and printer power.')
            } else {
              setConnection('')
              await choosePrinter(true)
              setConnection(printerLabel())
            }
          } finally {
            setSearching(false)
          }
        })}>{searching ? 'Looking for BLE printers…' : 'Find BLE printer'}</button>
      {isAndroid && selected.address && <p role="status">Selected · {selected.address.startsWith('BLE:') ? 'BLE' : 'Classic'} · {selected.address.slice(-5)}</p>}
      {!isAndroid && connection && <p role="status">Selected · {connection}</p>}
      {isAndroid && (
        <>
          <button className="nf-secondary" type="button" onClick={() => run(() => Native.pair())}>
            Pair a Bluetooth printer
          </button>
          <button
            disabled={searching}
            className="nf-secondary"
            type="button"
            onClick={() =>
              run(async () => {
                const { printers } = await Native.printers()
                setOptions(printers)
                const matched = defaultPrinter(printers)
                if (matched && !selected.address) {
                  localStorage.setItem('ns-printer', matched)
                  setSelected(config(paperWidth))
                }
                if (!printers.length) setErr('No paired printers found.')
              })
            }
          >
            Find paired printers (Classic)
          </button>
          {options.map((p) => (
            <button
              key={p.address}
              type="button"
              aria-pressed={selected.address === p.address}
              className={selected.address === p.address ? 'nf-primary' : 'nf-secondary'}
              onClick={() => {
                localStorage.setItem('ns-printer', p.address)
                setSelected(config(paperWidth))
              }}
            >
              {p.address.startsWith('BLE:') ? 'BLE · ' : ''}{p.name} · {p.address.slice(-5)}
            </button>
          ))}
        </>
      )}
      <label>
        Paper width{' '}
        <select
          value={selected.selected}
          onChange={(e) => {
            if (e.target.value) localStorage.setItem('ns-paper', e.target.value)
            else localStorage.removeItem('ns-paper')
            setSelected(config(paperWidth))
          }}
        >
          <option value="">Company default</option>
          <option value="80">80 mm</option>
          <option value="58">58 mm</option>
        </select>
      </label>
      <SamplePrints paperWidth={paperWidth} roll={selected.width} />
      {err && <p role="alert">{err}</p>}
    </section>
  )
}

export async function printSample(kind: SampleKind, roll: 58 | 80, paperWidth?: number) {
  const sheet = kind === 'invoice' || kind === 'sheet-collection'
  const width = !isAndroid ? (paperWidth ?? 80) : roll
  const { text, qr } = samplePage(kind, width)
  if (!sheet && !isAndroid) return sendThermal([text], roll)
  if (isAndroid && !sheet) {
    const address = config().address || defaultPrinter((await Native.printers()).printers)
    requireRule(address, 'Choose a paired printer or use Find BLE printer first.')
    await Native.print({ address, width: roll, text, duplicate: false })
    return
  }
  const html = printMarkup(text, kind === 'invoice', width, qr, sheet)
  if (isAndroid) await Native.invoice({ html })
  else await systemPrint(html)
}

export function SamplePrints({ paperWidth, roll }: { paperWidth?: number; roll?: 58 | 80 }) {
  const [width, setWidth] = useState<58 | 80>(paperWidth === 58 ? 58 : 80)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  async function test(kind: SampleKind) {
    if (busy) return
    setBusy(true)
    setMessage('')
    setError('')
    try {
      await printSample(kind, roll ?? width, paperWidth)
      setMessage('Check the printed sample for clear text, aligned totals and even margins.')
    } catch (failure) {
      setError(failure instanceof ThermalError ? failure.message : (kind === 'sale' || kind === 'collection')
        ? 'Select a compatible printer. Check Bluetooth permissions, power and paper for a partial receipt before retrying.'
        : 'Could not open the print dialog. Check your print service and try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-label="Printer tests" style={{ display: 'grid', gap: 12, marginTop: 16 }}>
      <strong>Test your printer</strong>
      <p>Print one sample with simulated values. No sale, payment or stock change is recorded.</p>
      {!roll && <label>Test roll width{' '}
        <select value={width} onChange={e => setWidth(e.target.value === '58' ? 58 : 80)}>
          <option value="80">80 mm</option>
          <option value="58">58 mm</option>
        </select>
      </label>}
      <strong>Receipt · {roll ?? width} mm · Direct Bluetooth</strong>
      <button type="button" className="nf-primary" disabled={busy} onClick={() => test('sale')}>Print demo receipt</button>
      <button type="button" className="nf-secondary" disabled={busy} onClick={() => test('collection')}>Print sample collection receipt</button>
      <strong>{invoiceModel} · {paperWidth && paperWidth >= 140 && paperWidth <= 240 && !isAndroid ? paperWidth + ' mm' : '5.5 in'} × 11 in</strong>
      <button type="button" className="nf-secondary" disabled={busy} onClick={() => test('invoice')}>Print sample invoice</button>
      <button type="button" className="nf-secondary" disabled={busy} onClick={() => test('sheet-collection')}>Print sample collection on sheet</button>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
