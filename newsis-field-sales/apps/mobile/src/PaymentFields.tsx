import { useState } from 'react'
import { lastChequeDate, paymentBanks, type Method, type PaymentLine } from '../../../packages/payments'
import { Amount, cents, money, useDesk } from './desk'
import { Photo } from './Capture'

type Draft = {
  method: Method
  value: string
  bankId?: string
  branch?: string
  chequeNo?: string
  chequeDate?: string
  referenceNo?: string
  photo?: string
  backPhoto?: string
}

function searchKey(value: string) {
  return value.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '')
}

function BankPicker({ bank, method, select }: { bank?: string; method: Method; select: (bank: string) => void }) {
  const [query, setQuery] = useState('')
  const banks = paymentBanks(useDesk().state.policy, method)
  const term = searchKey(query)
  const matches = banks.filter((name) => {
    const initials = name.split(/\s+/).map((word) => word[0]).join('')
    return searchKey(name).includes(term) || searchKey(initials).startsWith(term)
  })
  if (!banks.length && method === 'Cheque')
    return <p role="alert">No approved cheque banks. Refresh master data or contact accounts.</p>
  if (!banks.length) return <p role="alert">No banks downloaded. Refresh master data before collecting.</p>
  if (bank && banks.includes(bank))
    return (
      <div className="nf-row">
        <strong>{bank}</strong>
        <button
          type="button"
          className="nf-link"
          onClick={() => {
            setQuery('')
            select('')
          }}
        >
          Change bank
        </button>
      </div>
    )
  return (
    <>
      <label>
        Search banks
        <input type="search" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <label>
        Bank
        <select required value="" onChange={(e) => select(e.target.value)}>
          <option value="">{matches.length ? 'Choose a bank' : 'No matching banks'}</option>
          {matches.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </label>
    </>
  )
}

function Evidence({ line, patch }: { line: Draft; patch: (change: Partial<Draft>) => void }) {
  const days = useDesk().state.policy?.chequeDays ?? 120
  const latest = lastChequeDate(new Date().toISOString(), days)
  if (line.method === 'Cash') return null
  const cheque = line.method === 'Cheque'
  return (
    <>
      <BankPicker method={line.method} bank={line.bankId} select={(bankId) => patch({ bankId, photo: '', backPhoto: '' })} />
      {cheque ? (
        <>
          <label>
            Branch
            <input
              required
              maxLength={100}
              value={line.branch ?? ''}
              onChange={(e) => patch({ branch: e.target.value })}
            />
          </label>
          <label>
            Cheque number
            <input
              required
              maxLength={40}
              value={line.chequeNo ?? ''}
              onChange={(e) => patch({ chequeNo: e.target.value })}
            />
          </label>
          <label>
            Cheque date
            <input
              required
              type="date"
              max={latest}
              value={line.chequeDate ?? ''}
              onChange={(e) => patch({ chequeDate: e.target.value })}
            />
            <small>
              Latest accepted date · {latest} ({days} days)
            </small>
            {line.chequeDate && line.chequeDate > latest && (
              <small role="alert">Ask for a cheque dated on or before {latest}.</small>
            )}
          </label>
        </>
      ) : (
        <label>
          Transfer reference
          <input
            required
            maxLength={40}
            value={line.referenceNo ?? ''}
            onChange={(e) => patch({ referenceNo: e.target.value })}
          />
        </label>
      )}
      <Photo
        label={cheque ? 'Photograph front' : 'Photograph transfer receipt'}
        value={line.photo ?? ''}
        onChange={(photo) => patch({ photo })}
      />
      {cheque && (
        <Photo
          label="Photograph back"
          value={line.backPhoto ?? ''}
          onChange={(backPhoto) => patch({ backPhoto })}
        />
      )}
    </>
  )
}

function paymentLine(draft: Draft, amount: number, banks: string[], needs: string[]): PaymentLine {
  const { method, bankId = '', photo = '', backPhoto = '', chequeDate = '' } = draft
  if (amount <= 0) needs.push(method.toLowerCase() + ' amount')
  if (method === 'Cash') return { method, amount }
  const referenceNo = draft.referenceNo?.trim() ?? ''
  if (!banks.includes(bankId)) needs.push('bank')
  if (method === 'Bank') {
    if (!referenceNo) needs.push('transfer reference')
    if (!photo) needs.push('receipt photo')
    return { method, amount, bankId, referenceNo, photo }
  }
  const branch = draft.branch?.trim() ?? ''
  const chequeNo = draft.chequeNo?.trim() ?? ''
  if (!branch) needs.push('branch')
  if (!chequeNo) needs.push('cheque number')
  if (!chequeDate) needs.push('cheque date')
  if (!photo) needs.push('front photo')
  if (!backPhoto) needs.push('back photo')
  return { method, amount, bankId, branch, chequeNo, chequeDate, photo, backPhoto }
}

export function usePayments(total: number, checkout: boolean) {
  const { policy } = useDesk().state
  const [drafts, setDrafts] = useState<Draft[]>([{ method: 'Cash', value: '' }])
  const [mixed, setMixed] = useState(false)
  const methods: Method[] = ['Cash']
  for (const method of ['Bank', 'Cheque'] as const) {
    if (!checkout || policy?.checkoutMethods?.includes(method)) methods.push(method)
  }
  const split = drafts.length > 1
  const needs: string[] = []
  if ((split && !policy?.splitPayments) || drafts.some((d) => !methods.includes(d.method)))
    needs.push('an approved method')
  const adjustable = split || (checkout && (mixed || drafts[0]?.method !== 'Cash'))
  const lines =
    checkout && !total
      ? []
      : drafts.map((d) =>
          paymentLine(d, adjustable ? (cents(d.value) ?? 0) : total, paymentBanks(policy, d.method), needs),
        )
  if (
    lines.some(
      (line) =>
        line.method === 'Cheque' &&
        line.chequeDate > lastChequeDate(new Date().toISOString(), policy?.chequeDays),
    )
  )
    needs.push('a cheque within the permitted period')
  const cash = lines.find((l) => l.method === 'Cash')?.amount ?? 0
  const proposed = lines.reduce((sum, line) => sum + line.amount, 0)
  const available = methods.filter((m) => !drafts.some((d) => d.method === m))
  if (checkout && policy?.creditSales === false && proposed < total) needs.push('full payment')
  if (proposed > total) needs.push('payments within the total')
  if (total > 0 && mixed && !split && cash >= total) needs.push('cash below the invoice total')
  if (!checkout && split && proposed !== total) needs.push('lines matching the allocation')
  const selected = split ? 'Split' : mixed ? 'Mixed' : (drafts[0]?.method ?? 'Credit')
  function choose(method: Method | 'Mixed' | 'Credit') {
    if (selected === method) return
    setMixed(method === 'Mixed')
    setDrafts(
      method === 'Credit'
        ? []
        : [
            {
              method: method === 'Mixed' ? 'Cash' : method,
              value: checkout && method !== 'Mixed' ? (total / 100).toFixed(2) : '',
            },
          ],
    )
  }
  const buttons = (values: (Method | 'Mixed' | 'Credit')[]) =>
    values.length > 0 && (
      <div className="nf-segment">
        {values.map((method) => (
          <button
            key={method}
            type="button"
            aria-pressed={selected === method}
            onClick={() => choose(method)}
          >
            {method}
          </button>
        ))}
      </div>
    )
  const fields = (
    <section className="nf-card nf-stack">
      <h2>{checkout ? 'Payment' : 'Method'}</h2>
      {checkout && total === 0 ? (
        <p>Free issue only. No payment is due.</p>
      ) : (
        <>
          {checkout && buttons(policy?.creditSales === false ? ['Cash'] : ['Cash', 'Credit', 'Mixed'])}
          {checkout && policy?.creditSales === false && <small>Full payment is required. Credit sales are disabled.</small>}
          {buttons(checkout ? methods.slice(1) : methods)}
          {drafts.some((d) => d.method !== 'Cash') && (
            <p>
              Cheques reduce the displayed balance on receipt. Finance must clear each transfer or cheque
              before ERP settlement.
            </p>
          )}
          {drafts.map((draft) => {
            const patch = (change: Partial<Draft>) =>
              setDrafts((rows) =>
                rows.map((row) => (row.method === draft.method ? { ...row, ...change } : row)),
              )
            return (
              <div className="nf-stack" key={draft.method}>
                {split && (
                  <div className="nf-row">
                    <strong>{draft.method}</strong>
                    <button
                      type="button"
                      className="nf-link"
                      aria-label={'Remove ' + draft.method}
                      onClick={() => {
                        const rest = drafts.filter((d) => d !== draft)
                        setDrafts(rest)
                        setMixed(
                          checkout &&
                            rest.length === 1 &&
                            rest[0].method === 'Cash' &&
                            cents(rest[0].value) !== total,
                        )
                      }}
                    >
                      Remove
                    </button>
                  </div>
                )}
                {adjustable && (
                  <Amount
                    label={draft.method === 'Cash' ? 'Cash received' : draft.method + ' amount'}
                    value={draft.value}
                    change={(value) => patch({ value })}
                  />
                )}
                <Evidence line={draft} patch={patch} />
              </div>
            )
          })}
          {selected === 'Cash' && checkout && (
            <div className="nf-row">
              Cash to collect<strong>{money(total)}</strong>
            </div>
          )}
          {policy?.splitPayments && drafts.length > 0 && available.length > 0 && (
            <label>
              Add payment method
              <select
                value=""
                onChange={(e) => {
                  const method = e.target.value as Method
                  if (!available.includes(method)) return
                  const added = {
                    method,
                    value: adjustable && total > proposed ? ((total - proposed) / 100).toFixed(2) : '',
                  }
                  setDrafts(method === 'Cash' ? [added, ...drafts] : [...drafts, added])
                  setMixed(false)
                }}
              >
                <option value="">Split payment…</option>
                {available.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
          )}
          {split && !checkout && (
            <>
              <small>
                Amounts apply in the invoice order shown, cash first. Excess becomes customer credit after
                clearance.
              </small>
              <div className="nf-row">
                Payment lines
                <strong>
                  {money(proposed)} / {money(total)}
                </strong>
              </div>
            </>
          )}
          {proposed > total && <p role="alert">Payments exceed the total by {money(proposed - total)}.</p>}
        </>
      )}
    </section>
  )
  return {
    fields,
    lines,
    needs,
    proposed,
    cash,
    split,
    reset: () => {
      setMixed(false)
      setDrafts([{ method: 'Cash', value: '' }])
    },
  }
}
