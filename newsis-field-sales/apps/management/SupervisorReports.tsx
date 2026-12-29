import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { rpc, type Session } from '../../packages/client'
import { salesDay, validPeriod } from '../../packages/reporting'

const titles = {
  daily: 'Daily visits',
  linked: 'Visits with invoices and payments',
  outcomes: 'No-sale outcomes',
  stock: 'Vehicle transfers and current stock',
  returns: 'Market returns',
  cheques: 'Cheque collections',
}
type Row = Record<string, string | number | null>
const heading = (key: string) => (key === 'Amount (cents)' ? 'Amount (LKR)' : key)
const display = (row: Row, key: string) =>
  key === 'Amount (cents)' ? (Number(row[key]) / 100).toFixed(2) : String(row[key] ?? '')

export function supervisorCsv(columns: string[], rows: Row[]) {
  const quoteCell = (s: string) =>
    `"${/^\s*[=+@-]|^[\t\r\n]/.test(s) ? "'" : ''}${s.replaceAll('"', '""')}"`
  return [columns.map(heading), ...rows.map((row) => columns.map((k) => display(row, k)))]
    .map((line) => line.map(quoteCell).join(','))
    .join('\r\n')
}

export function SupervisorReports({ session }: { session: Session }) {
  if (!session.roles.some((r) => r === 'Field Sales Manager' || r === 'System Manager')) return null
  return <ReportPanel session={session} />
}

function ReportPanel({ session }: { session: Session }) {
  const today = salesDay()
  const [period, choose] = useState({ start: today, end: today })
  const [report, select] = useState('daily')
  const [filters, filter] = useState<Record<string, string>>({})
  const [page, move] = useState(0)
  const valid =
    validPeriod(period) &&
    period.end <= today &&
    Date.parse(period.end) - Date.parse(period.start) < 62 * 86400000
  const query = useQuery({
    queryKey: ['supervisor-reports', session.user, session.expiresAt, report, period],
    queryFn: () => rpc<{ rows: Row[] }>('supervisor_reports', session, { report, ...period }),
    enabled: valid,
    retry: false,
    gcTime: 0,
  })
  const data = valid && !query.error ? query.data?.rows : undefined
  const keys = Object.keys(data?.[0] ?? {})
  const rows =
    data?.filter((row) =>
      Object.entries(filters).every(([k, v]) =>
        display(row, k).toLowerCase().includes(v.trim().toLowerCase()),
      ),
    ) ?? []
  const start = Math.min(page, Math.max(0, Math.ceil(rows.length / 15) - 1)) * 15
  function reset() {
    filter({})
    move(0)
  }
  const file = useMutation({
    mutationFn: async (format: 'xlsx' | 'pdf') => {
      const result = await rpc<{ content: string }>('supervisor_reports', session, { report, ...period, format, filters })
      const bytes = Uint8Array.from(atob(result.content), (c) => c.charCodeAt(0))
      const type =
        format === 'pdf'
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([bytes], { type }))
      link.download = `newsis-${report}-${period.start}-${period.end}.${format}`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 5000)
    },
  })
  function download() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
      new Blob(['\uFEFF', supervisorCsv(keys, rows)], { type: 'text/csv;charset=utf-8' }),
    )
    link.download = `newsis-${report}-${period.start}-${period.end}.csv`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 5000)
  }
  return (
    <section className="report">
      <h2>Supervisor reports</h2>
      <div className="tools" style={{ flexWrap: 'wrap' }}>
        <select
          aria-label="Supervisor report"
          style={{ maxWidth: '100%' }}
          value={report}
          onChange={(e) => {
            select(e.target.value)
            reset()
          }}
        >
          {Object.entries(titles).map(([id, title]) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
        </select>
        {(['start', 'end'] as const).map((k) => (
          <label key={k}>
            {k === 'start' ? 'From' : 'Through'}
            <input
              type="date"
              max={today}
              value={period[k]}
              onChange={(e) => {
                choose({ ...period, [k]: e.target.value })
                move(0)
              }}
            />
          </label>
        ))}
        <button type="button" disabled={!valid || query.isFetching} onClick={() => void query.refetch()}>
          Refresh
        </button>
        <button type="button" disabled={!rows.length || query.isFetching} onClick={download}>
          Export filtered CSV
        </button>
        {(['xlsx', 'pdf'] as const).map((format) => (
          <button type="button" key={format} disabled={!rows.length || query.isFetching || file.isPending}
            onClick={() => file.mutate(format)}>
            {format === 'xlsx' ? 'Excel' : 'PDF'}
          </button>
        ))}
        {file.isError && <p role="alert">Export failed. Refresh the report and try again.</p>}
      </div>
      {report === 'stock' && <p>Dates apply to submitted transfers. Balances show current physical stock.</p>}
      {report === 'linked' && (
        <p>
          Only explicitly linked references are shown. Payments awaiting posting use the receipt reference.
        </p>
      )}
      {!valid && <p role="alert">Choose up to 62 days in order, through today.</p>}
      {query.isFetching && <p role="status">Loading supervisor report…</p>}
      {query.error && <p role="alert">{query.error.message}</p>}
      {data && (
        <>
          {keys.length > 0 && (
            <div className="tools" style={{ flexWrap: 'wrap' }}>
              {keys
                .filter((k) => k !== 'Date')
                .map((k) => (
                  <input
                    key={k}
                    type="search"
                    style={{ width: '10rem' }}
                    aria-label={`Filter ${heading(k)}`}
                    placeholder={heading(k)}
                    value={filters[k] ?? ''}
                    onChange={(e) => {
                      filter({ ...filters, [k]: e.target.value })
                      move(0)
                    }}
                  />
                ))}
              <button type="button" onClick={reset}>
                Clear filters
              </button>
            </div>
          )}
          {!rows.length ? (
            <p>No matching records.</p>
          ) : (
            <>
              <div className="roll" style={{ overflowX: 'auto' }}>
                <table>
                  <thead>
                    <tr>
                      {keys.map((k) => (
                        <th scope="col" key={k}>
                          {heading(k)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(start, start + 15).map((row) => (
                      <tr key={rows.indexOf(row, start)}>
                        {keys.map((k) => (
                          <td key={k}>{display(row, k) || '—'}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="tools">
                <button type="button" disabled={!start} onClick={() => move(start / 15 - 1)}>
                  Previous
                </button>
                <span aria-live="polite">
                  {start + 1}–{Math.min(rows.length, start + 15)} of {rows.length}
                </span>
                <button
                  type="button"
                  disabled={start + 15 >= rows.length}
                  onClick={() => move(start / 15 + 1)}
                >
                  Next
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  )
}
