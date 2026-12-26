import { useState } from 'react'
import { citiesFor, districts } from '../../../packages/locations'
import type { Customer, Payloads } from '../../../packages/contracts'
import type { Policy } from '../../../packages/policy'
import { cents, Find, money, Row, useDesk } from './desk'

export function OutletLookup() {
  const { state, go } = useDesk()
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const digits = term.replace(/\D/g, '').slice(-9)
  const matches = term
    ? state.customers.filter(
        (c) =>
          c.name.toLowerCase().includes(term) ||
          (digits && [c.phone, c.mobile].some((n) => n?.replace(/\D/g, '').includes(digits))),
      )
    : []
  return (
    <section className="nf-card nf-stack">
      <h2>Check for an existing outlet</h2>
      <Find label="Search route by name or phone" value={query} change={setQuery} />
      {term && !matches.length && <small>No match on this route.</small>}
      {matches.slice(0, 5).map((c) => (
        <Row key={c.id} label={c.name} detail={c.address || c.phone} onClick={() => go('Customer', c.id)} />
      ))}
      {matches.length > 5 && <small>Keep typing to narrow the results.</small>}
    </section>
  )
}

export function OutletChoice({
  label,
  options,
  value,
  change,
}: {
  label: string
  options?: string[]
  value: string
  change: (value: string) => void
}) {
  if (!options?.length) return null
  return (
    <label>
      {label}
      <select required value={value} onChange={(e) => change(e.target.value)}>
        <option value="">Choose {label.toLowerCase()}</option>
        {options.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
    </label>
  )
}

export function OutletLocation({
  onChange,
}: {
  onChange?: (value: { district: string; town: string }) => void
}) {
  const { state } = useDesk()
  const [district, setDistrict] = useState('')
  const [query, search] = useState('')
  const [city, select] = useState('')
  const term = query.trim().toLowerCase()
  const options = citiesFor(district, state.policy?.towns)
  const filtered = options.filter((row) => row.some((label) => label.toLowerCase().includes(term)))
  return (
    <>
      <label>
        District
        <select
          name="district"
          value={district}
          required
          onChange={(e) => {
            onChange?.({ district: e.target.value, town: '' })
            setDistrict(e.target.value)
            search('')
            select('')
          }}
        >
          <option value="">Choose district</option>
          {districts.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      {district && (
        <Find
          label="Search city or postcode"
          value={query}
          change={(text) => {
            onChange?.({ district, town: '' })
            search(text)
            select('')
          }}
        />
      )}
      <label>
        City
        <select
          name="town"
          required
          value={city}
          onChange={(e) => {
            select(e.target.value)
            onChange?.({ district, town: e.target.value })
          }}
          disabled={!district}
        >
          <option value="">
            {!district ? 'Choose district first' : filtered.length ? 'Choose city' : 'No matches'}
          </option>
          {filtered.map(([name]) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
      {district && !options.length && (
        <small role="status">No approved cities in this district. Check with your manager.</small>
      )}
    </>
  )
}

export function VisitObservations({
  policy,
  observe,
  setObserve,
}: {
  policy?: Policy
  observe: boolean
  setObserve: (value: boolean) => void
}) {
  if (!policy || !(policy.competitor || policy.surveys.length || policy.displays.length)) return null
  return (
    <section className="nf-card nf-stack">
      <h2>Outlet observations (optional)</h2>
      <small>Saved with this visit and its photo. Leave out personal details.</small>
      {policy.competitor && (
        <>
          <label className="nf-check">
            <input
              type="checkbox"
              name="competitor"
              checked={observe}
              onChange={(e) => setObserve(e.target.checked)}
            />
            Record a competitor product
          </label>
          {observe && (
            <>
              <label>
                Brand
                <input name="brand" maxLength={140} required />
              </label>
              <label>
                Competitor product
                <input name="product" maxLength={140} required />
              </label>
              <label>
                Promotion or “None”
                <input name="promotion" maxLength={140} required />
              </label>
              <div className="nf-pair">
                <label>
                  Stock (units)
                  <input name="stock" inputMode="numeric" pattern="[0-9]+" maxLength={10} required />
                </label>
                <label>
                  Price (LKR)
                  <input
                    name="price"
                    inputMode="decimal"
                    pattern="[0-9]+(\.[0-9]{1,2})?"
                    maxLength={11}
                    required
                  />
                </label>
              </div>
            </>
          )}
        </>
      )}
      {!!policy.surveys.length && <h3>Outlet survey</h3>}
      {policy.surveys.map((question, i) => (
        <label key={question}>
          {question}
          <input name={`answer-${i}`} maxLength={140} />
        </label>
      ))}
      {!!policy.displays.length && <h3>Merchandising checklist</h3>}
      {policy.displays.map((item) => (
        <label key={item} className="nf-check">
          <input type="checkbox" name="display" value={item} />
          {item}
        </label>
      ))}
    </section>
  )
}

export function observations(data: FormData, policy?: Policy) {
  const extras: Pick<Payloads['visit'], 'competitor' | 'survey' | 'displays'> = {}
  const read = (key: string) => String(data.get(key) ?? '').trim()
  if (policy?.competitor && data.has('competitor')) {
    const price = cents(read('price'))
    if (
      !read('brand') ||
      !read('promotion') ||
      !read('product') ||
      !/^\d+$/.test(read('stock')) ||
      price === null
    )
      throw new Error('Check the competitor brand, product, quantity, price and promotion.')
    extras.competitor = {
      brand: read('brand'),
      promotion: read('promotion'),
      product: read('product'),
      stock: Number(read('stock')),
      price,
    }
  }
  const survey = policy?.surveys
    .map((question, i) => ({
      question,
      answer: read(`answer-${i}`),
    }))
    .filter((entry) => entry.answer)
  if (survey?.length) extras.survey = survey
  const displays = data.getAll('display').map(String)
  if (displays.length) extras.displays = displays
  return extras
}

export function VisitSummary({ visit }: { visit: Payloads['visit'] }) {
  const { competitor, survey, displays } = visit
  return (
    <>
      {competitor && (
        <small>
          {competitor.brand} {competitor.product} · {competitor.stock} units · {money(competitor.price)}{' '}
          {competitor.promotion}
        </small>
      )}
      {survey?.map(({ question, answer }) => (
        <small key={question}>
          {question} — {answer}
        </small>
      ))}
      {!!displays?.length && <small>Merchandising · {displays.join(', ')}</small>}
    </>
  )
}

type Approval = Extract<Payloads['customer'], { request: string }>
const changes = {
  name: 'Business name',
  contactName: 'Owner name',
  phone: 'Contact phone',
  mobile: 'Mobile',
  address: 'Street address · line 1',
  email: 'Email',
}

export function OutletActions({ customer }: { customer?: Customer }) {
  const { state, dispatch, run, done, busy, queue } = useDesk()
  const [kind, setKind] = useState<Approval['request']>(customer ? 'customer_change' : 'out_of_route')
  const [field, setField] = useState<keyof typeof changes>('phone')
  const routes = state.routes?.filter((r) => r !== state.route)
  if (!state.sessionId || state.readOnly) return null
  const wait = kind === 'route_change' && (state.draft || queue.some((row) => row.status !== 'Synced'))
  return (
    <details className="nf-card">
      <summary className="nf-link">
        {customer ? 'Request a customer change' : 'Route and sharing requests'}
      </summary>
      <form
        className="nf-stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (wait) return
          const input = new FormData(e.currentTarget)
          const read = (key: string) => String(input.get(key) ?? '').trim()
          run(async () => {
            await dispatch('customer', {
              id: '',
              request: kind,
              target: customer?.id ?? read('target'),
              reason: read('reason'),
              ...(customer
                ? {
                    changes:
                      field === 'address'
                        ? { address: read('value'), district: read('district'), town: read('town') }
                        : { [field]: read('value') },
                  }
                : {}),
            })
            done('Request saved. Sync to send it for approval and refresh after review.', 'Customers')
          })
        }}
      >
        {customer ? (
          <>
            <label>
              Detail to change
              <select value={field} onChange={(e) => setField(e.target.value as keyof typeof changes)}>
                {Object.entries(changes).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              New {changes[field].toLowerCase()}
              <input
                key={field}
                name="value"
                type={field === 'email' ? 'email' : field === 'phone' || field === 'mobile' ? 'tel' : 'text'}
                maxLength={140}
                required
              />
            </label>
            {field === 'address' && <OutletLocation />}
          </>
        ) : (
          <>
            <label>
              Approval needed
              <select value={kind} onChange={(e) => setKind(e.target.value as Approval['request'])}>
                <option value="out_of_route">Visit outside my route</option>
                <option value="shared_customer">Share an existing customer</option>
                {!!routes?.length && <option value="route_change">Switch route this tour</option>}
              </select>
            </label>
            {kind === 'route_change' ? (
              <label>
                New route
                <select name="target" required defaultValue="">
                  <option value="">Choose assigned route</option>
                  {routes?.map((route) => (
                    <option key={route}>{route}</option>
                  ))}
                </select>
              </label>
            ) : (
              <label>
                ERP customer ID
                <input name="target" key={kind} required maxLength={140} autoCapitalize="none" />
                <small>
                  {kind === 'out_of_route'
                    ? 'One visit this tour. No sales or balance access.'
                    : 'The customer stays on their existing route.'}
                </small>
              </label>
            )}
          </>
        )}
        <label>
          Reason for request
          <textarea required name="reason" maxLength={500} />
        </label>
        <small>
          {wait
            ? 'Finish the draft and sync all work first.'
            : 'Leave out identity numbers. Changes take effect after approval.'}
        </small>
        <button className="nf-secondary" disabled={busy || Boolean(wait)} type="submit">
          Request approval
        </button>
      </form>
    </details>
  )
}
