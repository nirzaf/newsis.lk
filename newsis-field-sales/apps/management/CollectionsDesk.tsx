import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { rpc, type Session } from '../../packages/client'
import { cents, money, shortRef } from '../mobile/src/desk'

type Desk = {
  rows: { id: string; customer: string; amount: number; method: string; status: string; due: string }[]
  advances: { id: string; customer: string; balance: number }[]
  reminders: { id: string; customer: string; due: string }[]
  more: boolean
}
type Receipt = {
  customer: string
  recorded: string
  amount: number
  credit: number
  canReview: boolean
  status: string
  method: string
  bank?: string
  due?: string
  reference?: string
  voucher?: string
  allocations: Record<string, number>
  invoices: { invoice: string; due: number; date: string }[]
  history: {
    action: string
    creation: string
    officer: string
    invoice?: string
    amount_cents: number
    balance_cents: number
  }[]
}
type Props = { session: Session; locked: boolean }

function Proof({ id, session, method }: Pick<Props, 'session'> & { id: string; method: string }) {
  const [images, show] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // No persistent cache, URLs or attachments in ordinary register responses.
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          if (images.length) return show([])
          setBusy(true)
          setError('')
          try {
            show(await rpc<string[]>('collection_proof', session, { id }))
          } catch {
            setError('Proof unavailable. Check the original before approving.')
          } finally {
            setBusy(false)
          }
        }}
      >
        {busy ? 'Loading proof…' : images.length ? 'Hide proof' : 'Review proof'}
      </button>
      {error && <p role="alert">{error}</p>}
      {images.map((src, i) => (
        <img
          key={i === 1 ? 'back' : 'front'}
          src={src}
          style={{ width: '100%', maxWidth: 480, height: 'auto' }}
          alt={method === 'Bank' ? 'Bank transfer proof' : i === 1 ? 'Cheque back' : 'Cheque front'}
        />
      ))}
    </>
  )
}

