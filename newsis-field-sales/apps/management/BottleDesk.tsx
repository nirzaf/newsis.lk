import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { rpc, type Session } from '../../packages/client'
import { cents, money, when } from '../mobile/src/desk'

type Line = { sku: string; sent: number; received: number; accepted: number; shortage: number; excess: number }
type Transfer = {
  id: string
  user: string
  vehicle: string
  source: string
  destination: string
  sentAt: string
  status: string
  remark: string
  lines: Line[]
}
type BottleType = { sku: string; name: string; sizeMl: number; baseValue: number }
type ReturnRow = { id: string; invoice: string; customer: string; user: string; credit: number; status: string }
type Desk =
  | { enabled: false }
  | {
      enabled: true
      user: string
      canEditValues: boolean
      types: BottleType[]
      pendingTransfers: Transfer[]
      awaitingInspection: { sku: string; qty: number }[]
      recentReturns: ReturnRow[]
    }

export const bottleReports = {
  vehicle_stock: 'Vehicle bottle stock',
  customer_returns: 'Customer bottle returns',
  transfers: 'Bottle transfers',
  store_balance: 'Bottle Store balance',
  overrides: 'Return value overrides',
  manufacturing_issues: 'Manufacturing issues',
} as const
type ReportName = keyof typeof bottleReports
const moneyColumns = new Set(['value', 'credit', 'baseValue', 'masterValue', 'difference'])

function TransferCheck({ session, transfer, types, locked }: { session: Session; transfer: Transfer; types: BottleType[]; locked: boolean }) {
  const client = useQueryClient()
  const [counts, setCounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(transfer.lines.map((l) => [l.sku, String(l.sent)])),
  )
  const [remark, setRemark] = useState('')
  const name = (sku: string) => types.find((t) => t.sku === sku)?.name ?? sku
  const accept = useMutation({
    mutationFn: (received: Record<string, number>) =>
      rpc<Transfer>('bottle_accept', session, { transferId: transfer.id, received, remark }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['bottle-desk'] }),
  })
  const reject = useMutation({
    mutationFn: (reason: string) => rpc<Transfer>('bottle_reject', session, { transferId: transfer.id, reason }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['bottle-desk'] }),
  })
  const parsed = Object.fromEntries(Object.entries(counts).map(([sku, v]) => [sku, Number(v)]))
  const valid = Object.values(parsed).every((n) => Number.isInteger(n) && n >= 0 && n <= 100000)
  const busy = accept.isPending || reject.isPending || locked
  return (
    <article className="report">
      <strong>
        {transfer.user} · {transfer.vehicle}
      </strong>
      <p>
        Sent {when(transfer.sentAt)} · {transfer.source} → {transfer.destination}
        {transfer.remark && ` · ${transfer.remark}`}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!valid || busy) return
          const short = transfer.lines.filter((l) => parsed[l.sku] !== l.sent)
          if (short.length && !confirm('Counted quantities differ from the transfer. Record the shortage or excess?'))
            return
          accept.mutate(parsed)
        }}
      >
        {transfer.lines.map((l) => (
          <label key={l.sku}>
            {name(l.sku)} · sent {l.sent}
            <input
              type="number"
              min={0}
              max={100000}
              step={1}
              required
              aria-label={`Counted ${name(l.sku)}`}
              value={counts[l.sku] ?? ''}
              onChange={(e) => setCounts({ ...counts, [l.sku]: e.target.value })}
            />
          </label>
        ))}
        <label>
          Remark
          <input maxLength={500} value={remark} onChange={(e) => setRemark(e.target.value)} />
        </label>
        <button type="submit" disabled={!valid || busy}>
          {accept.isPending ? 'Recording…' : 'Accept counted bottles'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            const reason = prompt('Why is this transfer being returned to the vehicle?')?.trim()
            if (reason) reject.mutate(reason.slice(0, 500))
          }}
        >
          Reject transfer
        </button>
      </form>
      {(accept.error || reject.error) && <p role="alert">{(accept.error ?? reject.error)?.message}</p>}
    </article>
  )
}

