import type { ReactNode } from 'react'
import type { Customer } from '../../../packages/contracts'
import { money, Submit, useDesk, when } from './desk'
import { usePayments } from './PaymentFields'

export function CheckoutPayment({
  customer,
  total,
  children,
}: {
  customer: Customer
  total: number
  children: ReactNode
}) {
  const { cart, update, state, dispatch, done, run, busy } = useDesk()
  const { fields, cash, proposed, lines, needs } = usePayments(total, true)
  const payments = lines.filter((line) => line.method !== 'Cash')
  const owing = total - cash
  const remaining = Math.max(0, customer.creditLimit - customer.outstanding)
  const exceeds = owing > remaining
  const valid = !needs.length && !exceeds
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
            ...(payments.length ? { payments } : {}),
          })
          update({ customerId: '', lines: [] })
          done('Invoice saved. Pending ERPNext confirmation.', 'Receipt', event.id, true)
        })
      }}
    >
      {children}
      {fields}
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
        {proposed <= total && (
          <>
            <div className="nf-row">
              Invoice after clearance<strong>{money(total - proposed)}</strong>
            </div>
            <div className="nf-row">
              Projected customer balance<strong>{money(customer.outstanding + total - proposed)}</strong>
            </div>
          </>
        )}
        {owing > 0 && (
          <>
            <div className="nf-row">
              On credit until cleared<strong>{money(owing)}</strong>
            </div>
            <p>Available credit · {money(remaining)}</p>
          </>
        )}
        {exceeds && <p role="alert">Over the customer's credit limit. Increase the cash payment.</p>}
        <small>Projections assume ERPNext accepts the invoice and all payments clear.</small>
      </section>
      <Submit disabled={!valid} needs={[...needs, exceeds && 'a payment within the credit limit']}>
        Confirm sale · {money(total)}
      </Submit>
    </form>
  )
}