function Review({ id, session, locked }: Props & { id: string }) {
  const client = useQueryClient()
  const { data, error } = useQuery({
    queryKey: ['collection', session.user, id],
    queryFn: () => rpc<Receipt>('collection_desk?id=' + encodeURIComponent(id), session),
    gcTime: 0,
    retry: false,
  })
  const [reference, setReference] = useState('')
  const [selected, choose] = useState('')
  const [value, change] = useState('')
  const action = useMutation({
    mutationFn: ({ method, body }: { method: string; body: object }) => rpc(method, session, body),
    onSuccess: async () => {
      setReference('')
      change('')
      choose('')
      await Promise.all(
        ['collection', 'dashboard'].map((key) => client.invalidateQueries({ queryKey: [key] })),
      )
    },
  })
  if (!data) return <p role={error ? 'alert' : 'status'}>{error?.message || 'Loading receipt…'}</p>
  const invoice = data.invoices.find((i) => i.invoice === selected)
  const amount = cents(value) ?? 0
  const limit = Math.min(data.credit, invoice?.due ?? 0)
  const disabled = locked || !data.canReview || action.isPending
  const needsReference = data.method === 'Bank' && data.status === 'Received' && !data.reference
  return (
    <section aria-label="Receipt details">
      <h3>
        {data.customer} · {money(data.amount)} · {data.status}
      </h3>
      <p>
        {[data.recorded, data.method, data.bank, data.reference, data.voucher].filter(Boolean).join(' · ')}
      </p>
      <p>Receipt {id}</p>
      {!data.canReview && <p role="status">Another accounts officer must review your own collection.</p>}
      {Object.entries(data.allocations).map(([key, part]) => (
        <p key={key}>
          {key} · {money(part)}
        </p>
      ))}
      {data.method !== 'Cash' && <Proof id={id} session={session} method={data.method} />}
      {needsReference && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (
              disabled ||
              !reference.trim() ||
              !confirm('Clear ' + money(data.amount) + ' after checking the reference on the bank statement?')
            )
              return
            action.mutate({
              method: 'verify_collection',
              body: { id, status: 'Cleared', reference: reference.trim() },
            })
          }}
        >
          <label>
            Bank transfer reference
            <input
              required
              maxLength={40}
              autoComplete="off"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              disabled={disabled}
            />
          </label>
          <button type="submit" disabled={disabled || !reference.trim()}>
            Verify and clear transfer
          </button>
          <p>
            This older receipt needs the reference on the bank statement. Check the proof and any prior
            payments first.
          </p>
        </form>
      )}
      {data.history.map((h) => (
        <p key={h.creation + h.action}>
          {h.creation} · {h.action} · {h.officer}
          {h.invoice &&
            ' · ' + h.invoice + ' · ' + money(h.amount_cents) + ' · Remaining ' + money(h.balance_cents)}
        </p>
      ))}
      {data.credit > 0 && (
        <>
          <h3>Available advance · {money(data.credit)}</h3>
          {!data.invoices.length ? (
            <p>No open invoices for this account.</p>
          ) : (
            <form
              className="tools"
              onSubmit={(event) => {
                event.preventDefault()
                if (
                  disabled ||
                  !invoice ||
                  amount <= 0 ||
                  amount > limit ||
                  !confirm('Apply ' + money(amount) + ' to ' + selected + '?')
                )
                  return
                action.mutate({
                  method: 'allocate_advance',
                  body: {
                    id,
                    invoice: selected,
                    amount,
                    expected: data.credit,
                    requestId: crypto.randomUUID(),
                  },
                })
              }}
            >
              <label>
                Invoice
                <select
                  value={selected}
                  required
                  onChange={(e) => {
                    choose(e.target.value)
                    const found = data.invoices.find((i) => i.invoice === e.target.value)
                    change(found ? (Math.min(data.credit, found.due) / 100).toFixed(2) : '')
                  }}
                >
                  <option value="">Choose invoice</option>
                  {data.invoices.map((i) => (
                    <option key={i.invoice} value={i.invoice}>
                      {i.invoice} · {i.date} · {money(i.due)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Apply (LKR)
                <input
                  inputMode="decimal"
                  maxLength={15}
                  value={value}
                  required
                  onChange={(e) => change(e.target.value)}
                />
              </label>
              <button type="submit" disabled={disabled || !amount || amount > limit}>
                Apply advance
              </button>
              {value && (!amount || amount > limit) && (
                <p role="alert">Enter a positive amount up to {money(limit)}.</p>
              )}
            </form>
          )}
        </>
      )}
      {data.method === 'Cheque' && data.status === 'Cleared' && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            if (
              confirm(
                'Return this cleared cheque? This reverses the ERP payment and blocks customer credit until finance approval.',
              )
            )
              action.mutate({ method: 'verify_collection', body: { id, status: 'Bounced' } })
          }}
        >
          Return cleared cheque
        </button>
      )}
      {action.error && (
        <p role="alert">
          {needsReference
            ? 'Clearance failed. Refresh the register and check whether the bank reference was already used.'
            : 'Action failed. Refresh the receipt and review the ERP balance before retrying.'}
        </p>
      )}
      {action.isSuccess && <p role="status">Register updated.</p>}
    </section>
  )
}

function Register({ session, locked }: Props) {
  const client = useQueryClient()
  const [id, select] = useState('')
  const [start, page] = useState(0)
  const { data, error } = useQuery({
    queryKey: ['collection', session.user, 'desk', start],
    queryFn: () => rpc<Desk>('collection_desk?start=' + start, session),
    retry: false,
    gcTime: 0,
    refetchInterval: 60000,
  })
  if (!data) return <p role={error ? 'alert' : 'status'}>{error?.message || 'Loading collections…'}</p>
  return (
    <section
      className="sales-setup print:hidden"
      style={{ overflowWrap: 'anywhere' }}
      aria-label="Accounts review"
    >
      <h2>Finance review</h2>
      {!!data.reminders.length && (
        <div className="tools">
          <strong>Cheques due for deposit</strong>
          {data.reminders.map((r) => (
            <button key={r.id} type="button" onClick={() => select(r.id)}>
              {r.customer} · {r.due} · {shortRef(r.id)}
            </button>
          ))}
        </div>
      )}
      {!!data.advances.length && (
        <div className="tools">
          <strong>Unallocated advances</strong>
          {data.advances.map((r) => (
            <button key={r.id} type="button" onClick={() => select(r.id)}>
              {r.customer} · {money(r.balance)} · {shortRef(r.id)}
            </button>
          ))}
        </div>
      )}
      <div className="tools">
        <label style={{ maxWidth: '100%', flex: '1 1 240px' }}>
          Review a receipt
          <select value={id} onChange={(e) => select(e.target.value)}>
            <option value="">Choose receipt</option>
            {id && !data.rows.some((r) => r.id === id) && <option value={id}>{shortRef(id)}</option>}
            {data.rows.map((r) => (
              <option key={r.id} value={r.id}>
                {r.customer} · {r.method} · {money(r.amount)} · {r.status} · {shortRef(r.id)}
              </option>
            ))}
          </select>
        </label>
        {start > 0 && (
          <button
            type="button"
            onClick={() => {
              select('')
              page(start - 30)
            }}
          >
            Newer receipts
          </button>
        )}
        {data.more && (
          <button
            type="button"
            onClick={() => {
              select('')
              page(start + 30)
            }}
          >
            Older receipts
          </button>
        )}
        <button type="button" onClick={() => client.invalidateQueries({ queryKey: ['collection'] })}>
          Refresh register
        </button>
      </div>
      {id && <Review key={id} id={id} session={session} locked={locked} />}
    </section>
  )
}

