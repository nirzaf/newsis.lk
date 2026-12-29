import { SamplePrints } from '../../packages/receipt'
import { useEffect, useRef, useState } from 'react'
import {
  Users,
  Camera,
  Package,
  ShoppingCart,
  Wallet,
  Undo2,
  ClipboardList,
  ChartColumn,
  Printer,
  CloudOff,
  ShieldCheck,
  History,
  Search,
  Save,
  RefreshCw,
  ArrowRight,
  X,
} from 'lucide-react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ApiError, rpc, type Session } from '../../packages/client'
import { OutletChoices } from './OutletChoices'
import { unsuccessful } from '../../packages/outlets'
import { ranges, reviewDraft, toRows, type Row, targetKeys } from './businessValues'
import { SettingRows } from './SettingRows'
import './business.css'

type Settings = {
  version: number
  bankMaster?: string[]
  suggestedBanks?: string[]
  canCreateBank?: boolean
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
const tabs = (
  [
    [
      Users,
      'Customers & routes',
      'categories channels towns identification duplicateApproval outletApproval',
      'Owner, outlet photo and location are required. Shared outlets, route changes and off-route visits require approval.',
    ],
    [
      Camera,
      'Duty & evidence',
      'hrAttendance retentionDays legalHold',
      'Selfies with location are required at both ends of duty. No continuous tracking. A retention hold suspends scheduled removal.',
    ],
    [
      Package,
      'Stock & pricing',
      'immediateVehicleLoad discountLimits freeLimits',
      'Invoices cannot exceed available vehicle stock. Verify opening stock. Closing counts are optional. ERPNext retains serial, batch and ledger controls.',
    ],
    [
      ShoppingCart,
      'Orders & credit',
      'orders submitOrders defaultTransaction creditDays',
      'Credit sales and Pre Orders need no prior limit online. Overdue balances show a warning. Bounced cheques still require finance clearance.',
    ],
    [
      Wallet,
      'Payments & cheques',
      'creditSales checkoutMethods splitPayments advances chequeDays chequeReminderDays chequeBanks',
      'When credit sales are off, Sales Invoices must be paid in full. Pre Orders never collect payment. Cash is available. Bank and cheque evidence require finance verification. Cards are disabled.',
    ],
    [
      Undo2,
      'Returns',
      'allowUnlinkedReturns allowReturnRefunds allowReplacements expiredWarehouse',
      'Good returns require inspection. For expired goods, leave blank to use the damaged warehouse.',
    ],
    [
      ClipboardList,
      'Visits & surveys',
      'outcomes competitor surveys displays',
      'Add one entry per line. Remove a question to deactivate it for new downloads. Previous responses are retained.',
    ],
    [
      ChartColumn,
      'Targets & reporting',
      'monthlyTargets reportRecipients reportTime',
      'Monthly targets use LKR cents. Daily reports cover the previous Colombo business day. Only active manager recipients are eligible.',
    ],
    [
      Printer,
      'Printing & sharing',
      'printer paperWidth copies bankDetails share',
      'Only include company payment instructions approved for customers.',
    ],
    [
      CloudOff,
      'Offline & recovery',
      'offlineHours offlineTransactionLimit offlineCreditLimit recovery',
      'Devices must reconnect within 12 hours. A zero credit allowance blocks offline credit. Backup only covers records received by the server.',
    ],
    [
      ShieldCheck,
      'Approval authorities',
      'approvalRoles',
      'Select eligible roles. At least one officer role must remain. Requesters cannot approve their own work.',
    ],
    [History, 'Revision history', '', 'Review published changes and the reasons managers gave for them.'],
  ] as const
).map(([Icon, name, keys, help], id) => ({ id, name, fields: keys ? keys.split(' ') : [], help, Icon }))
const labels: Record<string, string> = {
  categories: 'Customer categories',
  channels: 'Sales channels',
  towns: 'Towns',
  orders: 'Enable Pre Orders',
  submitOrders: 'Automatically submit Pre Orders to ERPNext',
  defaultTransaction: 'Default transaction type',
  creditSales: 'Allow Credit Sales',
  specialOrders: 'Special Orders (legacy)',
  special_order: 'Legacy Special Order',
  immediateVehicleLoad: 'Post depot loads immediately without warehouse approval',
  negativeStock: 'Allow negative vehicle stock',
  allowUnlinkedReturns: 'Allow returns without an invoice after approval',
  allowReturnRefunds: 'Allow refunds for returned goods',
  allowReplacements: 'Allow product replacements',
  expiredWarehouse: 'Warehouse for expired goods',
  competitor: 'Record competitor activity',
  legalHold: 'Pause scheduled evidence removal',
  advances: 'Accept advance payments',
  splitPayments: 'Allow split payments',
  share: 'Allow invoice sharing',
  displays: 'Merchandising checks',
  surveys: 'Survey questions',
  approvalRoles: 'Approval roles',
  retentionDays: 'Evidence retention (days)',
  creditDays: 'Credit period (days)',
  chequeBanks: 'Approved cheque banks',
  chequeDays: 'Post-date limit (days, maximum 120)',
  chequeReminderDays: 'Deposit reminder (days before)',
  paperWidth: 'Paper width (mm)',
  discountLimits: 'Discount limits',
  freeLimits: 'Free quantities',
  offlineCreditLimit: 'Offline credit limit (LKR cents)',
  offlineTransactionLimit: 'Offline transaction limit (LKR cents)',
  reportTime: 'Delivery time · Colombo',
  checkoutMethods: 'Non-cash methods at checkout',
  hrAttendance: 'Sync with HR attendance',
  recovery: 'Managed encrypted recovery',
  identification: 'Optional NIC and business registration',
  outletApproval: 'Require activation before first cash purchase',
  duplicateApproval: 'Allow duplicates to be submitted for review',
  outcomes: 'Additional outcomes',
  reportRecipients: 'Daily report recipients',
}
const title = (k: string) =>
  labels[k] ??
  k
    .replaceAll('_', ' ')
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (v) => v.toUpperCase())
const hints: Record<string, string> = {
  reportRecipients: 'One active manager email per line, up to 25.',
  bankDetails: 'Use only customer-facing payment instructions.',
}
function display(key: string, value: unknown) {
  if (key === 'defaultTransaction' && (value === 'order' || value === 'invoice'))
    return value === 'order' ? 'Pre Order' : 'Sales Invoice'
  if (typeof value === 'boolean') return value ? 'Enabled' : 'Disabled'
  if (!value && value !== 0) return 'None'
  if (key === 'towns' && Array.isArray(value) && !value.length) return 'All towns'
  if (key === 'outcomes' && Array.isArray(value))
    return value.map((code) => unsuccessful[code as keyof typeof unsuccessful] ?? code).join('\n') || 'None'
  if (key === 'approvalRoles')
    return (
      Object.entries(value)
        .map(([kind, roles]) => `${title(kind)} · ${(roles as string[]).join(', ')}`)
        .join('\n') || 'Default roles'
    )
  return editValue(key, value) || 'None'
}
function editValue(k: string, v: unknown) {
  if (k === 'monthlyTargets')
    return (v as Record<string, unknown>[])
      .map((row) =>
        targetKeys
          .filter((f) => row[f] !== '' && row[f] != null)
          .map((f) => `${title(f)} ${row[f]}`)
          .join(' · '),
      )
      .join('\n')
  if (Array.isArray(v)) return v.join('\n')
  if (typeof v === 'object' && v)
    return Object.entries(v)
      .map(([sku, amount]) => `${sku} = ${amount}`)
      .join('\n')
  return String(v)
}
function ChangeList({ changes }: { changes: Record<string, unknown[]> }) {
  return (
    <dl>
      {Object.entries(changes).map(([key, pair]) => (
        <div key={key}>
          <dt>{title(key)}</dt>
          <dd>
            <span>{display(key, pair[0])}</span>
            <ArrowRight role="img" aria-label="changed to" />
            <span>{display(key, pair[1])}</span>
          </dd>
        </div>
      ))}
    </dl>
  )
}
function Revisions({ history }: { history: Settings['history'] }) {
  if (!history.length) return <p className="biz-empty">No revisions yet.</p>
  return history.map((h) => (
    <div key={h.version} className="biz-revision">
      <strong>Version {h.version}</strong>{' '}
      <span>
        {h.by} · {h.at}
      </span>
      <p>{h.reason}</p>
      <ChangeList changes={h.changes} />
    </div>
  ))
}

