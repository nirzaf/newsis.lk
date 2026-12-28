import { useState } from 'react'
import { CalendarDays, ReceiptText, Printer } from 'lucide-react'
import { printPreOrder } from './PreOrderPrint'
import './orders.css'
import { calculate } from '../../../packages/engine'
import { creditCheck, grant, needsDiscount, overdue, shortages } from '../../../packages/sale-rules'
import { ApprovalAction, reviewNames, StockWarnings } from './SaleReview'
import { Checkout, Summary } from './Billing'
import { Title, useDesk, day, when, shortRef, money, Empty, Submit } from './desk'

export function Review() {
  const { state, cart, update, dispatch, run, done, online, busy } = useDesk()
  const customer = state.customers.find((c) => c.id === cart.customerId)
  const total = calculate(cart.lines).total
  const order = cart.order
  if (!customer || !state.sessionId || !cart.lines.length) return <Checkout />
  if (order?.special || order?.replaces) {
    return (
      <>
        <Title back sub={customer.name}>
          Legacy Special Order
        </Title>
        <p role="alert">This draft cannot be submitted or converted. Contact your manager for review.</p>
        <Summary lines={cart.lines} />
        <p>Requested delivery · {order.delivery}</p>
        {order.reason && <p>{order.reason}</p>}
      </>
    )
  }
  const allowed = state.policy?.orders
  const excess = Math.max(0, customer.outstanding + total - customer.creditLimit)
  const block = creditCheck({ ...state, online }, customer, cart.lines, total)
  const unavailable = shortages(state.products, cart.lines).length > 0
  const aboveLimit =
    !grant(customer, cart.lines, 'discount') &&
    cart.lines.some((line) => {
      const product = state.products.find((p) => p.sku === line.sku)
      return product && needsDiscount(line, product)
    })
  const invalid =
    !allowed || !total || !!block || aboveLimit || unavailable || !order?.delivery || order.delivery < day()
  return (
    <>
      <fieldset className="nf-transaction" aria-label="Transaction type" disabled={busy}>
        <button
          type="button"
          disabled={!allowed}
          aria-pressed={!!order}
          aria-label="Pre Order"
          onClick={() =>
            !order && update({ ...cart, order: { special: false, delivery: day(), reason: '' } })
          }
        >
          <CalendarDays aria-hidden size={23} />
          Pre Order
          <small>Take an order for future delivery without creating an invoice.</small>
        </button>
        <button
          type="button"
          aria-pressed={!order}
          aria-label="Sales Invoice"
          onClick={() => order && update({ ...cart, order: undefined })}
        >
          <ReceiptText aria-hidden size={23} />
          Sales Invoice
          <small>Invoice goods supplied to the customer now.</small>
        </button>
      </fieldset>
      {!allowed && <p role="status">Pre Orders are disabled for this route.</p>}
      {!order ? (
        <Checkout />
      ) : (
        <>
          <Title back sub={customer.name}>
            Review
          </Title>
          <StockWarnings />
          {aboveLimit && (
            <p role="alert">An item discount exceeds its limit. Go back and edit the discount.</p>
          )}
          {overdue(state, customer) && !grant(customer, cart.lines, 'overdue') && (
            <ApprovalAction kind="overdue" customer={customer} />
          )}
          <form
            className="nf-stack"
            onSubmit={(e) => {
              e.preventDefault()
              if (invalid || busy) return
              run(async () => {
                await dispatch('order', {
                  customerId: customer.id,
                  lines: cart.lines,
                  total,
                  special: false,
                  reason: order.reason,
                  delivery: order.delivery,
                })
                update({ customerId: '', lines: [] })
                done('Pre Order saved successfully. No invoice or payment has been created.', 'Orders')
              })
            }}
          >
            <Summary lines={cart.lines} />
            <section className="nf-card nf-stack">
              <p>ERPNext checks stock, pricing and credit before accepting your Pre Order.</p>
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
                Notes (optional)
                <textarea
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
            </section>
            <Submit
              disabled={invalid}
              needs={[
                unavailable && 'quantities within available stock',
                aboveLimit && 'a discount within the item limit',
                !total && 'a paid item',
                order.delivery < day() && 'a current delivery date',
              ]}
            >
              Queue Pre Order · {money(total)}
            </Submit>
          </form>
        </>
      )}
    </>
  )
}