function Inspection({ session, awaiting, types, locked }: { session: Session; awaiting: { sku: string; qty: number }[]; types: BottleType[]; locked: boolean }) {
  const client = useQueryClient()
  // One ID per form keeps a retried submission from posting twice.
  const [inspectionId, renew] = useState(() => crypto.randomUUID())
  const [values, setValues] = useState<Record<string, { approved: string; rejected: string }>>({})
  const [remark, setRemark] = useState('')
  const save = useMutation({
    mutationFn: (decisions: Record<string, { approved: number; rejected: number }>) =>
      rpc('bottle_inspect', session, { inspectionId, decisions, remark }),
    onSuccess: () => {
      renew(crypto.randomUUID())
      setValues({})
      setRemark('')
      void client.invalidateQueries({ queryKey: ['bottle-desk'] })
    },
  })
  const decisions = Object.fromEntries(
    Object.entries(values)
      .map(([sku, v]) => [sku, { approved: Number(v.approved || 0), rejected: Number(v.rejected || 0) }] as const)
      .filter(([, v]) => v.approved + v.rejected > 0),
  )
  const valid =
    Object.keys(decisions).length > 0 &&
    Object.entries(decisions).every(
      ([sku, v]) =>
        Number.isInteger(v.approved) && Number.isInteger(v.rejected) && v.approved >= 0 && v.rejected >= 0 &&
        v.approved + v.rejected <= (awaiting.find((a) => a.sku === sku)?.qty ?? 0),
    )
  if (!awaiting.length) return <p>No bottles are awaiting inspection.</p>
  return (
    <form
      className="report"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid && !save.isPending && !locked) save.mutate(decisions)
      }}
    >
      <p>Only approved bottles move to the Bottle Store and become available to production.</p>
      {awaiting.map((a) => {
        const type = types.find((t) => t.sku === a.sku)
        const v = values[a.sku] ?? { approved: '', rejected: '' }
        return (
          <fieldset key={a.sku}>
            <legend>
              {type?.name ?? a.sku} · {a.qty} awaiting
            </legend>
            <label>
              Approved for reuse
              <input type="number" min={0} max={a.qty} step={1} value={v.approved}
                onChange={(e) => setValues({ ...values, [a.sku]: { ...v, approved: e.target.value } })} />
            </label>
            <label>
              Rejected
              <input type="number" min={0} max={a.qty} step={1} value={v.rejected}
                onChange={(e) => setValues({ ...values, [a.sku]: { ...v, rejected: e.target.value } })} />
            </label>
          </fieldset>
        )
      })}
      <label>
        Remark
        <input maxLength={500} value={remark} onChange={(e) => setRemark(e.target.value)} />
      </label>
      <button type="submit" disabled={!valid || save.isPending || locked}>
        {save.isPending ? 'Recording…' : 'Record inspection'}
      </button>
      {save.error && <p role="alert">{save.error.message}</p>}
    </form>
  )
}

function BaseValues({ session, types }: { session: Session; types: BottleType[] }) {
  const client = useQueryClient()
  const [edits, setEdits] = useState<Record<string, string>>({})
  const save = useMutation({
    mutationFn: (body: { sku: string; baseValue: number }) => rpc('bottle_value', session, body),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['bottle-desk'] }),
  })
  return (
    <section className="report">
      <h2>Base return values</h2>
      <p>Representatives see these values and may change them for one invoice only. Saving here changes the default for future invoices.</p>
      {types.map((t) => {
        const raw = edits[t.sku] ?? (t.baseValue / 100).toFixed(2)
        const value = cents(raw)
        return (
          <form
            key={t.sku}
            onSubmit={(e) => {
              e.preventDefault()
              if (value != null && value !== t.baseValue) save.mutate({ sku: t.sku, baseValue: value })
            }}
          >
            <label>
              {t.name} · {t.sizeMl} ml · now {money(t.baseValue)}
              <input inputMode="decimal" value={raw} onChange={(e) => setEdits({ ...edits, [t.sku]: e.target.value })} />
            </label>
            <button type="submit" disabled={value == null || value === t.baseValue || save.isPending}>
              Save value
            </button>
          </form>
        )
      })}
      {save.error && <p role="alert">{save.error.message}</p>}
    </section>
  )
}

