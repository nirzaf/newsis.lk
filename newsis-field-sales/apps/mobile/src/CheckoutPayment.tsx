import { creditCheck, overdue } from '../../../packages/sale-rules'
import { operatingBalance } from '../../../packages/payments'
import { useState, type ReactNode } from 'react'
import type { Customer } from '../../../packages/contracts'
import { money, Submit, useDesk, when } from './desk'
import { usePayments } from './PaymentFields'
import { bottleCredit, bottleTypes } from '../../../packages/bottles'
import { BottleReturnFields, bottleRows, type BottleInput } from './Bottles'

export function CheckoutPayment({
  customer,
  total,
  children,
}: {
  customer: Customer
  total: number
  children: ReactNode
}) {
  const { cart, update, state, dispatch, done, run, busy, online } = useDesk()
  const [selected, choose] = useState('')
  const available =
    state.policy?.returnCredits?.filter((c) => c.customerId === customer.id && c.amount > 0) ?? []
  const note = available.find((c) => c.note === selected)
  const types = bottleTypes(state.policy)
  const [bottleInput, setBottleInput] = useState<BottleInput>({})
  const { rows: bottles, errors: bottleErrors } = bottleRows(types, bottleInput)
  const bottleTotal = bottleCredit(bottles)
  const applied = Math.min(note?.amount ?? 0, Math.max(0, total - bottleTotal))
  const { fields, cash, proposed, lines, needs } = usePayments(Math.max(0, total - applied - bottleTotal), true)
  const payments = lines.filter((line) => line.method !== 'Cash')
  const cheque = payments.find((line) => line.method === 'Cheque')?.amount ?? 0
  const owing = total - cash - applied - bottleTotal
  const projected = customer.outstanding + owing
  const excess = Math.max(0, projected - customer.creditLimit)
  const block = creditCheck({ ...state, online }, customer, owing)
  const bottleBlock = bottleTotal > total ? 'Bottle credit cannot exceed the invoice total' : ''
  const valid = !needs.length && !block && !bottleErrors.length && !bottleBlock
  return (
    <form
      className="nf-stack"
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid || busy) return
        run(async () => {
          const event = await dispatch('sale', {
            ...cart,
            cash,
            total,
            reference: '',
            ...(note && applied ? { returnCredit: { note: note.note, amount: applied } } : {}),
            ...(bottles.length ? { bottleReturns: bottles } : {}),
            ...(payments.length ? { payments } : {}),
          })
          update({ customerId: '', lines: [] })
          done('Invoice saved. Pending ERPNext confirmation.', 'Receipt', event.id, true)
        })
      }}
    >
      {children}
      {total > 0 && types.length > 0 && (
        <BottleReturnFields types={types} input={bottleInput} change={setBottleInput} gross={total} />
      )}
      {total > 0 && available.length > 0 && (
        <label className="nf-card nf-stack">
          Approved return credit
          <select value={note?.note ?? ''} onChange={(e) => choose(e.target.value)}>
            <option value="">Do not apply credit</option>
            {available.map((c) => (
              <option key={c.note} value={c.note}>
                {c.note} · {money(c.amount)}
              </option>
            ))}
          </select>
          {applied > 0 && (
            <small>
              Apply {money(applied)} · {money(total - applied)} left to pay
            </small>
          )}
        </label>
      )}
      {applied + bottleTotal === total && total > 0 ? <p>Fully covered by credit.</p> : fields}
      <section className="nf-card nf-stack">
        <h2>Customer balance</h2>
        <div className="nf-row">
          Previous ERP outstanding
          <strong>{customer.serverDue == null ? 'Unavailable' : money(customer.serverDue)}</strong>
        </div>
        {state.downloadedAt && customer.serverDue != null && <small>As of {when(state.downloadedAt)}</small>}
        {customer.serverDue !== customer.outstanding && (
          <div className="nf-row">
            Before this sale, projected<strong>{money(customer.outstanding)}</strong>
          </div>
        )}
        <div className="nf-row">
          New invoice<strong>{money(total)}</strong>
        </div>
        <div className="nf-row">
          Proposed payment<strong>{money(proposed)}</strong>
        </div>
        {!!applied && (
          <div className="nf-row">
            Return credit<strong>{money(applied)}</strong>
          </div>
        )}
        {!!bottleTotal && (
          <div className="nf-row">
            Bottle return credit<strong>{money(bottleTotal)}</strong>
          </div>
        )}
        {proposed + applied + bottleTotal <= total && (
          <>
            <div className="nf-row">
              Invoice after clearance<strong>{money(total - proposed - applied - bottleTotal)}</strong>
            </div>
            <div className="nf-row">
              Projected customer balance
              <strong>{money(customer.outstanding + total - proposed - applied - bottleTotal)}</strong>
            </div>
          </>
        )}
        {(!!customer.pendingCheque || !!cheque) && (
          <div className="nf-row">
            Balance after cheque receipt<strong>{money(operatingBalance(customer) + owing - cheque)}</strong>
          </div>
        )}
        {owing > 0 && (
          <>
            <div className="nf-row">
              On credit until cleared<strong>{money(owing)}</strong>
            </div>
            <div className="nf-row">
              Approved credit limit<strong>{money(customer.creditLimit)}</strong>
            </div>
            <div className="nf-row">
              Projected outstanding<strong>{money(projected)}</strong>
            </div>
            <div className="nf-row">
              Over credit limit<strong>{money(excess)}</strong>
            </div>
            {excess > 0 && !block && (
              <p role="status">The excess will be recorded for review. You can continue.</p>
            )}
          </>
        )}
        {owing > 0 && overdue(state, customer) && (
          <p className="nf-warn" role="status">This customer has overdue invoices. Check the balance before confirming.</p>
        )}
        {block && <p role="alert">{block}</p>}
        <small>Projections assume ERPNext accepts the invoice and all payments clear.</small>
      </section>
      <Submit disabled={!valid} needs={[...needs, block, ...bottleErrors, bottleBlock]}>
        Confirm sale · {money(total - bottleTotal)}
      </Submit>
    </form>
  )
}
