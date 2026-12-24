import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { rpc, type Session } from '../../packages/client'
import './business.css'

type Settings = {
  version: number
  values: Record<string, unknown>
  roles: Record<string, string[]>
  history: {
    version: number
    by: string
    at: string
    reason: string
    changes: Record<string, unknown[]>
  }[]
}
const groups = [
  [
    'Customers & routes',
    'categories channels towns identification duplicateApproval outletApproval',
    'Owner, outlet photo and location are required. Shared outlets, route changes and off-route visits require approval.',
  ],
  [
    'Duty & evidence',
    'hrAttendance retentionDays legalHold',
    'Selfies with location are required at both ends of duty. No continuous tracking. A retention hold suspends scheduled removal.',
  ],
  [
    'Stock & pricing',
    'negativeStock discountLimits freeLimits',
    'Verify opening stock. Closing counts are optional. ERPNext retains serial, batch and ledger controls.',
  ],
  [
    'Orders & credit',
    'orders specialOrders submitOrders creditDays',
    'Above-limit online sales warn. Overdue debt and bounced cheques require clearance.',
  ],
  [
    'Payments & cheques',
    'checkoutMethods splitPayments advances chequeDays chequeReminderDays',
    'Cash is available. Bank and cheque evidence require finance verification. Cards are disabled.',
  ],
  [
    'Returns',
    'allowUnlinkedReturns allowReturnRefunds allowReplacements expiredWarehouse',
    'Good returns require inspection. For expired goods, leave blank to use the damaged warehouse.',
  ],
  [
    'Visits & surveys',
    'outcomes competitor surveys displays',
    'Add one entry per line. Remove a question to deactivate it for new downloads. Previous responses are retained.',
  ],
  [
    'Targets & reporting',
    'monthlyTargets reportRecipients reportTime',
    'Monthly targets use LKR cents. Daily reports cover the previous Colombo business day. Only active manager recipients are eligible.',
  ],
  [
    'Printing & sharing',
    'printer paperWidth copies bankDetails share',
    'Only include company payment instructions approved for customers.',
  ],
  [
    'Offline & recovery',
    'offlineHours offlineTransactionLimit offlineCreditLimit recovery',
    'Devices must reconnect within 12 hours. A zero credit allowance blocks offline credit. Backup only covers records received by the server.',
  ],
  [
    'Approval authorities',
    'approvalRoles',
    'Select eligible roles. At least one officer role must remain. Requesters cannot approve their own work.',
  ],
]
const labels: Record<string, string> = {
  retentionDays: 'Evidence retention (days)',
  creditDays: 'Credit period (days)',
  chequeDays: 'Post-date limit (days, maximum 120)',
  chequeReminderDays: 'Deposit reminder (days before)',
  paperWidth: 'Paper width (mm)',
  discountLimits: 'Discount limits · one SKU = basis points per line',
  freeLimits: 'Free quantities · one SKU = pieces per line',
  offlineCreditLimit: 'Offline credit limit (LKR cents)',
  offlineTransactionLimit: 'Offline transaction limit (LKR cents)',
  reportTime: 'Delivery time · Colombo',
  checkoutMethods: 'Non-cash methods at checkout',
  hrAttendance: 'Sync with HR attendance',
  recovery: 'Managed encrypted recovery',
  identification: 'Optional NIC and business registration',
  outletApproval: 'Require activation before first cash purchase',
  duplicateApproval: 'Allow duplicates to be submitted for review',
  outcomes: 'Additional outcomes · stock_available, non_usable',
  reportRecipients: 'Daily report recipients',
}
const title = (k: string) =>
  labels[k] ??
  k
    .replaceAll('_', ' ')
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (v) => v.toUpperCase())
const display = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v))
const dimensions = ['month', 'representative', 'route', 'product', 'category', 'sales', 'collections']
function editValue(k: string, v: unknown) {
  if (k === 'monthlyTargets')
    return (v as Record<string, unknown>[])
      .map((row) => dimensions.map((f) => row[f] ?? '').join(' | '))
      .join('\n')
  if (Array.isArray(v)) return v.join('\n')
  if (typeof v === 'object' && v)
    return Object.entries(v)
      .map(([sku, amount]) => sku + ' = ' + amount)
      .join('\n')
  return String(v)
}
function parse(k: string, v: unknown, raw: string) {
  const rows = raw
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
  if (k === 'monthlyTargets')
    return rows.map((line) => {
      const cells = line.split('|').map((c) => c.trim())
      if (cells.length !== 7)
        throw Error('Provide all seven target columns, including separators for blank fields.')
      return Object.fromEntries(dimensions.map((f, i) => [f, i < 5 ? cells[i] : Number(cells[i])]))
    })
  if (Array.isArray(v)) return rows
  if (typeof v === 'number') {
    if (!/^\d+$/.test(raw)) throw Error('Enter a whole number for ' + title(k))
    return Number(raw)
  }
  if (typeof v === 'object') {
    const pairs = rows.map((line) => {
      const match = line.match(/^(.+?)\s*=\s*(\d+)$/)
      if (!match) throw Error('Use SKU = value on each line.')
      return [match[1].trim(), Number(match[2])]
    })
    if (new Set(pairs.map((p) => p[0])).size !== rows.length) throw Error('Check duplicate product codes.')
    return Object.fromEntries(pairs)
  }
  return raw.trim()
}
function Editor({ session, data, refresh }: { session: Session; data: Settings; refresh: () => void }) {
  const [draft, set] = useState<Record<string, unknown>>({})
  const [reason, explain] = useState('')
  const save = useMutation({
    mutationFn: async () => {
      const changes = Object.fromEntries(
        Object.entries(draft).map(([k, v]) => [k, typeof v === 'string' ? parse(k, data.values[k], v) : v]),
      )
      return rpc('save_business_settings', session, { version: data.version, changes, reason })
    },
    onSuccess: refresh,
  })
  function input(k: string) {
    const v = data.values[k]
    if (v === undefined) return null
    const value = draft[k] ?? v
    const change = (n: unknown) => set((prev) => ({ ...prev, [k]: n }))
    if (k === 'approvalRoles')
      return (
        <div key={k}>
          {Object.entries(data.roles).map(([kind, allowed]) => {
            const configured = value as Record<string, string[]>
            const active = configured[kind] ?? allowed
            return (
              <fieldset key={kind}>
                <legend>{title(kind)}</legend>
                {allowed.map((r) => (
                  <label key={r}>
                    <input
                      type="checkbox"
                      disabled={allowed.length === 1}
                      checked={active.includes(r)}
                      onChange={(e) =>
                        change({
                          ...configured,
                          [kind]: e.target.checked ? [...active, r] : active.filter((x) => x !== r),
                        })
                      }
                    />
                    {r}
                  </label>
                ))}
              </fieldset>
            )
          })}
        </div>
      )
    if (k === 'checkoutMethods')
      return (
        <fieldset key={k}>
          <legend>{title(k)}</legend>
          {['Bank', 'Cheque'].map((m) => (
            <label key={m}>
              <input
                type="checkbox"
                checked={(value as string[]).includes(m)}
                onChange={(e) =>
                  change(
                    e.target.checked
                      ? [...(value as string[]), m]
                      : (value as string[]).filter((x) => x !== m),
                  )
                }
              />
              {m}
            </label>
          ))}
        </fieldset>
      )
    if (typeof v === 'boolean')
      return (
        <label key={k}>
          <input type="checkbox" checked={!!value} onChange={(e) => change(e.target.checked)} />
          {title(k)}
        </label>
      )
    if (k === 'printer')
      return (
        <label key={k}>
          Printer
          <select value={String(value)} onChange={(e) => change(e.target.value)}>
            <option>CX80B</option>
            <option>Epson LQ-310</option>
          </select>
        </label>
      )
    const raw = String(draft[k] ?? editValue(k, v))
    return (
      <label key={k} htmlFor={'setting-' + k}>
        {title(k)}
        {k === 'monthlyTargets' && (
          <small>YYYY-MM | sales person | route | product | category | sales | collections</small>
        )}
        {typeof v === 'object' || k === 'bankDetails' ? (
          <textarea id={'setting-' + k} rows={4} value={raw} onChange={(e) => change(e.target.value)} />
        ) : (
          <input
            id={'setting-' + k}
            type={typeof v === 'number' ? 'number' : k === 'reportTime' ? 'time' : 'text'}
            value={raw}
            onChange={(e) => change(e.target.value)}
          />
        )}
      </label>
    )
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (
          confirm(
            'Apply these changes now? New financial rules will be checked when queued records reach ERPNext.',
          )
        )
          save.mutate()
      }}
    >
      <p>Version {data.version} · Changes apply immediately on the server and on the next device refresh.</p>
      {groups.map(([name, fields, help]) => (
        <details key={name}>
          <summary>{name}</summary>
          <p>{help}</p>
          <div className="biz-grid">{fields.split(' ').map(input)}</div>
        </details>
      ))}
      <label>
        Reason for changing policy
        <input required maxLength={400} value={reason} onChange={(e) => explain(e.target.value)} />
      </label>
      <button type="submit" disabled={save.isPending || !reason.trim() || !Object.keys(draft).length}>
        Publish {Object.keys(draft).length} changes
      </button>
      {save.error && (
        <p role="alert">
          {save.error.message} Check the values and reload if another manager published a revision.
        </p>
      )}
      <details>
        <summary>Revision history</summary>
        {data.history.map((h) => (
          <article key={h.version}>
            <strong>
              Version {h.version} · {h.at} · {h.by}
            </strong>
            <p>{h.reason}</p>
            {Object.entries(h.changes).map(([k, pair]) => (
              <p key={k}>
                {title(k)} · {display(pair[0])} → {display(pair[1])}
              </p>
            ))}
          </article>
        ))}
      </details>
    </form>
  )
}
export function BusinessSettings({ session }: { session: Session }) {
  const [open, toggle] = useState(false)
  const { data, error, refetch } = useQuery({
    queryKey: ['rules', session.user],
    enabled: open,
    queryFn: () => rpc<Settings>('business_settings', session),
    retry: false,
    refetchOnWindowFocus: false,
  })
  return (
    <details className="biz" onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>Business settings</summary>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : data ? (
        <Editor key={data.version} session={session} data={data} refresh={refetch} />
      ) : (
        <p>Loading settings…</p>
      )}
    </details>
  )
}
type Entry = {
  id: string
  kind: string
  subject: string
  state: string
  reason: string
  requester: string
  roles: string[]
  history: { at: string; reason: string; state: string; actor: string }[]
  canDecide: boolean
  summary?: string
  evidence?: boolean
  result?: string
}
function Review({ session, row }: { session: Session; row: Entry }) {
  const [reason, explain] = useState('')
  const photo = useMutation({
    mutationFn: () => rpc<{ photo: string | null }>('approval_evidence', session, { id: row.id }),
    gcTime: 0,
  })
  const client = useQueryClient()
  const act = useMutation({
    mutationFn: (decision: string) => rpc('decide_request', session, { id: row.id, reason, decision }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ['inbox'] })
      client.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
  return (
    <article>
      <strong>
        {title(row.kind)} · {row.subject}
      </strong>
      <p>
        {row.requester} · {row.roles.join(' or ')} · {row.id}
      </p>
      <p>{row.reason}</p>
      {row.summary && <p>{row.summary}</p>}
      {row.result && <p>{row.result}</p>}
      {row.evidence && (
        <>
          <button
            type="button"
            disabled={photo.isPending}
            onClick={() => (photo.data ? photo.reset() : photo.mutate())}
          >
            {photo.data ? 'Hide evidence' : 'View evidence'}
          </button>
          {photo.data &&
            (photo.data.photo ? (
              <img alt="Supporting evidence" style={{ maxWidth: '100%' }} src={photo.data.photo} />
            ) : (
              <p>No photograph available.</p>
            ))}
          {photo.error && <p role="alert">{photo.error.message}</p>}
        </>
      )}
      <details>
        <summary>History</summary>
        {row.history.map((h) => (
          <p key={h.state}>
            {h.at} · {h.actor} · {h.state} · {h.reason}
          </p>
        ))}
      </details>
      {row.canDecide && (
        <>
          <label>
            Decision notes
            <input
              value={reason}
              onChange={(e) => explain(e.target.value)}
              maxLength={500}
              placeholder="Required for rejection or a cash difference"
            />
          </label>
          <button
            type="button"
            disabled={act.isPending}
            onClick={() => {
              if (confirm('Approve and apply this request in ERPNext?')) act.mutate('Approved')
            }}
          >
            Approve
          </button>
          <button
            type="button"
            disabled={!reason.trim() || act.isPending}
            onClick={() => act.mutate('Rejected')}
          >
            Reject
          </button>
          {act.error && <p role="alert">{act.error.message}</p>}
        </>
      )}
    </article>
  )
}
export function ApprovalCentre({ session }: { session: Session }) {
  const [status, filter] = useState('Pending'),
    [start, page] = useState(0),
    [open, toggle] = useState(false)
  const { data, error, isFetching } = useQuery({
    queryKey: ['inbox', session.user, status, start],
    queryFn: () => rpc<{ rows: Entry[]; more: boolean }>('approval_inbox', session, { status, start }),
    enabled: open,
    refetchInterval: 60000,
    retry: false,
  })
  return (
    <details className="biz" onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>
        Approval centre{' '}
        {data &&
          status === 'Pending' &&
          start === 0 &&
          '· ' + data.rows.length + (data.more ? '+' : '') + ' pending'}
      </summary>
      <select
        aria-label="Request status"
        value={status}
        onChange={(e) => {
          filter(e.target.value)
          page(0)
        }}
      >
        {['Pending', 'Approved', 'Rejected'].map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      {error && <p role="alert">{error.message}</p>}
      {isFetching && <p role="status">Checking requests…</p>}
      {data?.rows.map((r) => (
        <Review key={r.id} row={r} session={session} />
      ))}
      {data && !data.rows.length && <p>No requests in this view.</p>}
      <button type="button" disabled={!start} onClick={() => page(start - 50)}>
        Previous
      </button>
      <button type="button" disabled={!data?.more} onClick={() => page(start + 50)}>
        Next
      </button>
    </details>
  )
}

export function VehicleTransfer({ session, stock }: { session: Session; stock: Record<string, unknown>[] }) {
  const [ref, renew] = useState(() => crypto.randomUUID())
  const warehouses = [...new Set(stock.map((r) => String(r.warehouse)))]
  const action = useMutation({
    mutationFn: (data: FormData) =>
      rpc('request_transfer', session, {
        ...Object.fromEntries(data),
        qty: Number(data.get('qty')),
        id: ref,
      }),
    onSuccess: () => renew(crypto.randomUUID()),
  })
  return (
    <details className="biz">
      <summary>Request a vehicle transfer</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          action.mutate(new FormData(e.currentTarget))
        }}
      >
        {['source', 'destination'].map((k) => (
          <label key={k}>
            {title(k)}
            <select required name={k}>
              <option value="">Choose vehicle</option>
              {warehouses.map((w) => (
                <option key={w}>{w}</option>
              ))}
            </select>
          </label>
        ))}
        <label>
          Item code
          <input name="sku" required />
        </label>
        <label>
          Transfer quantity (pieces)
          <input name="qty" type="number" min="1" max="100000" required />
        </label>
        <label>
          Reason
          <input name="reason" required maxLength={400} />
        </label>
        <button type="submit" disabled={action.isPending}>
          Request approval
        </button>
        {action.isSuccess && <p role="status">Sent for management approval.</p>}
        {action.error && <p role="alert">{action.error.message}</p>}
      </form>
    </details>
  )
}
