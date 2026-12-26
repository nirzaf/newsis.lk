import { useState } from 'react'
import { rpc, type Session } from '../../packages/client'
import { money, when } from '../mobile/src/desk'

type Exposure = {
  id: string
  invoice: string
  occurred: string
  warehouse: string
  customer: string
  credit: { excess?: number; projected?: number; limit?: number }
  negativeStock: { sku: string; before: number; qty: number; after: number }[]
}

export function SalesExposure({ session }: { session: Session }) {
  const [rows, setRows] = useState<Exposure[]>()
  const [busy, loading] = useState(false)
  const [error, showError] = useState(false)
  async function refresh() {
    loading(true)
    showError(false)
    try {
      setRows(await rpc<Exposure[]>('sales_exposure', session))
    } catch {
      showError(true)
    } finally {
      loading(false)
    }
  }
  return (
    <section className="report">
      <h2>Negative vehicle stock and credit exposure</h2>
      <p>Balances at posting for the latest 100 submitted invoices with exceptions.</p>
      <button type="button" disabled={busy} onClick={refresh}>
        {busy ? 'Checking…' : rows ? 'Refresh exceptions' : 'Check exceptions'}
      </button>
      {error && <p role="alert">Could not load exceptions. Check access and retry.</p>}
      {rows?.length === 0 && <p>No posted exceptions.</p>}
      {rows?.map((r) => (
        <article key={r.id}>
          <strong>
            {r.invoice} · {r.customer}
          </strong>
          <p>
            {when(r.occurred)} · {r.warehouse}
          </p>
          {r.negativeStock.map(({ sku, before, qty, after }) => (
            <p key={sku}>
              {sku} · {before} available − {qty} sold = {after}
            </p>
          ))}
          {!!r.credit.excess && (
            <p>
              Outstanding {money(r.credit.projected ?? 0)} · Limit {money(r.credit.limit ?? 0)} · Over by{' '}
              {money(r.credit.excess)}
            </p>
          )}
        </article>
      ))}
    </section>
  )
}