type Hold = {
  id: string
  customer: string
  amount: number
  prior: string
  status: '' | 'Pending' | 'Rejected'
  reason: string
}

function HoldReview({ hold, session, locked }: Props & { hold: Hold }) {
  const [reason, edit] = useState('')
  const client = useQueryClient()
  const request = useMutation({
    mutationFn: () =>
      rpc('verify_collection', session, {
        id: hold.id,
        status: 'Request review',
        prior: hold.prior,
        reason: reason.trim(),
      }),
    onSuccess: () =>
      Promise.all(['collection', 'inbox'].map((key) => client.invalidateQueries({ queryKey: [key] }))),
  })
  const disabled = locked || request.isPending || request.isSuccess
  return (
    <section aria-label={'Credit hold for ' + hold.customer}>
      <h3>
        {hold.customer} · {money(hold.amount)} · {shortRef(hold.id)}
      </h3>
      {hold.status === 'Pending' || request.isSuccess ? (
        <p role="status">Awaiting finance review. Credit remains blocked.</p>
      ) : (
        <>
          {hold.status === 'Rejected' && <p>Finance declined · {hold.reason}</p>}
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (!disabled && reason.trim()) request.mutate()
            }}
          >
            <label>
              Reason for release
              <input
                required
                value={reason}
                maxLength={500}
                disabled={disabled}
                onChange={(e) => edit(e.target.value)}
                placeholder="Describe the resolution"
              />
            </label>
            <button type="submit" disabled={disabled || !reason.trim()}>
              {hold.status === 'Rejected' ? 'Resubmit to finance' : 'Request finance review'}
            </button>
          </form>
          {request.error && (
            <p role="alert">
              Could not request a review. Refresh the credit holds and check the latest decision.
            </p>
          )}
        </>
      )}
    </section>
  )
}

function CreditHolds({ session, locked }: Props) {
  const [start, page] = useState(0)
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ['collection', session.user, 'holds', start],
    queryFn: () => rpc<{ holds: Hold[]; more: boolean }>(`collection_desk?holds=1&start=${start}`, session),
    refetchInterval: 60000,
    gcTime: 0,
    retry: false,
  })
  return (
    <section
      className="sales-setup print:hidden"
      aria-label="Bounced cheque credit holds"
      style={{ overflowWrap: 'anywhere' }}
    >
      <div className="tools">
        <h2>Credit holds</h2>
        <button type="button" disabled={isFetching} onClick={() => refetch()}>
          Refresh holds
        </button>
      </div>
      {error && <p role="alert">Could not load the latest credit holds. Try refreshing.</p>}
      {data && (
        <>
          {data.holds.length ? (
            <p>
              Cash sales remain available. A different accounts officer must decide each request. With one
              accounts officer, ask a supervisor to submit.
            </p>
          ) : (
            <p>No active holds on this page.</p>
          )}
          {data.holds.map((hold) => (
            <HoldReview key={hold.id + hold.prior} hold={hold} session={session} locked={locked || !!error} />
          ))}
          {start > 0 && (
            <button type="button" onClick={() => page(start - 30)}>
              Previous holds
            </button>
          )}
          {data.more && (
            <button type="button" onClick={() => page(start + 30)}>
              More holds
            </button>
          )}
        </>
      )}
    </section>
  )
}

export function CollectionsDesk({ session, locked, holdsOnly = false }: Props & { holdsOnly?: boolean }) {
  return (
    <>
      <CreditHolds session={session} locked={locked} />
      {!holdsOnly && <Register session={session} locked={locked} />}
    </>
  )
}
