import { useState } from 'react'
import { Native, isAndroid } from '../plugins/native'
import { requireRule } from './engine'
import type { Snapshot } from './store'
import { thermalModel, invoiceModel, receipt, invoiceHtml, printMarkup } from './print-layout'
export { receipt } from './print-layout'

export function defaultPrinter(options: { name: string; address: string }[]) {
  const matches = options.filter((p) =>
    /^(?:PRINTER)?CX80B(?:[0-9A-F]{4,12})?$/i.test(p.name.replace(/[^a-z0-9]/gi, '')),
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
  if (!sheet && isAndroid) {
    let address = settings.address
    if (!address) {
      address = defaultPrinter((await Native.printers()).printers)
      requireRule(address, 'Pair one CX80B or choose a printer under More.')
      localStorage.setItem('ns-printer', address)
    }
    // Never retry a partially printed set as another original.
    localStorage.setItem(key, '1')
    for (const [index, text] of pages.entries())
      await Native.print({ address, width: settings.width, text, duplicate: copy || index > 0, qr })
    return
  }
  const width = sheet && !isAndroid ? (policy?.paperWidth ?? 80) : settings.width
  const html = printMarkup(pages, invoice, width, qr, sheet)
  localStorage.setItem(key, '1')
  if (isAndroid) await Native.invoice({ html })
  else await systemPrint(html)
}
export function PrinterSettings({ paperWidth }: { paperWidth?: number } = {}) {
  const [options, setOptions] = useState<{ name: string; address: string }[]>([])
  const [err, setErr] = useState('')
  const [selected, setSelected] = useState(() => config(paperWidth))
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
      <strong>Receipts · {thermalModel}</strong>
      <p>
        Use the company roll width or select the width fitted to this printer.{' '}
        {isAndroid
          ? 'Pair the printer in Android. A single paired CX80B is selected automatically unless you chose another device.'
          : 'Select CX80B and the matching roll width in the print dialog.'}
      </p>
      <strong>Invoices · {invoiceModel}</strong>
      <p>
        Choose Epson LQ-310 in the system print dialog. Use blank 5.5 × 11 inch continuous paper, portrait,
        actual size and no browser headers or footers.
      </p>
      {isAndroid && (
        <>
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
                const matched = defaultPrinter(printers)
                if (matched && !selected.address) {
                  localStorage.setItem('ns-printer', matched)
                  setSelected(config(paperWidth))
                }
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
                setSelected(config(paperWidth))
              }}
            >
              {p.name} · {p.address.slice(-5)}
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
      {isAndroid && (
        <button
          className="nf-primary"
          disabled={!selected.address}
          type="button"
          onClick={() =>
            run(() =>
              Native.print({
                address: selected.address,
                width: config(paperWidth).width,
                text: 'NEWSIS · Test print',
                qr: 'NEWSIS',
              }),
            )
          }
        >
          Test print
        </button>
      )}
      {err && <p role="alert">{err}</p>}
    </section>
  )
}
