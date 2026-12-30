import { validAllocations } from '../../../packages/invoice-holds'
import { collectable, operatingBalance } from '../../../packages/payments'
import { balance } from '../../../packages/engine'
import { useState } from 'react'
import type { Invoice, Payloads } from '../../../packages/contracts'
import {
  Amount,
  cents,
  CustomerSelect,
  Empty,
  Lock,
  money,
  Row,
  shortRef,
  Submit,
  Title,
  useDesk,
  when,
} from './desk'
import { usePayments } from './PaymentFields'

function available(invoice: Invoice) {
  return collectable(invoice, balance(invoice))
}

export function oldestFirst(invoices: Invoice[], amount: number) {
  const selection: Record<string, string> = {}
  const ordered = invoices
    .slice()
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id))
  for (const invoice of ordered) {
    const part = Math.min(available(invoice), amount)
    if (part <= 0) continue
    selection[invoice.id] = (part / 100).toFixed(2)
    amount -= part
  }
  return { selection, advance: amount ? (amount / 100).toFixed(2) : '' }
}

export function allocate(invoices: Invoice[], selection: Record<string, string>) {
  const allocations: Payloads['payment']['allocations'] = []
  let total = 0
  for (const invoice of invoices) {
    const raw = selection[invoice.id]
    if (!raw) continue
    const amount = cents(raw)
    if (amount === null || amount <= 0 || amount > available(invoice)) return null
    total += amount
    if (!Number.isSafeInteger(total)) return null
    allocations.push({ invoiceId: invoice.id, amount })
  }
  return { allocations, total }
}

