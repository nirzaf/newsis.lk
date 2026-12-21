import { Transfer } from './StockActions'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table'
import { useMemo, useState } from 'react'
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
type DashboardData = { asOf: string } & Record<string, RecordRow[]>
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
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'newsis-report.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
const features = tableFeatures({})
const helper = createColumnHelper<typeof features, RecordRow>()
const fmt = (k: string) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (x) => x.toUpperCase())
const nextAction = (row: RecordRow) =>
  row.method === 'Bank'
    ? ['Cleared', 'Cancelled']
    : row.status === 'Received'
      ? ['Pending deposit', 'Cancelled']
      : row.status === 'Pending deposit'
        ? ['Deposited', 'Cancelled']
        : ['Cleared', 'Bounced']
export default function Dashboard({ session, logout }: { session: Session; logout: () => Promise<void> }) {
  const client = useQueryClient()
  const allows = (role: string) => session.roles.includes(role) || session.roles.includes('System Manager')
  const manager = allows('Field Sales Manager')
  const accounts = allows('Field Accounts Officer')
  const warehouse = allows('Field Warehouse Officer')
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
  const [key, tab] = useState<keyof typeof sections>(permitted('transactions') ? 'transactions' : 'stock'),
    [q, filter] = useState(''),
    [page, go] = useState(0),
    [sort, order] = useState(''),
    [desc, reverse] = useState(false),
    [days, period] = useState(1)
  const action = useMutation({
    mutationFn: ({ method, body }: { method: string; body: RecordRow }) => rpc(method, session, body),
    onSuccess: () => client.invalidateQueries({ queryKey: ['dashboard'] }),
  })
  function submit(method: string, body: RecordRow) {
    if (confirm('Confirm ' + body.status + ' for ' + (body.deviceId || body.id) + '?'))
      action.mutate({ method, body })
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
        hours: r.endedAt
          ? ((Date.parse(String(r.endedAt)) - Date.parse(String(r.startedAt))) / 3600000).toFixed(2)
          : 'Active',
      }))
    return raw
      .filter((r) => Object.values(r).join(' ').toLowerCase().includes(q.toLowerCase()))
      .sort(
        (a, b) =>
          String(a[sort]).localeCompare(String(b[sort]), undefined, { numeric: true }) * (desc ? -1 : 1),
      )
  }, [data, key, q, sort, desc, from])
  const fields = useMemo(() => Object.keys(rows[0] || {}), [rows])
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
      'Visits with a sale',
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
            · Pilot
          </p>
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
              <button type="button" onClick={() => window.print()}>
                <Printer />
                Print
              </button>
            </div>
            {action.error && <p role="alert">{action.error.message}</p>}
            {!rows.length ? (
              <p>No matching records.</p>
            ) : (
              <>
                <div className="roll">
                  <table>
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
                          <th>Details</th>
                        </tr>
                      ))}
                    </thead>
                    <tbody>
                      {t.getRowModel().rows.map((r) => {
                        const item = r.original
                        return (
                          <tr key={key + JSON.stringify(item)}>
                            {r.getAllCells().map((c) => (
                              <td key={c.id}>{String(c.getValue())}</td>
                            ))}
                            <td>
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
                                {key === 'devices' && manager && item.status !== 'Revoked' && (
                                  <button
                                    type="button"
                                    disabled={action.isPending}
                                    onClick={() =>
                                      submit('device_status', {
                                        deviceId: item.deviceId,
                                        status: item.status === 'Active' ? 'Revoked' : 'Active',
                                      })
                                    }
                                  >
                                    {item.status === 'Active' ? 'Revoke' : 'Approve'}
                                  </button>
                                )}
                                {key === 'stock' && warehouse && (
                                  <Transfer
                                    key={String(item.warehouse) + String(item.sku)}
                                    warehouse={String(item.warehouse)}
                                    sku={String(item.sku)}
                                    session={session}
                                  />
                                )}
                                {key === 'settlements' &&
                                  manager &&
                                  item.status === 'Review' &&
                                  !item.adjustment &&
                                  Object.keys(item.variance ?? {}).length > 0 && (
                                    <button
                                      type="button"
                                      disabled={action.isPending}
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
                                  ['Received', 'Pending deposit', 'Deposited'].includes(
                                    String(item.status),
                                  ) &&
                                  nextAction(item).map((status) => (
                                    <button
                                      type="button"
                                      key={status}
                                      disabled={action.isPending}
                                      onClick={() => submit('verify_collection', { id: item.id, status })}
                                    >
                                      {status}
                                    </button>
                                  ))}
                              </details>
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