function SettingsTabs({
  query,
  search,
  current,
  matches,
  select,
  dirty,
}: {
  query: string
  search: (value: string) => void
  current: (typeof tabs)[number] | undefined
  matches: typeof tabs
  select: (id: number) => void
  dirty: string[]
}) {
  const searchBox = useRef<HTMLInputElement>(null)
  const [vertical, orient] = useState(true)
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 761px)')
    const sync = () => orient(desktop.matches)
    sync()
    desktop.addEventListener('change', sync)
    return () => desktop.removeEventListener('change', sync)
  }, [])
  useEffect(() => {
    if (!vertical && current) {
      const tab = document.getElementById(`policy-tab-${current.id}`)
      if (tab?.parentElement) tab.parentElement.scrollLeft = tab.offsetLeft - 8
    }
  }, [current, vertical])
  return (
    <div className="biz-nav">
      <div className="biz-search">
        <Search aria-hidden />
        <input
          ref={searchBox}
          type="search"
          aria-label="Search settings"
          placeholder="Search settings"
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') search('')
            if (current && e.key === 'Enter') {
              select(current.id)
              document.getElementById(`policy-tab-${current.id}`)?.focus()
            }
          }}
        />
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              if (current) select(current.id)
              search('')
              searchBox.current?.focus()
            }}
          >
            <X aria-hidden />
          </button>
        )}
      </div>
      {matches.length > 0 && (
        <div
          className="biz-tabs"
          role="tablist"
          aria-label="Business settings sections"
          aria-orientation={vertical ? 'vertical' : 'horizontal'}
        >
          {matches.map(({ id, name, Icon, fields }, index) => {
            const changed = fields.some((field) => dirty.includes(field))
            return (
              <button
                key={id}
                type="button"
                role="tab"
                id={`policy-tab-${id}`}
                aria-controls={`policy-panel-${id}`}
                aria-selected={current?.id === id}
                aria-description={changed ? 'Unsaved changes' : undefined}
                tabIndex={current?.id === id ? 0 : -1}
                onClick={() => select(id)}
                onKeyDown={(event) => {
                  const previous = (index + matches.length - 1) % matches.length
                  const next = (index + 1) % matches.length
                  const target = {
                    ArrowRight: next,
                    ArrowLeft: previous,
                    ArrowDown: vertical ? next : undefined,
                    ArrowUp: vertical ? previous : undefined,
                    Home: 0,
                    End: matches.length - 1,
                  }[event.key]
                  if (target === undefined) return
                  event.preventDefault()
                  const tab = matches[target]
                  select(tab.id)
                  document.getElementById(`policy-tab-${tab.id}`)?.focus()
                }}
              >
                <Icon aria-hidden />
                {name}
                {changed && <span className="biz-dot" title="Unsaved changes" aria-hidden />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function SettingControl({
  name: k,
  data,
  edited,
  change,
  problem,
}: {
  name: string
  data: Settings
  edited: unknown
  change: (value: unknown) => void
  problem?: string
}) {
  const v = data.values[k]
  if (v === undefined) return null
  const value = edited ?? v
  if (k === 'categories' || k === 'towns' || k === 'channels') {
    return (
      <OutletChoices
        kind={k}
        label={title(k)}
        saved={v as string[]}
        selected={value as string[]}
        change={change}
      />
    )
  }
  if (k === 'approvalRoles')
    return (
      <div className="biz-roles">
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
                    disabled={active.length === 1 && active.includes(r)}
                    checked={active.includes(r)}
                    onChange={(e) => {
                      const next = allowed.filter((role) =>
                        role === r ? e.target.checked : active.includes(role),
                      )
                      const roles = { ...configured, [kind]: next }
                      if (next.length === allowed.length && !(kind in (v as object))) delete roles[kind]
                      change(roles)
                    }}
                  />
                  {r}
                </label>
              ))}
            </fieldset>
          )
        })}
      </div>
    )
  if (k === 'monthlyTargets' || k === 'discountLimits' || k === 'freeLimits')
    return (
      <SettingRows
        name={k}
        label={title(k)}
        rows={edited ? (edited as Row[]) : toRows(k, v)}
        change={change}
        problem={problem}
      />
    )
  if (k === 'chequeBanks') {
    const active = value as string[]
    const master = data.bankMaster ?? []
    const suggestions = data.suggestedBanks ?? []
    return (
      <fieldset className="biz-methods">
        <legend>{title(k)}</legend>
        <p>Only select banks confirmed by Accounts. Changes reach devices on master data refresh.
          Clear all to disable cheque collection.</p>
        {suggestions.length > 0 && !data.canCreateBank && (
          <p>New banks require ERPNext Bank create permission.</p>
        )}
        {[...new Set([...master, ...suggestions, ...active])].map((bank) => {
          const missing = !master.includes(bank)
          const suggested = suggestions.includes(bank)
          return (
            <label key={bank}>
              <input
                type="checkbox"
                checked={active.includes(bank)}
                disabled={missing && !active.includes(bank) && (!suggested || !data.canCreateBank)}
                onChange={(e) => change(e.target.checked ? [...active, bank] : active.filter((b) => b !== bank))}
              />
              {bank}{missing && (suggested ? ' (new bank)' : ' (missing, remove before saving)')}
            </label>
          )
        })}
      </fieldset>
    )
  }
  if (k === 'checkoutMethods' || k === 'outcomes') {
    const choices = k === 'checkoutMethods' ? ['Bank', 'Cheque'] : ['stock_available', 'non_usable']
    const active = value as string[]
    return (
      <fieldset className="biz-methods">
        <legend>{title(k)}</legend>
        {choices.map((m) => (
          <label key={m}>
            <input
              type="checkbox"
              checked={active.includes(m)}
              onChange={(e) =>
                change(
                  choices.filter((choice) => (choice === m ? e.target.checked : active.includes(choice))),
                )
              }
            />
            {k === 'outcomes' ? unsuccessful[m as keyof typeof unsuccessful] : m}
          </label>
        ))}
      </fieldset>
    )
  }
  if (typeof v === 'boolean')
    return (
      <label className="biz-toggle">
        <span>
          {title(k)}
          {problem && <small role="alert">{problem}</small>}
        </span>
        <input
          id={`setting-${k}`}
          type="checkbox"
          checked={!!value}
          onChange={(e) => change(e.target.checked)}
        />
      </label>
    )
  const raw = String(edited ?? editValue(k, v))
  const range = ranges[k]
  const hint =
    hints[k] ?? (Array.isArray(v) ? 'One entry per line' : range ? `Allowed range ${range.join(' – ')}` : '')
  const props = {
    id: `setting-${k}`,
    value: raw,
    'aria-describedby': problem || hint ? `hint-${k}` : undefined,
    'aria-invalid': !!problem,
  }
  return (
    <div className="biz-field" data-setting={k}>
      <label htmlFor={props.id}>{title(k)}</label>
      {k === 'defaultTransaction' ? (
        <select {...props} onChange={(e) => change(e.target.value)}>
          <option value="order">Pre Order</option>
          <option value="invoice">Sales Invoice</option>
        </select>
      ) : k === 'printer' ? (
        <select {...props} onChange={(e) => change(e.target.value)}>
          <option>CX80B</option>
          <option>Epson LQ-310</option>
        </select>
      ) : typeof v === 'object' || k === 'bankDetails' ? (
        <textarea
          {...props}
          rows={4}
          maxLength={k === 'bankDetails' ? 500 : undefined}
          onChange={(e) => change(e.target.value)}
        />
      ) : (
        <input
          {...props}
          min={range?.[0]}
          max={range?.[1]}
          maxLength={typeof v === 'string' ? 500 : undefined}
          type={typeof v === 'number' ? 'number' : k === 'reportTime' ? 'time' : 'text'}
          onChange={(e) => change(e.target.value)}
        />
      )}
      {(hint || problem) && (
        <small id={`hint-${k}`} role={problem ? 'alert' : undefined}>
          {problem || hint}
        </small>
      )}
    </div>
  )
}

