import { useMemo, useState } from 'react'
import {
  ageing,
  basisPoints,
  deviceTotals,
  monthToDate,
  outstanding,
  postedTotals,
  salesDay,
  validPeriod,
  type Period,
} from '../../../packages/reporting'
import { Empty, Find, labels, money, Row, Title, useDesk, when } from './desk'

const percent = (bps?: number) => (bps === undefined ? '—' : `${(bps / 100).toFixed(2)}%`)
const amount = (value?: number) => (value === undefined ? '—' : money(value))
type Local = ReturnType<typeof deviceTotals>
type Posted = ReturnType<typeof postedTotals>

function Amounts({ label, sales, collections }: { label: string; sales: number; collections: number }) {
  return (
    <div className="nf-summary">
      <div>
        <small>{label} sales</small>
        <strong>{money(sales)}</strong>
      </div>
      <div>
        <small>{label} collections</small>
        <strong>{money(collections)}</strong>
      </div>
    </div>
  )
}

function Snapshot() {
  const { state, demo } = useDesk()
  if (demo) return <small>Practice data · No ERPNext postings</small>
  return (
    <small>
      {state.downloadedAt ? `Downloaded ${when(state.downloadedAt)}` : 'Download unavailable'}
      {state.report && (
        <>
          {' '}
          · Posting dates {state.report.start} to {state.report.end}
        </>
      )}
    </small>
  )
}

function Target({ sales }: { sales?: number }) {
  const { state } = useDesk()
  const target = state.policy?.target
  if (!target) return <small>No monthly target configured.</small>
  return (
    <div>
      <div className="nf-row">
        <small>Monthly target · {money(target)}</small>
        <strong>{sales === undefined ? '—' : percent(basisPoints(sales, target))}</strong>
      </div>
      {sales !== undefined && (
        <progress
          aria-label="Monthly target progress"
          style={{ width: '100%', height: 8 }}
          max={target}
          value={Math.max(0, Math.min(target, sales))}
        />
      )}
      {(state.routes?.length ?? 0) > 1 && <small>This route’s contribution to your target</small>}
    </div>
  )
}

function recorded(local: Local) {
  return { sales: local.sales, collections: local.cash + local.other }
}

export function DashboardSummary() {
  const { state, queue, go, demo } = useDesk()
  const today = salesDay()
  const activity = useMemo(() => {
    if (state.readOnly) return
    const date = { start: today, end: today }
    const month = monthToDate(today)
    const local = deviceTotals(state, queue, date)
    const monthly = !demo && postedTotals(state.report, month)
    const daily = monthly && postedTotals(state.report, date)
    if (daily && monthly) return { local, daily, monthly, posted: true }
    return {
      local,
      daily: recorded(local),
      posted: false,
      monthly: recorded(deviceTotals(state, queue, month)),
    }
  }, [state, queue, demo, today])
  if (!activity) return null
  const { daily, monthly, posted, local } = activity
  return (
    <section className="nf-card nf-stack" aria-label="Sales overview">
      <div className="nf-row">
        <h2>{posted ? 'ERPNext · Net sales' : 'Device activity'}</h2>
        <button className="nf-link" type="button" onClick={() => go('Reports')}>
          Reports
        </button>
      </div>
      <Amounts label="Today’s" {...daily} />
      <Amounts label="Monthly" {...monthly} />
      <Target sales={posted || demo ? monthly.sales : undefined} />
      <div className="nf-row">
        <small>{demo ? 'Practice' : 'Downloaded'} route outstanding</small>
        <strong>{amount(outstanding(state))}</strong>
      </div>
      <small>
        Today on device · {local.productiveCalls} productive calls · {local.visits} visits (provisional)
      </small>
      {!posted && <small>Recorded before returns, including unverified collections.</small>}
      {local.pending > 0 && <small>{local.pending} sales or collections awaiting sync today</small>}
      <Snapshot />
    </section>
  )
}

