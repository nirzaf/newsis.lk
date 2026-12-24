import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { rpc, type Session } from '../../packages/client'
import { monthToDate, salesDay, validPeriod } from '../../packages/reporting'

type Data = { sections: Record<string, { columns: string[]; rows: (string | number | null)[][] }> }
const batch = 15

function cell(value: string | number | null, heading: string) {
  if (value == null) return '—'
  if (typeof value !== 'number') return value
  if (heading.endsWith('%')) return `${value.toFixed(2)}%`
  return value.toLocaleString('en-LK', {
    minimumFractionDigits: heading.endsWith('LKR') || heading.endsWith('per call') ? 2 : 0,
  })
}

function ReportView({ session }: { session: Session }) {
  const today = salesDay()
  const [period, choose] = useState(() => monthToDate(today))
  const [selection, select] = useState('KPIs')
  const [page, move] = useState(0)
  const valid =
    validPeriod(period) &&
    period.end <= today &&
    Date.parse(period.end) - Date.parse(period.start) < 62 * 86400000
  const query = useQuery({
    queryKey: ['field-reports', session.user, session.expiresAt, period],
    queryFn: () => rpc<Data>('management_reports', session, period),
    enabled: valid,
    retry: false,
    gcTime: 0,
  })
  const file = useMutation({
    mutationFn: async (format: 'xlsx' | 'pdf') => {
      const result = await rpc<{ content: string }>('export_reports', session, { ...period, format })
      const bytes = Uint8Array.from(atob(result.content), (c) => c.charCodeAt(0))
      const type =
        format === 'pdf'
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([bytes], { type }))
      link.download = `newsis-${period.start}-${period.end}.${format}`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 5000)
    },
  })
  const data = valid && !query.error ? query.data : undefined
  const section = data?.sections[selection]
  const size = section?.rows.length ?? 0
  const current = Math.min(page, Math.max(0, Math.ceil(size / batch) - 1))
  const from = current * batch
  return (
    <>
      <p>
        Financial figures use submitted ERPNext documents in LKR. Cancelled invoices count only towards
        cancellations. Debt and stock show current balances.
      </p>
      <div className="tools">
        {(['start', 'end'] as const).map((key) => (
          <label key={key}>
            {key === 'start' ? 'From' : 'Through'}
            <input
              type="date"
              max={today}
              value={period[key]}
              disabled={file.isPending}
              onChange={(event) => {
                move(0)
                file.reset()
                choose({ ...period, [key]: event.target.value })
              }}
            />
          </label>
        ))}
        <button type="button" disabled={!valid || query.isFetching} onClick={() => void query.refetch()}>
          Refresh reports
        </button>
      </div>
      {!valid && <p role="alert">Choose up to 62 days in order, through today.</p>}
      {query.isFetching && <p role="status">Loading reports…</p>}
      {query.error && <p role="alert">{query.error.message}</p>}
      {data && section && (
        <>
          <div className="tools">
            <select
              aria-label="Management report"
              value={selection}
              onChange={(event) => {
                select(event.target.value)
                move(0)
              }}
            >
              {Object.keys(data.sections).map((title) => (
                <option key={title}>{title}</option>
              ))}
            </select>
            {(['xlsx', 'pdf'] as const).map((format) => (
              <button
                key={format}
                type="button"
                disabled={file.isPending || query.isFetching}
                onClick={() => file.mutate(format)}
              >
                <Download aria-hidden />
                All reports · {format === 'xlsx' ? 'Excel' : 'PDF'}
              </button>
            ))}
          </div>
          {file.isPending && <p role="status">Preparing reports…</p>}
          {file.error && <p role="alert">{file.error.message}</p>}
          {selection === 'Monthly targets' || selection === 'Daily progress' ? (
            <p>
              Progress is month to date, including returns. Product and category collections follow invoice
              allocations. Each target is independent.
            </p>
          ) : null}
          {size === 0 ? (
            <p>No matching records.</p>
          ) : (
            <section className="roll" aria-label={selection}>
              <table style={{ fontVariantNumeric: 'tabular-nums' }}>
                <thead>
                  <tr>
                    {section.columns.map((c) => (
                      <th scope="col" key={c}>
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {section.rows.slice(from, from + batch).map((row) => (
                    <tr key={section.rows.indexOf(row, from)}>
                      {section.columns.map((c, j) => (
                        <td key={c}>{cell(row[j], c)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          {size > batch && (
            <div className="tools">
              <button type="button" disabled={!from} onClick={() => move(current - 1)}>
                Previous rows
              </button>
              <span aria-live="polite">
                {from + 1}–{Math.min(size, from + batch)} of {size}
              </span>
              <button type="button" disabled={from + batch >= size} onClick={() => move(current + 1)}>
                Next rows
              </button>
            </div>
          )}
        </>
      )}
    </>
  )
}

export function ManagementReports({ session }: { session: Session }) {
  const [open, setOpen] = useState(false)
  if (!session.roles.some((r) => r === 'Field Sales Manager' || r === 'System Manager')) return null
  return (
    <details className="report" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Management reports and targets</summary>
      {open && <ReportView session={session} />}
    </details>
  )
}
