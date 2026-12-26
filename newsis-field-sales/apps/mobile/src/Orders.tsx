import { calculate } from '../../../packages/engine'
import { creditCheck, grant, needsDiscount, overdue, shortages } from '../../../packages/sale-rules'
import { ApprovalAction, reviewNames, StockWarnings } from './SaleReview'
import { Checkout, Summary } from './Billing'
import { Title, useDesk, day, when, shortRef, money, Empty, Submit } from './desk'

export function Review() {
  const { state, cart, update, dispatch, run, done, online } = useDesk()
  const customer = state.customers.find((c) => c.id === cart.customerId)
  const total = calculate(cart.lines).total
  const order = cart.order
  if (!customer || !state.sessionId || !cart.lines.length) return <Checkout />
  if (!order && !state.policy?.orders) return <Checkout />
  const special = !!order?.special
  const allowed = state.policy?.orders && (!special || state.policy.specialOrders)
  const excess = Math.max(0, customer.outstanding + total - customer.creditLimit)
  const block = creditCheck({ ...state, online }, customer, cart.lines, total)
  const unavailable = !special && shortages(state.products, cart.lines).length > 0
  const aboveLimit =
    !special &&
    !grant(customer, cart.lines, 'discount') &&
    cart.lines.some((line) => {
      const product = state.products.find((p) => p.sku === line.sku)
      return product && needsDiscount(line, product)
    })
  return (
    <>
      <label>
        Document
        <select
          value={!order ? 'invoice' : special ? 'special' : 'normal'}
          onChange={(e) => {
            const value = e.target.value
            update({
              ...cart,
              order:
                value === 'invoice'
                  ? undefined
                  : {
                      special: value === 'special',
                      ...(order?.replaces && value === 'special' ? { replaces: order.replaces } : {}),
                      reason: order?.reason ?? '',
                      delivery: order?.delivery ?? day(),
                    },
            })
          }}
        >
          <option value="invoice">Sales invoice</option>
          {(state.policy?.orders || order) && <option value="normal">Normal order</option>}
          {(state.policy?.specialOrders || special) && <option value="special">Special order</option>}
        </select>
      </label>
      {!order ? (
        <Checkout />
      ) : (
        <>
          <Title back sub={customer.name}>
            Review {special ? 'special' : 'normal'} order
          </Title>
          <StockWarnings />
          {aboveLimit && <p role="alert">An item discount exceeds its limit. Go back and edit the discount.</p>}
          {overdue(state, customer) && !grant(customer, cart.lines, 'overdue') && (
            <ApprovalAction kind="overdue" customer={customer} />
          )}
          <form
            className="nf-stack"
            onSubmit={(e) => {
              e.preventDefault()
              if (
                !allowed ||
                block ||
                unavailable ||
                aboveLimit ||
                !total ||
                (special && !order.reason.trim())
              )
                return
              run(async () => {
                await dispatch('order', { customerId: customer.id, lines: cart.lines, total, ...order })
                update({ customerId: '', lines: [] })
                done('Order saved for sync. No payment or stock movement.', 'Orders')
              })
            }}
          >
            <Summary lines={cart.lines} />
            <section className="nf-card nf-stack">
              <p>
                {special
                  ? 'Use for bulk quantities, special pricing or unavailable stock. Sales Manager approval submits the same order.'
                  : 'ERPNext checks stock, pricing and credit before accepting your order.'}
              </p>
              <label>
                Requested delivery
                <input
                  type="date"
                  required
                  min={day()}
                  value={order.delivery}
                  onChange={(e) => update({ ...cart, order: { ...order, delivery: e.target.value } })}
                />
              </label>
              <label>
                {special ? 'Special order reason' : 'Notes (optional)'}
                <textarea
                  required={special}
                  maxLength={500}
                  value={order.reason}
                  onChange={(e) => update({ ...cart, order: { ...order, reason: e.target.value } })}
                />
              </label>
              <p>
                Outstanding {money(customer.outstanding)} · Limit {money(customer.creditLimit)}
              </p>
              <p>Projected after invoicing {money(customer.outstanding + total)}</p>
              {excess > 0 && (
                <p className="nf-warn" role="status">
                  Over limit by {money(excess)}
                </p>
              )}
              {block && <p role="alert">{block}</p>}
              {!allowed && <p role="alert">This order type needs approval. Your draft is saved.</p>}
            </section>
            <Submit
              disabled={
                !allowed ||
                !total ||
                !!block ||
                aboveLimit ||
                unavailable ||
                (special && !order.reason.trim()) ||
                order.delivery < day()
              }
              needs={[
                special && !order.reason.trim() && 'a reason',
                unavailable && 'a special order for unavailable stock',
                aboveLimit && 'a discount within the item limit',
                !total && 'a paid item',
                order.delivery < day() && 'a current delivery date',
              ]}
            >
              Queue order · {money(total)}
            </Submit>
          </form>
        </>
      )}
    </>
  )
}