function Summary({ posted, local, period }: { posted: Posted; local: Local; period: Period }) {
  const { state, demo } = useDesk()
  const days = state.report?.days.filter((d) => d.date >= period.start && d.date <= period.end)
  return (
    <>
      {!demo && (
        <section className="nf-card nf-stack">
          <h2>ERPNext · Posting dates</h2>
          {posted ? (
            <>
              <Amounts label="Posted" {...posted} />
              <small>
                {posted.invoices} submitted invoices · Sales include credit notes. Collections include only
                posted receipts.
              </small>
            </>
          ) : (
            <p>Full period unavailable. Sync or choose dates within the downloaded report.</p>
          )}
          <Snapshot />
        </section>
      )}
      <section className="nf-card nf-stack">
        <h2>{demo ? 'Practice' : 'This device'} · Recorded dates</h2>
        <Amounts label="Recorded" {...recorded(local)} />
        <small>
          Cash {money(local.cash)} · Other {money(local.other)} · {local.pending} awaiting sync
        </small>
        <p>
          Device totals include synced records and unverified payments, before returns. Don’t add them to
          posted totals.
        </p>
      </section>
      {posted && !!days?.length && (
        <section className="nf-list" aria-label="Daily postings">
          {days.map((d) => (
            <Row
              key={d.date}
              label={d.date}
              detail={`Sales ${money(d.sales)} · Collections ${money(d.collections)}`}
            />
          ))}
        </section>
      )}
    </>
  )
}

function Indicators({ posted, local }: { posted: Posted; local: Local }) {
  const { state } = useDesk()
  const products = new Map(state.products.map((p) => [p.sku, p.name]))
  return (
    <>
      <p>
        Provisional definitions pending management approval. Device figures include unsynced activity and
        exclude free items.
      </p>
      <section className="nf-list">
        <Row
          label="Productive calls"
          detail={
            state.report?.productiveCall === 'invoice'
              ? 'One per invoice with a billed item'
              : 'One per outlet per day with a billed item'
          }
          side={<strong>{local.productiveCalls}</strong>}
        />
        <Row
          label="SKUs per productive call"
          detail="Mean distinct billed items"
          side={<strong>{local.skusPerCall?.toFixed(2) ?? '—'}</strong>}
        />
        <Row label="Outlet visits" detail="Recorded visit outcomes" side={<strong>{local.visits}</strong>} />
        <Row
          label="Productive outlets"
          detail="Distinct outlets with a billed item"
          side={<strong>{local.productiveOutlets}</strong>}
        />
        <Row
          label="Effective coverage"
          detail={
            state.report?.coverage === 'visited'
              ? 'Visited ÷ assigned outlets'
              : 'Productive ÷ assigned outlets'
          }
          side={<strong>{percent(local.coverage)}</strong>}
        />
        <Row
          label="Discount utilisation"
          detail="Discounted ÷ billed lines"
          side={<strong>{percent(local.utilisation)}</strong>}
        />
        <Row
          label="Cancellation ratio"
          detail={
            posted
              ? `ERPNext · ${posted.cancelled} cancelled of ${posted.invoices + posted.cancelled} invoices`
              : 'ERPNext posting data unavailable'
          }
          side={
            <strong>
              {percent(posted && basisPoints(posted.cancelled, posted.invoices + posted.cancelled))}
            </strong>
          }
        />
      </section>
      <h2>Item reach</h2>
      <section className="nf-list">
        {local.reach.map((r) => (
          <Row
            key={r.sku}
            label={products.get(r.sku) ?? r.sku}
            detail={r.sku}
            side={
              <strong>
                {r.outlets} {r.outlets === 1 ? 'outlet' : 'outlets'}
              </strong>
            }
          />
        ))}
        {!local.reach.length && <Empty>No billed items on this device.</Empty>}
      </section>
    </>
  )
}

function History({ local, visits }: { local: Local; visits: boolean }) {
  const { state } = useDesk()
  const [query, setQuery] = useState('')
  const names = new Map(state.customers.map((c) => [c.id, c.name]))
  const rows = local.history.filter((event) =>
    visits
      ? event.type === 'visit' &&
        names.get(event.customerId)?.toLowerCase().includes(query.trim().toLowerCase())
      : event.type !== 'visit',
  )
  return (
    <>
      <p>This device · Most recent first · Sri Lanka time</p>
      {visits && <Find label="Filter visits by customer" value={query} change={setQuery} />}
      <section className="nf-list">
        {rows.map((event) =>
          event.type === 'visit' ? (
            <Row
              key={event.id}
              label={names.get(event.customerId) ?? 'Outlet'}
              detail={`${labels[event.outcome]} · ${when(event.arrival)} – ${when(event.createdAt)}`}
              side={<small>{event.status}</small>}
            />
          ) : (
            <Row
              key={event.id}
              label={event.type === 'checkin' ? 'Duty on' : 'Duty off'}
              detail={when(event.createdAt)}
              side={<small>{event.status}</small>}
            />
          ),
        )}
        {!rows.length && <Empty>No matching records on this device.</Empty>}
      </section>
    </>
  )
}