function PrintConfirmation({ id }: { id: string }) {
  const { state, queue, lastSync, busy, run } = useDesk()
  const [copy, setCopy] = useState(false)
  const [sent, setSent] = useState(false)
  return (
    <>
      <button
        type="button"
        className="nf-secondary"
        disabled={busy}
        onClick={() => {
          setSent(false)
          run(async () => {
            await printPreOrder({ state, queue, lastSync, version: 0 }, id, copy)
            setCopy(true)
            setSent(true)
          })
        }}
      >
        <Printer size={20} aria-hidden />
        {copy ? 'Reprint confirmation' : 'Print confirmation'}
      </button>
      {sent && <small role="status">Confirmation sent to printer.</small>}
    </>
  )
}

function progress(value: number | undefined, label: string) {
  if (value === undefined) return
  if (value === 0) return `Not ${label.toLowerCase()}`
  return value >= 10000 ? label : `Partially ${label}`
}

const submittedStatuses = ['To Deliver and Bill', 'To Deliver', 'To Bill', 'Completed', 'On Hold', 'Closed']

export function Orders() {
  const { state, queue, go, cart, update } = useDesk()
  const [query, setQuery] = useState('')
  const [ordered, setOrdered] = useState('')
  const [requested, setRequested] = useState('')
  const [sync, setSync] = useState('')
  const [progressFilter, setProgress] = useState('')
  const orders = state.events.filter((e) => e.type === 'order').reverse()
  const matches = orders
    .map((e) => {
      const row = queue.find((q) => q.id === e.id)
      const { customerId, special, delivery, lines, reason, review } = e.payload
      const customer = state.customers.find((c) => c.id === customerId)
      const decision = customer?.saleReviews?.find((entry) => entry.id === e.id)
      const status = decision?.status || state.report?.orders?.[e.id]
      const reference = decision?.reference || row?.reference
      const syncStatus =
        row?.status === 'Pending' ? 'Pending Sync' : row?.status || (status ? 'Synced' : 'Saved locally')
      const deliveryDate = !review && (decision?.delivery || delivery)
      const delivered = progress(decision?.delivered, 'Delivered')
      const invoiced = progress(decision?.billed, 'Invoiced')
      const erp = status?.replace(/^Approved · /, '')
      const docstatus = decision?.docstatus
      const orderDate = decision?.orderDate ?? day(e.createdAt)
      const submission =
        docstatus === 0
          ? 'Draft'
          : docstatus === 1
            ? 'Submitted'
            : docstatus === 2
              ? 'Cancelled'
              : erp && submittedStatuses.includes(erp)
                ? 'Submitted'
                : erp

      if (
        (ordered && orderDate !== ordered) ||
        (requested && deliveryDate !== requested) ||
        (sync && syncStatus !== sync) ||
        (progressFilter && ![submission, delivered, invoiced].includes(progressFilter)) ||
        ![customer?.name, customerId, e.id, shortRef(e.id), reference]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      )
        return null
      const canResume =
        !special &&
        review &&
        decision &&
        !decision.consumed &&
        lines.length &&
        (decision.status === 'Rejected' ||
          decision.status === 'Approved' ||
          (review === 'discount' && decision.status === 'Ready'))
      return (
        <details className="nf-card nf-order" key={e.id}>
          <summary>
            <strong>
              {customer?.name ?? 'Previous route'} {lines.length > 0 && `· ${money(e.payload.total)}`}
            </strong>
            <small>
              {special ? 'Legacy Special Order' : review ? reviewNames[review] : 'Pre Order'}
              {status && ` · ${status}`} · {shortRef(e.id)}
            </small>
            <small>
              {syncStatus}
              {reference && ` · ${reference}`}
              {submission && submission !== erp && ` · ${submission}`}
            </small>
          </summary>
          <p>
            Saved locally · {when(e.createdAt)} · {day(e.createdAt)}
          </p>
          <small>Local reference · {e.id}</small>
          {!review && <p>Order date · {orderDate}</p>}
          {deliveryDate && <p>Requested delivery · {deliveryDate}</p>}
          {reason && <p>{reason}</p>}
          {special && <p>Legacy record. Contact your manager for resolution. Resubmission is unavailable.</p>}
          {decision?.resolution && <p>Decision · {decision.resolution}</p>}
          {delivered && (
            <p>
              Delivery · {delivered} ({(decision?.delivered ?? 0) / 100}%)
            </p>
          )}
          {invoiced && (
            <p>
              Billing · {invoiced} ({(decision?.billed ?? 0) / 100}%)
            </p>
          )}
          {lines.length > 0 && <Summary lines={lines} />}
          {!special && !review && lines.length > 0 && <PrintConfirmation id={e.id} />}
          {!!canResume && state.sessionId && (
            <button
              type="button"
              className="nf-primary"
              onClick={() => {
                if (cart.lines.length && !window.confirm('Replace your open cart with this request?')) return
                update({ customerId, lines })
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
            submission === 'Submitted' &&
            status &&
            !/Draft|Pending$|Rejected|Cancelled|Closed|Completed/.test(status) && (
              <ApprovalAction kind="cancel_order" customer={customer} targetId={e.id} />
            )}
        </details>
      )
    })
    .filter(Boolean)
  return (
    <>
      <Title back sub="Orders and requests saved on this device">
        Pre Orders
      </Title>
      <div className="nf-stack">
        {state.policy?.orders && (
          <button type="button" className="nf-primary" onClick={() => go('Sell')}>
            Choose products
          </button>
        )}
        <p>Sync and refresh to see approval, delivery and billing progress.</p>
        {!!orders.length && (
          <>
            <label>
              Search orders
              <input
                type="search"
                placeholder="Customer, local reference or ERPNext number"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <details className="nf-card">
              <summary>Filters{(ordered || requested || sync || progressFilter) && ' applied'}</summary>
              <div className="nf-stack">
                <label>
                  Order date
                  <input type="date" value={ordered} onChange={(e) => setOrdered(e.target.value)} />
                </label>
                <label>
                  Requested delivery date
                  <input type="date" value={requested} onChange={(e) => setRequested(e.target.value)} />
                </label>
                <label>
                  Sync status
                  <select value={sync} onChange={(e) => setSync(e.target.value)}>
                    <option value="">All sync statuses</option>
                    {['Saved locally', 'Pending Sync', 'Syncing', 'Synced', 'Failed', 'Conflict'].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Fulfilment status
                  <select value={progressFilter} onChange={(e) => setProgress(e.target.value)}>
                    <option value="">All statuses</option>
                    {[
                      'Draft',
                      'Submitted',
                      'Not delivered',
                      'Partially Delivered',
                      'Delivered',
                      'Not invoiced',
                      'Partially Invoiced',
                      'Invoiced',
                      'Cancelled',
                      'Closed',
                    ].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <button
                  className="nf-secondary"
                  type="button"
                  onClick={() => {
                    setOrdered('')
                    setRequested('')
                    setSync('')
                    setProgress('')
                    setQuery('')
                  }}
                >
                  Clear filters
                </button>
              </div>
            </details>
          </>
        )}
        {!orders.length ? (
          <Empty>No orders on this device.</Empty>
        ) : !matches.length ? (
          <Empty>No matching orders.</Empty>
        ) : (
          matches
        )}
      </div>
    </>
  )
}