function Returns({ session, rows, locked }: { session: Session; rows: ReturnRow[]; locked: boolean }) {
  const client = useQueryClient()
  const reverse = useMutation({
    mutationFn: (body: { returnId: string; reason: string }) => rpc('bottle_reverse', session, body),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['bottle-desk'] }),
  })
  return (
    <section className="report">
      <h2>Recent bottle returns</h2>
      <p>A reversal cancels the bottle credit and the vehicle receipt once and keeps the record.</p>
      {!rows.length && <p>No bottle returns yet.</p>}
      {rows.map((r) => (
        <article key={r.id}>
          <strong>
            {r.invoice} · {r.customer} · {money(r.credit)}
          </strong>
          <p>
            {r.user} · {r.status}
          </p>
          {r.status === 'Posted' && (
            <button
              type="button"
              disabled={reverse.isPending || locked}
              onClick={() => {
                const reason = prompt('Reason for reversing this bottle return')?.trim()
                if (reason) reverse.mutate({ returnId: r.id, reason: reason.slice(0, 500) })
              }}
            >
              Reverse
            </button>
          )}
        </article>
      ))}
      {reverse.error && <p role="alert">{reverse.error.message}</p>}
    </section>
  )
}

function Reports({ session }: { session: Session }) {
  const [name, choose] = useState<ReportName>('vehicle_stock')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const load = useMutation({
    mutationFn: () => {
      const query = new URLSearchParams({ report: name, ...(from ? { fromDate: from } : {}), ...(to ? { toDate: to } : {}) })
      return rpc<{ name: ReportName; rows: Record<string, string | number>[] }>('bottle_report?' + query, session)
    },
  })
  const rows = load.data?.name === name ? load.data.rows : undefined
  const columns = rows?.length ? Object.keys(rows[0]) : []
  return (
    <section className="report">
      <h2>Bottle reports</h2>
      <form
        className="tools"
        onSubmit={(e) => {
          e.preventDefault()
          load.mutate()
        }}
      >
        <select aria-label="Report" value={name} onChange={(e) => choose(e.target.value as ReportName)}>
          {Object.entries(bottleReports).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <label>
          From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <button type="submit" disabled={load.isPending}>
          {load.isPending ? 'Loading…' : 'Show report'}
        </button>
      </form>
      {load.error && <p role="alert">Could not load the report. Check access and retry.</p>}
      {rows?.length === 0 && <p>No rows for this report.</p>}
      {!!rows?.length && (
        <div className="desk-table">
          <table>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={JSON.stringify(row)}>
                  {columns.map((c) => (
                    <td key={c}>{moneyColumns.has(c) && typeof row[c] === 'number' ? money(row[c] as number) : String(row[c] ?? '')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export function BottleDesk({
  session,
  manager,
  warehouse,
  locked,
}: {
  session: Session
  manager: boolean
  warehouse: boolean
  locked: boolean
}) {
  const { data, error, isFetching } = useQuery({
    queryKey: ['bottle-desk', session.user],
    queryFn: () => rpc<Desk>('bottle_desk', session),
    refetchInterval: 60000,
  })
  if (error) return <p role="alert">Could not load bottle returns. Check access and retry.</p>
  if (!data) return <p role="status">{isFetching ? 'Loading bottle returns…' : ''}</p>
  if (!data.enabled) return <p>Bottle returns are not enabled. Configure Bottle Return Settings in ERPNext.</p>
  return (
    <>
      {warehouse && (
        <section className="report">
          <h2>Transfers awaiting check</h2>
          <p>Count the bottles physically. Only the counted quantity is received. Any shortage or excess is recorded.</p>
          {!data.pendingTransfers.length && <p>No transfers are waiting.</p>}
          {data.pendingTransfers.map((t) => (
            <TransferCheck key={t.id} session={session} transfer={t} types={data.types} locked={locked} />
          ))}
        </section>
      )}
      {warehouse && (
        <section className="report">
          <h2>Inspection and reuse approval</h2>
          <Inspection session={session} awaiting={data.awaitingInspection} types={data.types} locked={locked} />
        </section>
      )}
      {manager && data.canEditValues && <BaseValues session={session} types={data.types} />}
      {manager && <Returns session={session} rows={data.recentReturns} locked={locked} />}
      <Reports session={session} />
    </>
  )
}
