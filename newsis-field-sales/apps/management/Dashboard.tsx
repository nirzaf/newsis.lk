import { navigation, pages, Workspace, type Page } from './Workspace'
import { BusinessSettings, ApprovalCentre, VehicleTransfer } from './Business'
import { CollectionsDesk } from './CollectionsDesk'
import { SalesExposure } from './SalesExposure'
import { BottleDesk } from './BottleDesk'
import { ExpenseDesk } from './ExpenseDesk'
import { SupervisorReports } from './SupervisorReports'
import { ManagementReports } from './ManagementReports'
import { SalesSetup } from './SalesSetup'
import { spreadsheet } from './report'
import { Attendance, hours, localTime } from './Attendance'
import { production } from '../../packages/environment'
import { DeviceActions } from './DeviceActions'
import { Transfer } from './StockActions'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Printer,
  CalendarDays,
  Banknote,
  ReceiptText,
  Users,
  Target,
  Sheet,
  ArrowDown,
  ArrowUp,
  Inbox,
  SearchX,
  RefreshCw,
  Search,
  MapPinned,
} from 'lucide-react'
import { rpc, type Session } from '../../packages/client'
type RecordRow = Record<string, unknown>
type DashboardData = { asOf: string; postingEnabled?: boolean; expenseAvailable?: boolean } & Record<string, RecordRow[]>
const metrics = [Banknote, ReceiptText, Users, Target]
const panelPages: Page[] = ['approvals', 'reports', 'exposure', 'setup', 'business', 'bottles', 'expenses']
// Keep technical IDs searchable and exportable. Review always shows the full row.
const registerColumns: Partial<Record<Page, string[]>> = {
  transactions: ['reference', 'customerId', 'user', 'type', 'amount', 'createdAt', 'status'],
  collections: ['reference', 'user', 'method', 'amount', 'status'],
  settlements: ['user', 'createdAt', 'cash', 'expected', 'difference', 'status'],
  visits: ['customerId', 'user', 'arrival', 'outcome', 'distance', 'exception'],
}
const columnLabels: Record<string, string> = {
  id: 'ID',
  user: 'Representative',
  deviceId: 'Device ID',
  sessionId: 'Session ID',
  createdAt: 'Recorded',
  customerId: 'Customer',
  sku: 'SKU',
  hrSync: 'HR sync',
}
const finance = ['total', 'amount', 'outstanding', 'difference', 'cash', 'expected', 'target']
function format(k: string, v: unknown) {
  if (v == null) return '—'
  if (finance.includes(k))
    return 'LKR ' + (Number(v) / 100).toLocaleString('en-LK', { minimumFractionDigits: 2 })
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}
function displayField(row: RecordRow, field: string) {
  if (field === 'type' && row.type === 'sale') return 'Sales Invoice'
  if (field === 'type' && row.type === 'order') {
    // Older rows lack the flag needed to distinguish legacy Special Orders.
    if (row.special === true) return 'Legacy Special Order'
    return row.special === false ? 'Pre Order' : 'Order'
  }
  return format(field, row[field])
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
const fmt = (k: string) =>
  columnLabels[k] ?? k.replace(/([A-Z])/g, ' $1').replace(/^./, (x) => x.toUpperCase())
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
  const allows = (role: string) => session.roles.includes(role) || session.roles.includes('System Manager')
  const manager = allows('Field Sales Manager')
  const accounts = allows('Field Accounts Officer')
  const warehouse = allows('Field Warehouse Officer')
  const admin = production && session.user === 'Administrator'
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['dashboard', session.user],
    queryFn: () => rpc<DashboardData>('dashboard', session),
    refetchInterval: 60000,
    retry: 1,
  })
  const groups = navigation(manager, accounts, warehouse, data?.expenseAvailable === true)
  const locked = production && data?.postingEnabled !== true
  const directReports = manager && typeof window !== 'undefined' && window.location.hash === '#supervisor-reports'
  const [supervisor, showSupervisor] = useState(directReports)
  const [key, tab] = useState<Page>(directReports ? 'reports' : groups[0].items[0]),
    [q, filter] = useState(''),
    [requestedPage, go] = useState(0),
    [sort, order] = useState(''),
    [desc, reverse] = useState(false),
    [days, period] = useState(1)
  const [notice, notify] = useState('')
  const fromDevice = useRef(false)
  useEffect(() => {
    if (key === 'setup' && fromDevice.current) {
      fromDevice.current = false
      document.getElementById('tab-setup')?.focus()
    }
  }, [key])
  const isRegister = !panelPages.includes(key)
  const overview = groups[0].items.includes(key)
  function select(next: Page) {
    if (next === key) return
    notify('')
    tab(next)
    go(0)
    filter('')
    order('')
    reverse(false)
  }
  const action = useMutation({
    mutationFn: ({ method, body }: { method: string; body: RecordRow }) => rpc(method, session, body),
    onSuccess: () => client.invalidateQueries({ queryKey: ['dashboard'] }),
  })
  function submit(method: string, body: RecordRow) {
    if (confirm('Confirm ' + body.status + ' for ' + body.id + '?')) action.mutate({ method, body })
  }
  const from = Math.floor((Date.now() + 19800000) / 86400000) * 86400000 - 19800000 - (days - 1) * 86400000
  const rows = useMemo(() => {
    let raw = isRegister ? data?.[key] || [] : []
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
      .filter((r) =>
        [...Object.values(r), displayField(r, 'type')].join(' ').toLowerCase().includes(q.toLowerCase()),
      )
      .sort(
        (a, b) =>
          String(a[sort]).localeCompare(String(b[sort]), undefined, { numeric: true }) * (desc ? -1 : 1),
      )
  }, [data, key, q, sort, desc, from, isRegister])
  const fields = useMemo(
    () =>
      Object.keys(rows[0] || {}).filter(
        (k) => (key !== 'sessions' || k !== 'id') && (key !== 'devices' || k !== 'revision'),
      ),
    [rows, key],
  )
  const visibleFields = useMemo(() => {
    const display = registerColumns[key]?.filter((field) => fields.includes(field))
    return display?.length ? display : fields
  }, [fields, key])
  const columns = useMemo(
    () =>
      helper.columns(
        visibleFields.map((k) => helper.accessor((r) => displayField(r, k), { id: k, header: fmt(k) })),
      ),
    [visibleFields],
  )
  const page = Math.max(0, Math.min(requestedPage, Math.ceil(rows.length / 15) - 1))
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
  if (!data)
    return (
      <main className="office desk-loading">
        {error ? <p role="alert">{error.message}</p> : <p role="status">Loading reports…</p>}
        {error && (
          <button type="button" onClick={() => refetch()}>
            Retry
          </button>
        )}
        <button type="button" onClick={() => logout()}>
          Sign out
        </button>
      </main>
    )
  const title = overview ? 'Field overview' : pages[key][0]
  function sortBy(field: string) {
    order(field)
    reverse(sort === field ? !desc : false)
    go(0)
  }
  const heading = (
    <>
      <div className="desk-title">
        <div>
          <h1>{title}</h1>
          {isRegister && (
            <p>
              Updated{' '}
              {new Date(data.asOf).toLocaleString('en-GB', {
                timeZone: 'Asia/Colombo',
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })}{' '}
              · Colombo time
            </p>
          )}
        </div>
        {overview && (manager || accounts) && (
          <label className="desk-period">
            <CalendarDays aria-hidden />
            <select aria-label="Sales period" value={days} onChange={(e) => period(Number(e.target.value))}>
              <option value={1}>Today</option>
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
            </select>
          </label>
        )}
        {isRegister && (
          <button className="desk-refresh" type="button" disabled={isFetching} onClick={() => refetch()}>
            <RefreshCw aria-hidden />
            {isFetching ? 'Refreshing…' : 'Refresh'}
          </button>
        )}
      </div>
      {error && <p role="alert">{error.message}</p>}
      {locked && (
        <p className="desk-lock">
          Posting is disabled. Stock movements, corrections and collection changes are locked.
        </p>
      )}
      {overview && (manager || accounts) && (
        <section className="stats" aria-label="Field performance">
          {summary.slice(0, manager ? 4 : 2).map(([label, value], i) => {
            const Icon = metrics[i]
            return (
              <article key={label}>
                <div>
                  <span>
                    <Icon aria-hidden />
                  </span>
                  {label}
                </div>
                <strong>{value}</strong>
              </article>
            )
          })}
        </section>
      )}
    </>
  )
  return (
    <Workspace
      user={session.user}
      logout={logout}
      heading={heading}
      current={key}
      select={select}
      groups={groups}
      counts={{
        devices: data.devices?.filter((item) => item.status === 'Pending').length,
        incidents: data.incidents?.length,
      }}
    >
      {manager && production && <SalesSetup session={session} active={key === 'setup'} />}
      {manager && <BusinessSettings session={session} active={key === 'business'} />}
      <ApprovalCentre session={session} active={key === 'approvals'} />
      {manager && key === 'reports' && (
        <>
          <div className="tools">
            <button type="button" aria-pressed={!supervisor} onClick={() => showSupervisor(false)}>Targets and KPIs</button>
            <button type="button" aria-pressed={supervisor} onClick={() => showSupervisor(true)}>Supervisor reports</button>
          </div>
          {supervisor ? <SupervisorReports session={session} /> : <ManagementReports session={session} />}
        </>
      )}
      {manager && key === 'exposure' && <SalesExposure session={session} />}
      {(manager || warehouse || accounts) && key === 'bottles' && (
        <BottleDesk session={session} manager={manager} warehouse={warehouse} locked={locked} />
      )}
      {(accounts || manager) && key === 'expenses' && <ExpenseDesk session={session} />}
      {(accounts || manager) && key === 'collections' && (
        <CollectionsDesk session={session} locked={locked} holdsOnly={!accounts} />
      )}
      {warehouse && key === 'stock' && !locked && <VehicleTransfer session={session} stock={data.stock} />}
      {isRegister && (
        <section className="report desk-register">
          <div className="desk-tools">
            <h2>
              {overview ? pages[key][0] : 'Records'} <small>{rows.length}</small>
            </h2>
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
              <Sheet /> Spreadsheet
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
            <div className="desk-empty" role="status">
              {q ? <SearchX /> : <Inbox />}
              <strong>{q ? 'No matching records.' : 'No records yet'}</strong>
              {q && (
                <button type="button" onClick={() => filter('')}>
                  Clear search
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="desk-sort">
                <select value={sort} aria-label="Sort records by" onChange={(e) => sortBy(e.target.value)}>
                  <option value="">Default order</option>
                  {visibleFields.map((field) => (
                    <option key={field} value={field}>
                      {fmt(field)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!sort}
                  onClick={() => sortBy(sort)}
                  aria-label={desc ? 'Sort ascending' : 'Sort descending'}
                >
                  {desc ? <ArrowDown /> : <ArrowUp />}
                </button>
              </div>
              <div className="roll">
                <table className={key === 'devices' || key === 'sessions' ? 'devices' : undefined}>
                  <thead>
                    {t.getHeaderGroups().map((g) => (
                      <tr key={g.id}>
                        {g.headers.map((h) => (
                          <th
                            key={h.id}
                            aria-sort={sort === h.id ? (desc ? 'descending' : 'ascending') : undefined}
                          >
                            <button type="button" onClick={() => sortBy(h.id)}>
                              <t.FlexRender header={h} />
                              {sort === h.id && (desc ? <ArrowDown /> : <ArrowUp />)}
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
                            <td
                              key={c.id}
                              data-field={c.column.id}
                              data-label={fmt(c.column.id)}
                              data-money={finance.includes(c.column.id)}
                            >
                              {c.column.id === 'status' ? (
                                <span className="device-state" data-state={item.status}>
                                  {String(item.status)}
                                </span>
                              ) : ['createdAt', 'arrival'].includes(c.column.id) && item[c.column.id] ? (
                                localTime(item[c.column.id])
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
                                openSetup={
                                  production
                                    ? () => {
                                        fromDevice.current = true
                                        select('setup')
                                      }
                                    : undefined
                                }
                                session={session}
                                notify={notify}
                                review={(id) => {
                                  filter(id)
                                  go(0)
                                }}
                              />
                            ) : (
                              <details className="desk-review">
                                <summary>Review</summary>
                                {fields.map((k) => (
                                  <p key={k}>
                                    {fmt(k)} · {displayField(item, k)}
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
              <div className="desk-pager">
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
      )}
    </Workspace>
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
