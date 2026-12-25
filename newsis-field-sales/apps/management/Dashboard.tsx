import { BusinessSettings, ApprovalCentre, VehicleTransfer } from './Business'
import { CollectionsDesk } from './CollectionsDesk'
import { SalesExposure } from './SalesExposure'
import { ManagementReports } from './ManagementReports'
import { SalesSetup } from './SalesSetup'
import { spreadsheet } from './report'
import { Attendance, hours, localTime } from './Attendance'
import { production } from '../../packages/environment'
import { DeviceActions } from './DeviceActions'
import { Transfer } from './StockActions'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table'
import { useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Printer,
  Power,
  RefreshCw,
  Search,
  MapPinned,
} from 'lucide-react'
import { rpc, type Session } from '../../packages/client'
type RecordRow = Record<string, unknown>
type DashboardData = { asOf: string; postingEnabled?: boolean } & Record<string, RecordRow[]>
const sections = {
  transactions: 'Sales activity',
  routes: 'Routes',
  sessions: 'Attendance',
  visits: 'Visits',
  stock: 'Van stock',
  collections: 'Collections',
  receivables: 'Receivables',
  settlements: 'Settlements',
  devices: 'Devices',
  incidents: 'Sync issues',
}
const finance = ['total', 'amount', 'outstanding', 'difference', 'cash', 'expected', 'target']
function format(k: string, v: unknown) {
  if (v == null) return '—'
  if (finance.includes(k))
    return 'LKR ' + (Number(v) / 100).toLocaleString('en-LK', { minimumFractionDigits: 2 })
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}
function exportRows(rows: RecordRow[], keys: string[]) {
  const cell = (v: string) => '"' + (/^[=+@\-\t\r]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"'
  const blob = new Blob(
    [
      '\uFEFF' +
        [keys, ...rows.map((row) => keys.map((k) => format(k, row[k])))]
          .map((row) => row.map(cell).join(','))
          .join('\r\n'),
    ],
    { type: 'text/csv;charset=utf-8' },
  )
  save(blob, 'csv')
}
function save(blob: Blob, extension: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'newsis-report.' + extension
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
const features = tableFeatures({})
const helper = createColumnHelper<typeof features, RecordRow>()
const fmt = (k: string) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (x) => x.toUpperCase())
const nextAction = (row: RecordRow) =>
  row.method === 'Card'
    ? []
    : row.status === 'Cleared'
      ? row.method === 'Cheque'
        ? ['Bounced']
        : []
      : row.method === 'Bank'
        ? ['Cleared', 'Cancelled']
        : row.status === 'Received'
          ? ['Pending deposit', 'Cancelled']
          : row.status === 'Pending deposit'
            ? ['Deposited', 'Cancelled']
            : ['Cleared', 'Bounced']
export default function Dashboard({ session, logout }: { session: Session; logout: () => Promise<void> }) {
  const client = useQueryClient()
  const setupPanel = useRef<HTMLDetailsElement>(null)
  function openSalesSetup() {
    const panel = setupPanel.current
    if (!panel) return
    panel.open = true
    panel.querySelector('summary')?.focus()
    panel.scrollIntoView({ block: 'start' })
  }
  const allows = (role: string) => session.roles.includes(role) || session.roles.includes('System Manager')
  const manager = allows('Field Sales Manager')
  const accounts = allows('Field Accounts Officer')
  const warehouse = allows('Field Warehouse Officer')
  const admin = production && session.user === 'Administrator'
  const permitted = (section: string) =>
    manager ||
    (section === 'stock'
      ? warehouse
      : accounts && ['transactions', 'receivables', 'collections', 'settlements'].includes(section))
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['dashboard', session.user],
    queryFn: () => rpc<DashboardData>('dashboard', session),
    refetchInterval: 60000,
    retry: 1,
  })
  const locked = production && data?.postingEnabled !== true
  const [key, tab] = useState<keyof typeof sections>(permitted('transactions') ? 'transactions' : 'stock'),
    [q, filter] = useState(''),
    [page, go] = useState(0),
    [sort, order] = useState(''),
    [desc, reverse] = useState(false),
    [days, period] = useState(1)
  const [notice, notify] = useState('')
  const action = useMutation({
    mutationFn: ({ method, body }: { method: string; body: RecordRow }) => rpc(method, session, body),
    onSuccess: () => client.invalidateQueries({ queryKey: ['dashboard'] }),
  })
  function submit(method: string, body: RecordRow) {
    if (confirm('Confirm ' + body.status + ' for ' + body.id + '?')) action.mutate({ method, body })
  }
  const from = Math.floor((Date.now() + 19800000) / 86400000) * 86400000 - 19800000 - (days - 1) * 86400000
  const rows = useMemo(() => {
    let raw = data?.[key] || []
    if (key === 'routes' && data)
      raw = raw.map((r) => {
        const visits = data.visits.filter((v) => v.user === r.user && Date.parse(String(v.arrival)) >= from)
        const sales = data.transactions.filter(
          (v) => v.user === r.user && v.type === 'sale' && Date.parse(String(v.createdAt)) >= from,
        )
        const gross = sales.reduce((n, v) => n + Number(v.amount), 0)
        return {
          ...r,
          visited: new Set(visits.map((v) => v.customerId)).size,
          invoices: sales.length,
          total: gross,
        }
      })
    if (key === 'sessions')
      raw = raw.map((r) => ({
        ...r,
        hours: hours(r.startedAt, r.endedAt, data?.asOf),
      }))
    return raw
      .filter((r) => Object.values(r).join(' ').toLowerCase().includes(q.toLowerCase()))
      .sort(
        (a, b) =>
          String(a[sort]).localeCompare(String(b[sort]), undefined, { numeric: true }) * (desc ? -1 : 1),
      )
  }, [data, key, q, sort, desc, from])
  const fields = useMemo(
    () =>
      Object.keys(rows[0] || {}).filter(
        (k) => (key !== 'sessions' || k !== 'id') && (key !== 'devices' || k !== 'revision'),
      ),
    [rows, key],
  )
  const columns = useMemo(
    () =>
      helper.columns(fields.map((k) => helper.accessor((r) => format(k, r[k]), { id: k, header: fmt(k) }))),
    [fields],
  )
  const part = useMemo(() => rows.slice(page * 15, page * 15 + 15), [page, rows])
  const t = useTable({ data: part, features, columns })
  const visits = data?.visits.filter((v) => Date.parse(String(v.arrival)) >= from) ?? []
  const sales = (data?.transactions || []).filter(
    (r) => r.type === 'sale' && Date.parse(String(r.createdAt)) >= from,
  )
  const total = sales.reduce((n, r) => n + Number(r.amount), 0)
  const summary = [
    ['Sales', format('total', total)],
    ['Invoices', sales.length],
    ['Active shifts', data?.sessions.filter((s) => !s.endedAt).length ?? 0],
    [
      'Reported sale outcomes',
      visits.length
        ? Math.round((100 * visits.filter((v) => v.outcome === 'sale').length) / visits.length) + '%'
        : '—',
    ],
  ]
  return (
    <main className="office">
      <header>
        <img src="/wordmark.png" alt="NEWSIS" />
        <strong>Sales management</strong>
        <button type="button" onClick={() => logout()}>
          <Power />
          Sign out
        </button>
      </header>
      {error && <p role="alert">{error.message}</p>}
      {!data && !error && <p role="status">Loading reports…</p>}
      {data && (
        <>
          <div className="tools">
            <h1>Field overview</h1>
            <select aria-label="Sales period" value={days} onChange={(e) => period(Number(e.target.value))}>
              <option value={1}>Today</option>
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
            </select>
            <button type="button" disabled={isFetching} onClick={() => refetch()}>
              <RefreshCw />
              Refresh
            </button>
          </div>
          <p>
            Updated {new Date(data.asOf).toLocaleString('en-GB', { timeZone: 'Asia/Colombo' })} · Colombo time
            · {production ? 'Live ERPNext' : 'Training'}
          </p>
          {production && (
            <p className="device-notice">
              Live ERPNext · {admin ? 'Administrator · All management roles' : 'Sales management'}
              {admin &&
                locked &&
                ' · Posting is disabled. Stock movements, corrections and collection changes are locked.'}
            </p>
          )}
          {manager && production && <SalesSetup session={session} panelRef={setupPanel} />}
          {manager && <BusinessSettings session={session} />}
          <ApprovalCentre session={session} />
          {manager && <ManagementReports session={session} />}
          {manager && <SalesExposure session={session} />}
          {(accounts || manager) && key === 'collections' && (
            <CollectionsDesk session={session} locked={locked} holdsOnly={!accounts} />
          )}
          {warehouse && key === 'stock' && !locked && (
            <VehicleTransfer session={session} stock={data.stock} />
          )}
          <section className="stats">
            {summary
              .filter((_, i) => manager || (accounts && i < 2))
              .map(([k, v]) => (
                <article key={k}>
                  {k}
                  <strong>{v}</strong>
                </article>
              ))}
          </section>
          <nav>
            {(Object.keys(sections) as (keyof typeof sections)[]).filter(permitted).map((k) => (
              <button
                type="button"
                key={k}
                aria-pressed={key === k}
                onClick={() => {
                  notify('')
                  tab(k)
                  go(0)
                  filter('')
                  order('')
                }}
              >
                {sections[k]}
              </button>
            ))}
          </nav>
          <section className="report">
            <div className="tools">
              <h2>{sections[key]}</h2>
              <label>
                <Search />
                <input
                  type="search"
                  aria-label="Filter records"
                  placeholder="Search records"
                  value={q}
                  onChange={(e) => {
                    filter(e.target.value)
                    go(0)
                  }}
                />
              </label>
              <button type="button" onClick={() => exportRows(rows, fields)} disabled={!rows.length}>
                <Download />
                CSV
              </button>
              <button
                type="button"
                disabled={!rows.length}
                onClick={() => {
                  const values = rows.map((row) =>
                    fields.map((k) => {
                      const v = row[k]
                      return typeof v === 'number' ? (finance.includes(k) ? v / 100 : v) : format(k, v)
                    }),
                  )
                  save(
                    spreadsheet([
                      fields.map((k) => (finance.includes(k) ? fmt(k) + ' (LKR)' : fmt(k))),
                      ...values,
                    ]),
                    'ods',
                  )
                }}
              >
                Spreadsheet
              </button>
              <button type="button" onClick={() => window.print()}>
                <Printer />
                Print
              </button>
            </div>
            {key === 'visits' && <VisitMap rows={rows} />}
            {key === 'incidents' && (
              <p className="device-notice">
                Latest validation failure per device in the last seven days. Check the assignment, price and
                stock with the salesperson. Correct the cause and retry the original record on that device.
                Offline failures appear only on the device.
              </p>
            )}
            {key === 'devices' && notice && (
              <p className="device-notice" role="status">
                {notice}
              </p>
            )}
            {key !== 'devices' && action.error && <p role="alert">{action.error.message}</p>}
            {!rows.length ? (
              <p>No matching records.</p>
            ) : (
              <>
                <div className="roll">
                  <table className={key === 'devices' || key === 'sessions' ? 'devices' : undefined}>
                    <thead>
                      {t.getHeaderGroups().map((g) => (
                        <tr key={g.id}>
                          {g.headers.map((h) => (
                            <th key={h.id}>
                              <button
                                type="button"
                                onClick={() => {
                                  order(h.id)
                                  reverse(sort === h.id ? !desc : false)
                                  go(0)
                                }}
                              >
                                <t.FlexRender header={h} />
                                {sort === h.id ? (desc ? ' ↓' : ' ↑') : ''}
                              </button>
                            </th>
                          ))}
                          <th>{key === 'devices' ? 'Action' : 'Details'}</th>
                        </tr>
                      ))}
                    </thead>
                    <tbody>
                      {t.getRowModel().rows.map((r) => {
                        const item = r.original
                        return (
                          <tr key={key + (key === 'sessions' ? String(item.id) : JSON.stringify(item))}>
                            {r.getAllCells().map((c) => (
                              <td key={c.id}>
                                {key === 'devices' && c.column.id === 'status' ? (
                                  <span className="device-state" data-state={item.status}>
                                    {String(item.status)}
                                  </span>
                                ) : key === 'sessions' && ['startedAt', 'endedAt'].includes(c.column.id) ? (
                                  localTime(item[c.column.id])
                                ) : (
                                  String(c.getValue())
                                )}
                              </td>
                            ))}
                            <td>
                              {key === 'sessions' && manager ? (
                                <Attendance row={item} session={session} />
                              ) : key === 'devices' && manager ? (
                                <DeviceActions
                                  item={item}
                                  devices={data.devices}
                                  routes={data.routes}
                                  openSetup={production ? openSalesSetup : undefined}
                                  session={session}
                                  notify={notify}
                                  review={(id) => {
                                    filter(id)
                                    go(0)
                                  }}
                                />
                              ) : (
                                <details>
                                  <summary>Review</summary>
                                  {fields.map((k) => (
                                    <p key={k}>
                                      {fmt(k)} · {format(k, item[k])}
                                    </p>
                                  ))}
                                  {key === 'visits' && (
                                    <a
                                      target="_blank"
                                      rel="noreferrer"
                                      href={
                                        'https://maps.google.com/?q=' +
                                        Number(item.latitude) +
                                        ',' +
                                        Number(item.longitude)
                                      }
                                    >
                                      <MapPinned />
                                      View location
                                    </a>
                                  )}
                                  {key === 'stock' && warehouse && (
                                    <Transfer
                                      locked={locked}
                                      key={String(item.warehouse) + String(item.sku)}
                                      warehouse={String(item.warehouse)}
                                      sku={String(item.sku)}
                                      session={session}
                                    />
                                  )}
                                  {key === 'settlements' &&
                                    (!production || admin) &&
                                    manager &&
                                    item.status === 'Review' &&
                                    !item.adjustment &&
                                    Object.keys(item.variance ?? {}).length > 0 && (
                                      <button
                                        type="button"
                                        disabled={locked || action.isPending}
                                        onClick={() => {
                                          const reason = prompt(
                                            'Explain the confirmed stock discrepancy after recounting the vehicle.',
                                          )?.trim()
                                          if (
                                            reason &&
                                            confirm('Submit the stock reconciliation for this settlement?')
                                          )
                                            action.mutate({
                                              method: 'approve_adjustment',
                                              body: { sessionId: item.sessionId, reason },
                                            })
                                        }}
                                      >
                                        Approve correction
                                      </button>
                                    )}
                                  {key === 'collections' &&
                                    accounts &&
                                    item.method !== 'Cash' &&
                                    ['Received', 'Pending deposit', 'Deposited', 'Cleared'].includes(
                                      String(item.status),
                                    ) &&
                                    nextAction(item).map((status) => (
                                      <button
                                        type="button"
                                        key={status}
                                        disabled={locked || action.isPending}
                                        onClick={() => submit('verify_collection', { id: item.id, status })}
                                      >
                                        {status}
                                      </button>
                                    ))}
                                </details>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="tools">
                  <span>
                    {page * 15 + 1}–{Math.min(page * 15 + 15, rows.length)} of {rows.length}
                  </span>
                  <button
                    type="button"
                    aria-label="Previous page"
                    disabled={page === 0}
                    onClick={() => go(page - 1)}
                  >
                    <ChevronLeft />
                  </button>
                  <button
                    type="button"
                    aria-label="Next page"
                    disabled={(page + 1) * 15 >= rows.length}
                    onClick={() => go(page + 1)}
                  >
                    <ChevronRight />
                  </button>
                </div>
              </>
            )}
          </section>
        </>
      )}
    </main>
  )
}

function VisitMap({ rows }: { rows: RecordRow[] }) {
  const points = rows.filter((r) => typeof r.latitude === 'number' && typeof r.longitude === 'number')
  if (!points.length) return null
  const xs = points.map((r) => Number(r.longitude))
  const ys = points.map((r) => Number(r.latitude))
  const x = Math.min(...xs),
    y = Math.min(...ys)
  const width = Math.max(...xs) - x,
    height = Math.max(...ys) - y
  const scale = Math.min(560 / (width || 1e-8), 240 / (height || 1e-8))
  return (
    <details>
      <summary>Visit locations · {points.length} stops</summary>
      <p>North is up. Select a pin to open its location in Google Maps.</p>
      <svg viewBox="0 0 600 280" width="100%" aria-label="Visit locations">
        <title>Visit locations</title>
        <rect width="600" height="280" fill="#eef5f2" />
        {points.map((r, i) => (
          <a
            key={String(r.user) + String(r.arrival) + String(r.customerId)}
            href={`https://maps.google.com/?q=${ys[i]},${xs[i]}`}
            target="_blank"
            rel="noreferrer"
          >
            <title>
              {String(r.customerId)} · {String(r.user)} · {String(r.outcome)}
            </title>
            <circle
              cx={300 + (xs[i] - x - width / 2) * scale}
              cy={140 - (ys[i] - y - height / 2) * scale}
              r="7"
              fill={r.outcome === 'sale' ? '#00644a' : '#853d29'}
              stroke="white"
            />
          </a>
        ))}
      </svg>
    </details>
  )
}