export function Collections({ initial }: { initial?: string }) {
  const { state, run, dispatch, done, go, busy, queue } = useDesk()
  const [customerId, select] = useState(initial ?? '')
  const [selection, setSelection] = useState<Record<string, string>>({})
  const [received, setReceived] = useState('')
  const [advance, setAdvance] = useState('')
  const customer = state.customers.find((c) => c.id === customerId)
  const invoices = state.invoices
    .filter((i) => i.customerId === customerId && available(i) > 0)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id))
  const previous = state.events
    .filter((e) => e.type === 'payment' && e.payload.customerId === customerId)
    .reverse()
  const allocated = allocate(invoices, selection)
  const unavailable = Object.entries(selection).some(([id, value]) =>
    value && !invoices.some((i) => i.id === id),
  )
  const extra = advance ? cents(advance) : 0
  const amount = (allocated?.total ?? 0) + (extra ?? 0)
  const { fields, lines, needs, split, reset } = usePayments(amount, false)
  const method = split ? 'Split' : lines[0].method
  const canSubmit =
    customer &&
    allocated &&
    !unavailable &&
    allocated.allocations.length <= 100 &&
    extra !== null &&
    (!extra || state.policy?.advances !== false) &&
    (!received || cents(received) === amount) &&
    Number.isSafeInteger(amount) &&
    amount > 0 &&
    !needs.length
  return (
    <>
      <Title back={!!initial} sub={!customer ? 'Choose a customer to collect a payment' : undefined}>
        Collections
      </Title>
      {!state.sessionId ? (
        <Lock />
      ) : (
        <div className="nf-stack">
          <CustomerSelect
            owingFirst
            selected={customerId}
            change={(id) => {
              select(id)
              setSelection({})
              setReceived('')
              setAdvance('')
              reset()
            }}
          />
          {customer && (
            <form
              className="nf-stack"
              onSubmit={(e) => {
                e.preventDefault()
                if (!canSubmit || !allocated || busy) return
                if (
                  !window.confirm(
                    `Record ${money(amount)} for ${customer.name} by ${lines.map((l) => l.method + ' ' + money(l.amount)).join(' + ')}?`,
                  )
                )
                  return
                run(async () => {
                  const event = await dispatch('payment', {
                    customerId,
                    allocations: allocated.allocations,
                    ...(extra ? { advance: extra } : {}),
                    ...(split ? { method: 'Split' as const, amount, payments: lines } : lines[0]),
                  })
                  done(
                    extra && method === 'Cash'
                      ? 'Advance recorded. Pending ERPNext confirmation.'
                      : method !== 'Cash'
                        ? 'Payment recorded for verification.'
                        : 'Cash collection saved. Pending ERPNext confirmation.',
                    'Receipt',
                    event.id,
                    true,
                  )
                })
              }}
            >
              <div className="nf-card nf-stack">
                <h2>Allocate payment</h2>
                <div className="nf-row">
                  ERP outstanding
                  <strong>{customer.serverDue == null ? 'Unavailable' : money(customer.serverDue)}</strong>
                </div>
                {state.downloadedAt && customer.serverDue != null && (
                  <small>As of {when(state.downloadedAt)}</small>
                )}
                {!!customer.pendingCheque && (
                  <div className="nf-row">
                    Cheques pending clearance<strong>{money(customer.pendingCheque)}</strong>
                  </div>
                )}
                <div className="nf-row">
                  {customer.pendingCheque ? 'Balance after cheque receipt' : 'Current projected balance'}
                  <strong>{money(operatingBalance(customer))}</strong>
                </div>
                {!!customer.pendingBank && (
                  <div className="nf-row">
                    Transfers pending verification<strong>{money(customer.pendingBank)}</strong>
                  </div>
                )}
                {!!customer.advanceBalance && (
                  <div className="nf-row">
                    Available customer credit<strong>{money(customer.advanceBalance)}</strong>
                  </div>
                )}
                {!!customer.pendingAdvance && (
                  <div className="nf-row">
                    Advance pending confirmation<strong>{money(customer.pendingAdvance)}</strong>
                  </div>
                )}
                {customer.bouncedCheque && (
                  <p role="alert">Credit on hold after a returned cheque. Contact finance.</p>
                )}
                <Amount
                  label="Amount received"
                  value={received}
                  required={false}
                  change={(value) => {
                    setReceived(value)
                    const next = oldestFirst(invoices, cents(value) ?? 0)
                    setSelection(next.selection)
                    setAdvance(next.advance)
                  }}
                />
                <small>
                  Oldest invoices first. Edit the amounts below to change the allocation. Pending payments are
                  reserved until finance reviews them.
                </small>
                {unavailable && (
                  <div role="alert" className="nf-stack">
                    An invoice you selected is no longer outstanding. Review the payment before continuing.
                    <button type="button" className="nf-secondary" onClick={() => {
                      setSelection({})
                      setReceived('')
                      setAdvance('')
                      reset()
                    }}>Clear allocation</button>
                  </div>
                )}
                {!unavailable && received && cents(received) !== amount && (
                  <p role="alert">Check the allocation against the amount received.</p>
                )}
                {invoices.map((i) => (
                  <div key={i.id} className="nf-row">
                    <div className="nf-grow">
                      <strong>{shortRef(i.reference)}</strong>
                      <small>{when(i.createdAt)}</small>
                      {i.serverDue != null && i.serverDue !== available(i) && (
                        <small>ERP due {money(i.serverDue)}</small>
                      )}
                      <button
                        type="button"
                        className="nf-fill"
                        onClick={() =>
                          setSelection({
                            ...selection,
                            [i.id]: (available(i) / 100).toFixed(2),
                          })
                        }
                      >
                        {money(available(i))} due
                      </button>
                    </div>
                    <input
                      aria-label={`Allocate to ${i.reference}`}
                      className="nf-allocation"
                      inputMode="decimal"
                      maxLength={15}
                      placeholder="0.00"
                      value={selection[i.id] || ''}
                      onChange={(e) => setSelection({ ...selection, [i.id]: e.target.value })}
                    />
                  </div>
                ))}
                {!invoices.length && (
                  <Empty>
                    {state.policy?.advances === false
                      ? 'No invoices available.'
                      : 'No invoices available. You can record an advance.'}
                  </Empty>
                )}
                {!allocated && (
                  <p role="alert">Enter a positive amount up to the balance due, or leave the field empty.</p>
                )}
                {state.policy?.advances !== false ? (
                  <>
                    <Amount
                      label="Unallocated customer advance"
                      value={advance}
                      change={setAdvance}
                      required={false}
                    />
                    {!!extra && (
                      <p role="status">
                        {money(extra)} will remain as customer credit for future invoices after clearance.
                      </p>
                    )}
                  </>
                ) : (
                  !!extra && <p role="alert">Advances are disabled. Reduce the amount received.</p>
                )}
              </div>
              {fields}
              {previous.length > 0 && (
                <div className="nf-list">
                  {previous.map(
                    (e) =>
                      e.type === 'payment' && (
                        <Row
                          key={e.id}
                          label={`${!validAllocations(e.payload) ? 'Review required · ' : e.payload.amount > e.payload.allocations.reduce((sum, a) => sum + a.amount, 0) ? 'Advance · ' : ''}${e.payload.method} · ${money(e.payload.amount)}`}
                          detail={
                            when(e.createdAt) +
                            ' · ' +
                            (queue.find((q) => q.id === e.id)?.status ?? 'Saved') +
                            (e.payload.method === 'Cash' ? '' : ' · Check finance clearance')
                          }
                          onClick={() => go('Receipt', e.id)}
                        />
                      ),
                  )}
                </div>
              )}
              <Submit
                disabled={!canSubmit}
                needs={[
                  amount <= 0 && 'an amount',
                  ...needs,
                  allocated && allocated.allocations.length > 100 && 'up to 100 invoices',
                ]}
              >
                Record payment · {money(amount)}
              </Submit>
            </form>
          )}
        </div>
      )}
    </>
  )
}