function Ageing() {
  const { state } = useDesk()
  const [bucket, select] = useState('')
  const [query, search] = useState('')
  const snapshot = useMemo(() => ageing(state), [state])
  if (!snapshot) return <Empty>Sync to download route balances.</Empty>
  const rows = snapshot.rows.filter(
    (r) =>
      (!bucket || String(r.index) === bucket) &&
      `${r.reference} ${r.customer}`.toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <>
      <section className="nf-card nf-stack">
        <div className="nf-row">
          <h2>Route outstanding</h2>
          <strong>{money(snapshot.total)}</strong>
        </div>
        <Snapshot />
        <small>Days past due as of {snapshot.asOf}. Local payments do not change these balances.</small>
        {snapshot.buckets.map((b) => (
          <div key={b.label} className="nf-row">
            <span>{b.label}</span>
            <strong>{money(b.amount)}</strong>
          </div>
        ))}
        {!!snapshot.difference && (
          <p role="alert">
            Customer and invoice totals differ by {money(snapshot.difference)}. Refresh and review with
            accounts.
          </p>
        )}
      </section>
      <label>
        Ageing band
        <select value={bucket} onChange={(e) => select(e.target.value)}>
          <option value="">All open invoices</option>
          {snapshot.buckets.map((b, i) => (
            <option key={b.label} value={i}>
              {b.label}
            </option>
          ))}
        </select>
      </label>
      <Find label="Find customer or invoice" value={query} change={search} />
      <section className="nf-list">
        {rows.map((r) => (
          <Row
            key={r.id}
            label={r.customer ?? 'Outlet'}
            detail={`${r.reference} · ${r.due ? `Due ${r.due}` : 'No due date'}`}
            side={<strong>{money(r.amount)}</strong>}
          />
        ))}
        {!rows.length && <Empty>No matching open invoices.</Empty>}
      </section>
    </>
  )
}

export function Reports() {
  const { state, queue, demo } = useDesk()
  const today = salesDay()
  const [view, change] = useState('Summary')
  const [period, setPeriod] = useState<Period>(() => monthToDate(today))
  const valid = validPeriod(period) && period.end <= today
  const local = useMemo(
    () => (valid && !state.readOnly && view !== 'Ageing' ? deviceTotals(state, queue, period) : undefined),
    [valid, state, queue, period, view],
  )
  if (state.readOnly) return null
  const posted = demo ? undefined : postedTotals(state.report, period)
  return (
    <>
      <Title back sub={`${state.salesperson} · ${state.route}`}>
        Reports
      </Title>
      <div className="nf-stack">
        <section className="nf-card nf-stack">
          <label>
            Report
            <select value={view} onChange={(e) => change(e.target.value)}>
              <optgroup label="Performance">
                <option>Summary</option>
                <option>KPIs</option>
              </optgroup>
              <optgroup label="Route">
                <option>Attendance history</option>
                <option>Visit history</option>
                <option>Ageing</option>
              </optgroup>
            </select>
          </label>
          {view !== 'Ageing' && (
            <>
              <div className="nf-pair">
                <button
                  type="button"
                  className="nf-secondary"
                  onClick={() => setPeriod({ start: today, end: today })}
                >
                  Today
                </button>
                <button type="button" className="nf-secondary" onClick={() => setPeriod(monthToDate(today))}>
                  This month
                </button>
              </div>
              <div className="nf-pair">
                <label>
                  From
                  <input
                    type="date"
                    value={period.start}
                    max={today}
                    onChange={(e) => setPeriod({ ...period, start: e.target.value })}
                  />
                </label>
                <label>
                  Through
                  <input
                    type="date"
                    value={period.end}
                    max={today}
                    onChange={(e) => setPeriod({ ...period, end: e.target.value })}
                  />
                </label>
              </div>
              {!valid && <p role="alert">Choose a start and end in order, through today.</p>}
            </>
          )}
        </section>
        {view === 'Ageing' ? (
          <Ageing />
        ) : (
          local &&
          (view === 'Summary' ? (
            <Summary local={local} posted={posted} period={period} />
          ) : view === 'KPIs' ? (
            <Indicators local={local} posted={posted} />
          ) : (
            <History key={view} local={local} visits={view === 'Visit history'} />
          ))
        )}
      </div>
    </>
  )
}
