import { useState } from 'react'
import type { Payloads } from '../../../packages/contracts'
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
  const [query, setQuery] = useState('')
  if (!options?.length) return null
  const filtered = options.filter((s) => s.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <>
      {label === 'Town' && (
        <Find
          label="Search towns"
          value={query}
          change={(text) => {
            setQuery(text)
            change('')
          }}
        />
      )}
      <label>
        {label}
        <select required value={value} onChange={(e) => change(e.target.value)}>
          <option value="">{filtered.length ? `Choose ${label.toLowerCase()}` : 'No matches'}</option>
          {filtered.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
    </>
  )
}

export function VisitObservations({ policy }: { policy?: Policy }) {
  const [observe, setObserve] = useState(false)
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
                Competitor product
                <input name="product" maxLength={140} required />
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
    if (!read('product') || !/^\d+$/.test(read('stock')) || price === null)
      throw new Error('Check the competitor product, stock and price.')
    extras.competitor = { product: read('product'), stock: Number(read('stock')), price }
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
          {competitor.product} · {competitor.stock} units · {money(competitor.price)}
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
