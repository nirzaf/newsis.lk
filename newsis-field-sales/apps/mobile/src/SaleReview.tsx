import { useState } from 'react'
import type { Customer, Payloads } from '../../../packages/contracts'
import { calculate } from '../../../packages/engine'
import { matchesQuote, shortages } from '../../../packages/sale-rules'
import { day, shortRef, useDesk } from './desk'

export function StockWarnings() {
  const { state, cart, update } = useDesk()
  const below = shortages(state.products, cart.lines)
  if (!below.length) return null
  return (
    <section className="nf-card nf-stack" role="status">
      <strong className="nf-warn">Insufficient vehicle stock</strong>
      {below.map(({ sku, name, projected, unit }) => (
        <div key={sku}>
          {name} · Projected balance {projected} {unit}
          <button type="button" className="nf-link" onClick={() =>
            update({ ...cart, lines: cart.lines.filter((line) => line.sku !== sku) })
          }>Remove {sku}</button>
        </div>
      ))}
      <small>
        {cart.order
          ? 'Reduce the quantity to available stock before saving a Pre Order.'
          : 'Go back and reduce or remove these items before confirming the invoice.'}
      </small>
    </section>
  )
}

export const reviewNames = {
  discount: 'Discount exception',
  overdue: 'Overdue credit exception',
  cancel_invoice: 'Invoice cancellation',
  cancel_order: 'Order cancellation',
}

export function ApprovalAction({
  kind,
  customer,
  targetId,
}: {
  kind: Exclude<NonNullable<Payloads['order']['review']>, 'discount'>
  customer: Customer
  targetId?: string
}) {
  const { state, cart, run, busy, dispatch, done, queue, update } = useDesk()
  const [reason, setReason] = useState('')
  const lines = targetId ? [] : cart.lines
  const prior = state.events.findLast(
    (event) =>
      event.type === 'order' &&
      event.payload.customerId === customer.id &&
      event.payload.review === kind &&
      event.payload.targetId === targetId &&
      matchesQuote(event.payload.lines, lines),
  )
  const last = prior && customer.saleReviews?.find((review) => review.id === prior.id)
  if (prior && !last?.consumed && last?.status !== 'Rejected') {
    const status = last?.status || queue.find((row) => row.id === prior.id)?.status || 'Pending'
    return (
      <small role="status">
        {reviewNames[kind]} · {shortRef(prior.id)} · {status}
      </small>
    )
  }
  return (
    <details className="nf-card">
      <summary>{targetId ? 'Request cancellation' : reviewNames[kind]}</summary>
      <div className="nf-stack">
        {last?.status === 'Rejected' && <small className="nf-warn">Rejected · {last.resolution}</small>}
        {!targetId && (
          <small>
            The basket moves to Pre Orders. Sync to check the decision. Approval covers one use.
          </small>
        )}
        <label>
          Reason for {reviewNames[kind].toLowerCase()}
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        </label>
        <button
          type="button"
          className="nf-secondary"
          disabled={busy || !reason.trim()}
          onClick={() =>
            run(async () => {
              await dispatch('order', {
                customerId: customer.id,
                lines,
                total: calculate(lines).total,
                special: false,
                review: kind,
                reason: reason.trim(),
                delivery: day(),
                ...(targetId ? { targetId } : {}),
              })
              if (!targetId) update({ customerId: '', lines: [] })
              done('Request queued for review. Sync to check the decision.', 'Orders')
            })
          }
        >
          Send for approval
        </button>
      </div>
    </details>
  )
}
