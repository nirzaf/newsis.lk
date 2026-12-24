import { calculate } from '../../../packages/engine'
import { Checkout, Summary } from './Billing'
import { Title, useDesk, day, when, shortRef, money, Empty, Submit } from './desk'

export function Review() {
  const { state, cart, update, dispatch, run, done } = useDesk()
  const customer = state.customers.find((c) => c.id === cart.customerId)
  const total = calculate(cart.lines).total
  const order = cart.order
  if (!customer || !state.sessionId || !cart.lines.length) return <Checkout />
  if (!order && !state.policy?.orders) return <Checkout />
  const special = !!order?.special
  const allowed = state.policy?.orders && (!special || state.policy.specialOrders)
  const exceeds = customer.outstanding + total > customer.creditLimit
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
          <form
            className="nf-stack"
            onSubmit={(e) => {
              e.preventDefault()
              if (!allowed || exceeds || !total || (special && !order.reason.trim())) return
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
                  ? 'The office must review and approve this request.'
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
              <p>Available credit · {money(Math.max(0, customer.creditLimit - customer.outstanding))}</p>
              {exceeds && <p role="alert">This order exceeds available credit.</p>}
              {!allowed && <p role="alert">This order type needs approval. Your draft is saved.</p>}
            </section>
            <Submit
              disabled={
                !allowed || !total || exceeds || (special && !order.reason.trim()) || order.delivery < day()
              }
              needs={[
                special && !order.reason.trim() && 'a reason',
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
  const { state, queue, go } = useDesk()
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
        <p>
          Choose the document type when you review your cart. A synced reference confirms receipt by ERPNext.
          Check approval with the office.
        </p>
        {!orders.length && <Empty>No orders on this device.</Empty>}
        {orders.map((e) => {
          const row = queue.find((q) => q.id === e.id)
          const { customerId, special, delivery, lines, reason } = e.payload
          return (
            <details className="nf-card" key={e.id}>
              <summary>
                <strong>
                  {state.customers.find((c) => c.id === customerId)?.name ?? 'Previous route'} ·{' '}
                  {money(e.payload.total)}
                </strong>
                <small>
                  {special ? 'Special' : 'Normal'} ·{' '}
                  {state.report?.orders?.[e.id] || row?.status || 'Pending'} ·{' '}
                  {row?.reference || shortRef(e.id)}
                </small>
              </summary>
              <p>
                {when(e.createdAt)} · Delivery {delivery}
              </p>
              {reason && <p>{reason}</p>}
              <Summary lines={lines} />
            </details>
          )
        })}
      </div>
    </>
  )
}
