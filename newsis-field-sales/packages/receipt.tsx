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
const config = () => ({
  address: localStorage.getItem('ns-printer') || '',
  width: localStorage.getItem('ns-paper') === '58' ? (58 as const) : (80 as const),
})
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
  kind: 'receipt' | 'invoice' = 'receipt',
) {
  const invoice = kind === 'invoice'
  const key = (invoice ? 'newsis-invoice-printed-' : 'newsis-printed-') + id
  const copy = duplicate || !!localStorage.getItem(key)
  const settings = config()
  if (!invoice && isAndroid && !settings.address) {
    settings.address = defaultPrinter((await Native.printers()).printers)
    requireRule(settings.address, 'Pair one CX80B or choose a printer under More.')
    localStorage.setItem('ns-printer', settings.address)
  }
  const content = invoice ? invoiceHtml(data, id, copy) : receipt(data, id, copy, settings.width)
  localStorage.setItem(key, '1')
  if (!invoice && isAndroid) {
    await Native.print({ ...settings, text: content, duplicate: copy, qr: id })
    return
  }
  const html = printMarkup(content, invoice, settings.width)
  if (isAndroid) await Native.invoice({ html })
  else await systemPrint(html)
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
      <strong>Receipts · CX80B</strong>
      <p>
        80 mm roll.{' '}
        {isAndroid
          ? 'Pair the printer in Android. A single paired CX80B is selected automatically unless you chose another device.'
          : 'Select CX80B in the print dialog and set 80 mm roll paper.'}
      </p>
      <strong>Invoices · Epson LQ-310</strong>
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
                  setSelected(config())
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
                setSelected(config())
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
      {isAndroid && (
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
      )}
      {err && <p role="alert">{err}</p>}
    </section>
  )
}
