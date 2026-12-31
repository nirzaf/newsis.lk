import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { rpc, type Session } from '../../packages/client'
import { expenseMoney, expenseToday, type Expense, type ExpenseCategory } from '../../packages/expenses'

type Report = {
  entries: Expense[]; totalCents: string
  totals: Record<string, { label: string; count: number; cents: string }[]>
}
type Admin = { available: boolean; enabled: boolean; canApprove: boolean; categories: ExpenseCategory[] }
export function ExpenseDesk({ session }: { session: Session }) {
  const [start, setStart] = useState(expenseToday)
  const [end, setEnd] = useState(expenseToday)
  const [status, setStatus] = useState('')
  const [agent, setAgent] = useState('')
  const [category, setCategory] = useState('')
  const [group, setGroup] = useState('Daily')
  const [reason, setReason] = useState('')
  const [selected, select] = useState<Expense>()
  const [operation, setOperation] = useState<string>()
  const [busy, working] = useState(false)
  const deciding = useRef(false)
  const [notice, inform] = useState('')
  const [receipt, view] = useState<string>()
  const admin = useQuery({ queryKey: ['expense-admin', session.user], queryFn: () => rpc<Admin>('expense_admin', session), retry: false })
  const query = new URLSearchParams({ start, end, status, agent, category }).toString()
  const report = useQuery({ queryKey: ['expense-report', session.user, query], queryFn: () => rpc<Report>('expense_report?' + query, session),
    enabled: !!admin.data && start <= end, retry: false, refetchInterval: 60_000 })
  async function decide(decision: 'Approved' | 'Rejected') {
    if (!selected || !admin.data?.canApprove || busy || deciding.current) return
    if (decision === 'Rejected' && !reason.trim()) { inform('Enter a rejection reason.'); return }
    const mutationId = operation ?? crypto.randomUUID()
    deciding.current = true; setOperation(mutationId); working(true); inform('')
    try {
      const response = await rpc<{ mutationId: string; expense: Expense }>('expense_decide',session,
        { expenseId: selected.id, mutationId, revision: selected.revision, decision, reason: reason.trim() })
      if (response.mutationId !== mutationId || response.expense.id !== selected.id ||
          response.expense.status !== decision || response.expense.revision < selected.revision + 1)
        throw Error('Decision response not confirmed.')
      inform('Expense decision confirmed. Representative status will refresh automatically.')
      select(undefined); setReason(''); setOperation(undefined); await report.refetch()
    } catch { inform('Decision not confirmed. Refresh the report before retrying the original; do not approve twice.') }
    finally { deciding.current = false; working(false) }
  }
  async function download() {
    working(true); inform('')
    try {
      const file = await rpc<{ filename: string; data: string }>('expense_export?' + query, session)
      if (file.filename !== 'newsis-expenses.xlsx' || typeof file.data !== 'string') throw Error('Export unconfirmed.')
      const data = Uint8Array.from(atob(file.data), c => c.charCodeAt(0))
      const url = URL.createObjectURL(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const a = document.createElement('a'); a.href = url; a.download = file.filename; a.click()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
    } catch { inform('Could not export report. Check the range and permissions.') }
    finally { working(false) }
  }
  if (admin.isPending) return <section className="report"><p>Loading expense permissions…</p></section>
  if (admin.isError || !admin.data) return <section className="report"><p>Expenses are not available on this server or for this role.</p></section>
  return <section className="report">
    <h2>Expense management</h2>
    <p>{admin.data.enabled ? 'Expense submissions enabled.' : 'Expense submissions disabled. Existing reports remain available after schema adoption.'} Approval does not post payment or accounting entries.</p>
    <p>System Managers configure categories, review limits, receipt requirements and approval permissions in ERPNext Desk using <strong>Field Expense Settings</strong> and <strong>Field Expense Category</strong>.</p>
    <div className="tools">
      <label>From<input type="date" value={start} onChange={e => setStart(e.target.value)} /></label>
      <label>To<input type="date" value={end} onChange={e => setEnd(e.target.value)} /></label>
      <label>Representative user<input value={agent} onChange={e => setAgent(e.target.value)} placeholder="Exact user ID" /></label>
      <label>Category<select value={category} onChange={e => setCategory(e.target.value)}><option value="">All categories</option>
        {admin.data.categories.map(c => <option key={c.id} value={c.id}>{c.label}{c.enabled ? '' : ' (disabled)'}</option>)}</select></label>
      <label>Status<select value={status} onChange={e => setStatus(e.target.value)}><option value="">All statuses</option>
        {['Pending','Approved','Rejected'].map(s => <option key={s}>{s}</option>)}</select></label>
      <button type="button" disabled={busy || !report.data} onClick={() => void download()}>Download Excel</button>
      <button type="button" onClick={() => { void report.refetch(); void admin.refetch() }}>Refresh</button>
    </div>
    {notice && <p role="status">{notice}</p>}
    {report.isError && <p role="alert">Report unavailable. Check dates, access or schema.</p>}
    {report.data && <>
      <h3>{report.data.entries.length} expenses · {expenseMoney(report.data.totalCents)}</h3>
      <label>Group by<select value={group} onChange={e => setGroup(e.target.value)}>
        {Object.keys(report.data.totals).map(g => <option key={g}>{g}</option>)}</select></label>
      <div className="table-scroll"><table><thead><tr><th>{group}</th><th>Count</th><th>Total</th></tr></thead>
        <tbody>{report.data.totals[group]?.map(r => <tr key={r.label}><td>{r.label}</td><td>{r.count}</td><td>{expenseMoney(r.cents)}</td></tr>)}</tbody></table></div>
      <div className="table-scroll"><table><thead><tr><th>Date</th><th>Representative</th><th>Category</th><th>Amount</th><th>Description</th><th>Status</th><th>Reason</th><th>Action</th></tr></thead>
        <tbody>{report.data.entries.map(r => <tr key={r.id}><td>{r.date}</td><td>{r.agent}</td><td>{r.categoryLabel}</td><td>{expenseMoney(r.amount)}</td><td>{r.description}</td><td>{r.status}</td><td>{r.reason}</td><td>
          {r.hasReceipt && <button type="button" onClick={() => void rpc<{ id: string; data: string }>('expense_receipt?expenseId=' + encodeURIComponent(r.id), session)
            .then(result => { if (result.id !== r.id || !result.data.startsWith('data:image/jpeg;base64,')) throw Error('Receipt unavailable.'); view(result.data) }).catch(() => inform('Receipt unavailable.'))}>Receipt</button>}
          {admin.data.canApprove && r.status === 'Pending' && r.agent !== session.user &&
            <button type="button" onClick={() => { select(r); setReason(''); setOperation(undefined); inform('') }}>Review</button>}
        </td></tr>)}</tbody></table></div>
    </>}
    {receipt && <section><h3>Private expense receipt</h3><img src={receipt} alt="Expense receipt" style={{ maxWidth: 'min(100%, 720px)' }} /><button type="button" onClick={() => view(undefined)}>Close receipt</button></section>}
    {selected && <section className="report"><h3>Review {expenseMoney(selected.amount)}</h3>
      <p>{selected.agent} · {selected.categoryLabel} · {selected.date} · revision {selected.revision}</p><p>{selected.description}</p>
      <label>Decision reason<textarea value={reason} maxLength={1000} disabled={busy || !!operation} onChange={e => setReason(e.target.value)} /></label>
      <button type="button" disabled={busy || !!operation} onClick={() => void decide('Approved')}>Approve expense</button>
      <button type="button" disabled={busy || !!operation} onClick={() => void decide('Rejected')}>Reject expense</button>
      <button type="button" disabled={busy} onClick={() => { select(undefined); setOperation(undefined); void report.refetch() }}>Close and refresh</button>
    </section>}
  </section>
}
