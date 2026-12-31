import { useRef, useState } from 'react'
import { expenseAmountInput, expenseCents, expenseEditable, expenseMoney, expenseToday, type Expense, type ExpenseInput } from '../../../packages/expenses'
import { Empty, Title, useDesk } from './desk'
import { Photo } from './Capture'

export function Expenses() {
  const { expenses: module, online } = useDesk()
  const [category, choose] = useState('')
  const [amount, value] = useState('')
  const [description, describe] = useState('')
  const [date, day] = useState(expenseToday)
  const [photo, picture] = useState('')
  const [editing, edit] = useState<{ id: string; revision: number }>()
  const [busy, activity] = useState(false)
  const saving = useRef(false)
  const [notice, inform] = useState('')
  const [viewed, view] = useState<{ id: string; data: string }>()
  if (!module) return <Empty>Expenses unavailable.</Empty>
  const { journal, syncing, error } = module
  const categories = journal.snapshot?.categories ?? []
  const available = categories.filter(c => c.enabled)
  const active = available.find(c => c.id === category)
  const old = journal.snapshot?.expenses.find(r => r.id === editing?.id)
  const pending = journal.queue
  const newEntriesAllowed = !!journal.snapshot?.enabled && journal.snapshot.newEntriesAllowed
  const correctingExisting = !!editing && editing.revision > 0
  const clear = () => { choose(''); value(''); describe(''); day(expenseToday()); picture(''); edit(undefined) }
  function correction(row: Expense | ExpenseInput, revision: number) {
    edit({ id: row.id, revision }); choose(row.category); value(expenseAmountInput(row.amount))
    describe(row.description); day(row.date); picture('receipt' in row ? row.receipt ?? '' : '')
    inform('Review the entry and save a correction using its original expense ID.')
  }
  async function upload(file?: File) {
    if (!file) return
    const url = URL.createObjectURL(file)
    try {
      if (file.size > 12_000_000 || !/^image\/(?:jpeg|png|webp)$/.test(file.type))
        throw Error('Choose a JPEG, PNG or WebP photograph under 12 MB.')
      const img = new Image()
      img.src = url
      await img.decode()
      const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw Error('Photo processing unavailable.')
      ctx.fillStyle = 'white'; ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const data = canvas.toDataURL('image/jpeg', 0.82)
      if (data.length >= 2_800_000) throw Error('Choose a smaller receipt photograph.')
      picture(data)
    } catch (e) { inform(e instanceof Error ? e.message : 'Receipt unavailable.') }
    finally { URL.revokeObjectURL(url) }
  }
  async function submit() {
    if (!module || saving.current) return
    saving.current = true
    activity(true); inform('')
    try {
      if (!active) throw Error('Choose an enabled expense category.')
      if (active.receiptRequired && !photo && !old?.hasReceipt) throw Error('Attach a receipt photograph.')
      await module.save({ id: editing?.id ?? crypto.randomUUID(), mutationId: crypto.randomUUID(),
        revision: editing?.revision ?? 0, category, amount: expenseCents(amount), description: description.trim(),
        date, ...(photo ? { receipt: photo } : {}) })
      clear(); inform('Expense securely saved. It will synchronize automatically when connected.')
    } catch (e) { inform(e instanceof Error ? e.message : 'Expense could not be saved.') }
    finally { saving.current = false; activity(false) }
  }
  return <>
    <Title back sub="Separate from sales and collections">Expenses</Title>
    <section className="nf-card nf-stack">
      <strong>{pending.length} expense{pending.length === 1 ? '' : 's'} awaiting sync or review</strong>
      <p>{online ? syncing ? 'Synchronizing expenses…' : 'Automatic expense sync is active.' : 'Offline · locally saved expenses will retry when connected.'}</p>
      <button type="button" className="nf-secondary" disabled={!online || syncing} onClick={module.retry}>Refresh expense status</button>
      {error && <p role="status">{error}</p>}
    </section>
    {journal.snapshot?.enabled && !newEntriesAllowed && <p role="status">New expense entry is paused. Submitted expenses, corrections, receipts and saved pending work remain available.</p>}
    {journal.snapshot?.enabled && (newEntriesAllowed || correctingExisting) && <form className="nf-card nf-stack" onSubmit={e => { e.preventDefault(); void submit() }}>
      <h2>{editing ? 'Correct expense' : 'New expense'}</h2>
      <label>Category<select required value={category} onChange={e => choose(e.target.value)}>
        <option value="">Choose category</option>{available.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
      </select></label>
      {active?.limit != null && <p>Over {expenseMoney(active.limit)} requires approval, not rejection.</p>}
      <label>Amount (LKR)<input required inputMode="decimal" value={amount} onChange={e => value(e.target.value)} /></label>
      <label>Expense date<input required type="date" max={expenseToday()} value={date} onChange={e => day(e.target.value)} /></label>
      <label>Description<textarea required maxLength={1000} value={description} onChange={e => describe(e.target.value)} /></label>
      <Photo label={active?.receiptRequired ? 'Receipt photograph (required)' : 'Receipt photograph (optional)'} value={photo} onChange={picture} />
      <label>Upload receipt image<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => { void upload(e.target.files?.[0]); e.target.value = "" }} /></label>
      {!!old?.hasReceipt && !photo && <p>Keep existing receipt, or take a replacement photograph.</p>}
      {photo && <button type="button" className="nf-secondary" onClick={() => picture('')}>Remove new photograph</button>}
      <button className="nf-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save correction' : 'Save expense'}</button>
      {editing && <button type="button" onClick={clear}>Cancel correction</button>}
    </form>}
    {notice && <p role="status">{notice}</p>}
    <section className="nf-card nf-stack"><h2>Pending on this device</h2>
      {!pending.length && <p>No expense uploads waiting.</p>}
      {pending.map(row => <article key={row.entry.mutationId}>
        <strong>{expenseMoney(row.entry.amount)} · {row.entry.date}</strong><p>{row.entry.description}</p>
        <p>{row.paused ? 'Saved locally · held until new expense entry reopens' : row.review ? 'Requires review · check current category and receipt rules' : 'Saved locally · not yet confirmed'}</p>
        {row.review && journal.snapshot?.enabled && (row.entry.revision > 0 || newEntriesAllowed) && <button type="button" onClick={() => correction(row.entry, row.entry.revision)}>Review / correct</button>}
      </article>)}
    </section>
    <section className="nf-card nf-stack"><h2>Submitted expense history</h2>
      {!journal.snapshot?.expenses.length && <p>No confirmed expenses.</p>}
      {journal.snapshot?.expenses.map(row => <article key={row.id}>
        <strong>{row.categoryLabel} · {expenseMoney(row.amount)}</strong>
        <p>{row.date} · {row.status} · revision {row.revision}</p><p>{row.description}</p><p>{row.reason}</p>
        {expenseEditable(row, categories.find(c => c.id === row.category)) && !pending.some(p => p.entry.id === row.id) && journal.snapshot?.enabled &&
          <button type="button" onClick={() => correction(row, row.revision)}>Correct expense</button>}
        {row.hasReceipt && <button type="button" disabled={!online} onClick={() => void module.receipt(row.id).then(data => view({ id: row.id, data })).catch(() => inform('Receipt unavailable.'))}>View receipt</button>}
        {viewed?.id === row.id && <div><img alt="Expense receipt" src={viewed.data} style={{ maxWidth: '100%' }} /><button type="button" onClick={() => view(undefined)}>Close receipt</button></div>}
      </article>)}
    </section>
  </>
}