function Editor({
  session,
  data: latest,
  refresh,
}: {
  session: Session
  data: Settings
  refresh: () => Promise<unknown>
}) {
  const [base, setBase] = useState<Settings>()
  // Keep the revision that was edited, even if a background refresh returns newer values.
  const data = base ?? latest
  const [draft, setDraft] = useState<Record<string, unknown>>({})
  const [reason, explain] = useState('')
  const [selected, select] = useState(0)
  const [query, search] = useState('')
  const [invalid, setInvalid] = useState('')
  const filter = query.trim().toLowerCase()
  const matches = tabs.filter(({ name, fields }) =>
    [
      name,
      ...fields.flatMap((key) => {
        if (key === 'approvalRoles') return [title(key), ...Object.keys(data.roles).map(title)]
        if (key === 'defaultTransaction') return [title(key), 'Pre Order', 'Sales Invoice']
        if (key === 'checkoutMethods') return [title(key), 'Bank', 'Cheque']
        if (key === 'outcomes') return [title(key), unsuccessful.stock_available, unsuccessful.non_usable]
        if (key === 'monthlyTargets')
          return [title(key), 'Sales person', 'Collections', 'Route', 'Product', 'Category']
        if (key === 'discountLimits' || key === 'freeLimits') return [title(key), 'Product code', 'SKU']
        return [title(key)]
      }),
    ].some((term) => term.toLowerCase().includes(filter)),
  )
  const current = matches.find((tab) => tab.id === selected) ?? matches[0]
  const editing = current && current.fields.length > 0
  useEffect(() => {
    if (invalid && current?.fields.includes(invalid)) document.getElementById(`setting-${invalid}`)?.focus()
  }, [invalid, current])

  const review = useRef<HTMLDialogElement>(null)
  const { changes, errors, dirty } = reviewDraft(data.values, draft)
  const createBanks = ((changes.chequeBanks ?? []) as string[]).filter(
    (name) => !data.bankMaster?.includes(name),
  )
  const count = dirty.length
  useEffect(() => {
    if (!count) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [count])
  function reset() {
    setDraft({})
    explain('')
    setInvalid('')
    setBase(undefined)
  }
  const save = useMutation({
    mutationFn: () =>
      rpc<{ version: number }>('save_business_settings', session, {
        version: data.version, changes, reason, ...(createBanks.length ? { createBanks } : {}),
      }),
    onError: () => refresh(),
    onSuccess: async () => {
      await refresh()
      reset()
    },
  })
  const stale = latest.version !== data.version
  const refreshing = save.isSuccess && save.data.version > latest.version
  const canPublish = count > 0 && !!reason.trim() && !stale && !save.isPending && !refreshing
  function reviewChanges() {
    if (!canPublish) return
    const first = Object.keys(errors)[0]
    if (first) {
      search('')
      select(tabs.findIndex((tab) => tab.fields.includes(first)))
      setInvalid(first)
      document.getElementById(`setting-${first}`)?.focus()
      return
    }
    review.current?.showModal()
  }
  function change(k: string, value: unknown) {
    if (save.isError || save.isSuccess) save.reset()
    setBase(data)
    setInvalid('')
    setDraft((prev) => ({ ...prev, [k]: value }))
  }
  return (
    <div className="biz-layout">
      <SettingsTabs
        query={query}
        search={search}
        current={current}
        matches={matches}
        select={select}
        dirty={dirty}
      />
      <form
        className="biz-editor"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          if (editing) reviewChanges()
        }}
      >
        {!current && (
          <p className="biz-empty" role="status">
            No settings found. Try a section or field name.
          </p>
        )}
        {matches.map(({ id, name, help, fields }) => (
          <div
            key={id}
            role="tabpanel"
            id={`policy-panel-${id}`}
            aria-labelledby={`policy-tab-${id}`}
            hidden={current.id !== id}
          >
            {current.id === id && (
              <>
                <div className="biz-heading">
                  <h2>{name}</h2>
                  <span>Version {data.version}</span>
                </div>
                <p className="biz-help">{help}</p>
                {fields.includes('printer') && <SamplePrints paperWidth={Number(draft.paperWidth ?? data.values.paperWidth) || 80} />}
                {editing ? (
                  <fieldset className="biz-fields" disabled={save.isPending || refreshing} aria-label={name}>
                    {fields.map((key) => (
                      <SettingControl
                        key={key}
                        name={key}
                        data={data}
                        edited={draft[key]}
                        problem={errors[key]}
                        change={(value) => change(key, value)}
                      />
                    ))}
                  </fieldset>
                ) : (
                  <Revisions history={latest.history} />
                )}
              </>
            )}
          </div>
        ))}
        <dialog ref={review} className="biz-review" aria-labelledby="review-title">
          <h2 id="review-title">Review changes</h2>
          <p>
            Check the current and proposed values before publishing. New financial rules apply when queued
            records reach ERPNext.
          </p>
          <div className="biz-revision">
            <ChangeList
              changes={Object.fromEntries(
                Object.entries(changes).map(([key, next]) => [key, [data.values[key], next]]),
              )}
            />
          </div>
          {createBanks.length > 0 && (
            <p role="alert">
              Publishing will create ERPNext Bank records for {createBanks.join(', ')}.
              No bank accounts will be created.
            </p>
          )}
          <strong>Reason for changing policy</strong>
          <p>{reason}</p>
          {stale && <p role="alert">A newer version is available. Go back to review it.</p>}
          <div className="biz-actions">
            <button type="button" onClick={() => review.current?.close()}>
              Back to editing
            </button>
            <button
              type="button"
              className="biz-confirm"
              disabled={!canPublish}
              onClick={() => {
                review.current?.close()
                save.mutate()
              }}
            >
              Publish {count} {count === 1 ? 'change' : 'changes'}
            </button>
          </div>
        </dialog>
        {save.error && (
          <p role="alert">
            {save.error instanceof ApiError && save.error.code >= 500
              ? 'Could not confirm publication. Check revision history before retrying.'
              : save.error.message}
          </p>
        )}
        {stale && (
          <p role="alert">
            Another manager published version {latest.version}. Copy your edits before discarding this draft
            to load the latest settings.
          </p>
        )}
        <div className="biz-publish">
          {editing && (
            <div className="biz-actions">
              <div className="biz-field">
                <label htmlFor="policy-reason">
                  Reason for changing policy <span aria-hidden="true">*</span>
                </label>
                <input
                  id="policy-reason"
                  aria-label="Reason for changing policy"
                  required
                  maxLength={400}
                  placeholder="Explain the change for revision history"
                  disabled={save.isPending || refreshing}
                  value={reason}
                  onChange={(e) => explain(e.target.value)}
                />
              </div>
              {(count > 0 || reason || stale) && (
                <button
                  type="button"
                  disabled={save.isPending}
                  onClick={() => {
                    if (confirm('Discard all unpublished edits and the reason for this change?')) {
                      reset()
                      save.reset()
                    }
                  }}
                >
                  Discard
                </button>
              )}
              <button type="submit" disabled={!canPublish}>
                <Save aria-hidden />
                {save.isPending
                  ? 'Publishing…'
                  : count
                    ? `Review ${count}${count === 1 ? ' change' : ' changes'}`
                    : 'Review changes'}
              </button>
            </div>
          )}
          <p role="status">
            {count > 0 && (
              <strong>
                {count} unsaved {count === 1 ? 'change' : 'changes'}
              </strong>
            )}
            {save.isSuccess && !count && (
              <strong className="biz-success">Published version {save.data.version}.</strong>
            )}
            {editing && (
              <span>
                <RefreshCw aria-hidden /> Changes apply immediately on the server and on the next device
                refresh.
              </span>
            )}
          </p>
        </div>
      </form>
    </div>
  )
}
export function BusinessSettings({ session, active }: { session: Session; active: boolean }) {
  const { data, error, refetch } = useQuery({
    queryKey: ['rules', session.user],
    enabled: active,
    queryFn: async () => {
      const settings = await rpc<Settings>('business_settings', session)
      const roles = { ...settings.roles }
      delete roles.special_order
      return {
        ...settings,
        roles,
        values: { defaultTransaction: 'invoice', creditSales: true, ...settings.values },
      }
    },
    retry: false,
    refetchOnWindowFocus: false,
  })
  return (
    <section className="biz biz-settings" hidden={!active}>
      {error && (
        <div role="alert">
          {error.message}{' '}
          <button type="button" onClick={() => refetch()}>
            Reload settings
          </button>
        </div>
      )}
      {data ? (
        <Editor key={session.user} session={session} data={data} refresh={refetch} />
      ) : (
        !error && <p role="status">Loading settings…</p>
      )}
    </section>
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
      {row.kind === 'special_order' && row.state === 'Pending' && (
        <p>This legacy request can only be rejected. Record the reason in the decision notes.</p>
      )}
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
          {row.kind !== 'special_order' && (
            <button
              type="button"
              disabled={act.isPending}
              onClick={() => {
                if (confirm('Approve and apply this request in ERPNext?')) act.mutate('Approved')
              }}
            >
              Approve
            </button>
          )}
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
export function ApprovalCentre({ session, active }: { session: Session; active: boolean }) {
  const [status, filter] = useState('Pending'),
    [start, page] = useState(0)
  const { data, error, isFetching } = useQuery({
    queryKey: ['inbox', session.user, status, start],
    queryFn: () => rpc<{ rows: Entry[]; more: boolean }>('approval_inbox', session, { status, start }),
    enabled: active,
    refetchInterval: 60000,
    retry: false,
  })
  return (
    <section className="biz" hidden={!active}>
      <h2>
        Approval centre{' '}
        {data &&
          status === 'Pending' &&
          start === 0 &&
          '· ' + data.rows.length + (data.more ? '+' : '') + ' pending'}
      </h2>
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
    </section>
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