export function Orders() {
  const { state, queue, go, cart, update } = useDesk()
  const orders = state.events.filter((e) => e.type === 'order').reverse()
  return (
    <>
      <Title back sub="Requests saved on this device">
        Sales orders
      </Title>
      <div className="nf-stack">
        {state.policy?.orders && (
          <button type="button" className="nf-primary" onClick={() => go('Sell')}>
            Choose products
          </button>
        )}
        <p>Sync and refresh to see approval, delivery and billing progress.</p>
        {!orders.length && <Empty>No orders on this device.</Empty>}
        {orders.map((e) => {
          const row = queue.find((q) => q.id === e.id)
          const { customerId, special, delivery, lines, reason, review } = e.payload
          const customer = state.customers.find((c) => c.id === customerId)
          const decision = customer?.saleReviews?.find((entry) => entry.id === e.id)
          const status = decision?.status || state.report?.orders?.[e.id] || row?.status || 'Pending'
          const canResume =
            decision &&
            !decision.consumed &&
            lines.length &&
            ((decision.status === 'Rejected' && (special || review)) ||
              (review && decision.status === 'Approved') ||
              (review === 'discount' && decision.status === 'Ready'))
          return (
            <details className="nf-card" key={e.id}>
              <summary>
                <strong>
                  {customer?.name ?? 'Previous route'} {lines.length > 0 && '· ' + money(e.payload.total)}
                </strong>
                <small>
                  {review ? reviewNames[review] : special ? 'Special' : 'Normal'} · {status} ·{' '}
                  {row?.reference || shortRef(e.id)}
                </small>
              </summary>
              <p>
                {when(e.createdAt)}
                {!review && ' · Delivery ' + (decision?.delivery || delivery)}
              </p>
              {reason && <p>{reason}</p>}
              {decision?.resolution && <p>Decision · {decision.resolution}</p>}
              {decision?.delivered !== undefined && (
                <p>
                  Delivered {decision.delivered / 100}% · Billed {(decision.billed ?? 0) / 100}%
                </p>
              )}
              {lines.length > 0 && <Summary lines={lines} />}
              {!!canResume && state.sessionId && (
                <button
                  type="button"
                  className="nf-primary"
                  onClick={() => {
                    if (cart.lines.length && !window.confirm('Replace your open cart with this request?'))
                      return
                    update({
                      customerId,
                      lines,
                      ...(special
                        ? {
                            order: {
                              special,
                              delivery: delivery.localeCompare(day()) < 0 ? day() : delivery,
                              reason,
                              replaces: e.id,
                            },
                          }
                        : {}),
                    })
                    go('Sell')
                  }}
                >
                  {decision?.status === 'Rejected' ? 'Edit and resubmit' : 'Continue sale'}
                </button>
              )}
              {!review &&
                decision?.delivery &&
                customer &&
                state.sessionId &&
                !/Draft|Pending$|Rejected|Cancelled|Closed|Completed/.test(status) && (
                  <ApprovalAction kind="cancel_order" customer={customer} targetId={e.id} />
                )}
            </details>
          )
        })}
      </div>
    </>
  )
}
