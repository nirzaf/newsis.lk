import {
  Banknote,
  BookOpenCheck,
  ChartNoAxesCombined,
  ChevronRight,
  CircleAlert,
  ClipboardCheck,
  Clock3,
  FileText,
  LogOut,
  MapPin,
  Menu,
  PackageOpen,
  PanelLeft,
  Recycle,
  ReceiptText,
  Route,
  Settings2,
  SlidersHorizontal,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { production } from '../../packages/environment'
import './workspace.css'

export const pages = {
  transactions: ['Sales activity', ReceiptText],
  routes: ['Routes', Route],
  sessions: ['Attendance', Clock3],
  visits: ['Visits', MapPin],
  stock: ['Van stock', PackageOpen],
  bottles: ['Bottle returns', Recycle],
  collections: ['Collections', Wallet],
  receivables: ['Receivables', FileText],
  settlements: ['Settlements', Banknote],
  expenses: ['Expenses', Wallet],
  approvals: ['Approval centre', ClipboardCheck],
  devices: ['Devices', Smartphone],
  incidents: ['Sync issues', CircleAlert],
  reports: ['Reports & targets', ChartNoAxesCombined],
  exposure: ['Stock & credit', BookOpenCheck],
  setup: ['Sales settings', Settings2],
  business: ['Business settings', SlidersHorizontal],
} as const

export type Page = keyof typeof pages
type Group = { title: string; items: Page[] }

const groups: Group[] = [
  { title: 'Field operations', items: ['transactions', 'routes', 'sessions', 'visits', 'stock'] },
  { title: 'Bottle returns', items: ['bottles'] },
  { title: 'Finance', items: ['collections', 'receivables', 'settlements', 'expenses'] },
  { title: 'Management', items: ['approvals', 'devices', 'incidents'] },
  { title: 'Insights', items: ['reports', 'exposure'] },
  { title: 'Settings', items: ['setup', 'business'] },
]

export function navigation(manager: boolean, accounts: boolean, warehouse: boolean, expenses = false) {
  const visible = (page: Page) => {
    if (page === 'setup') return manager && production
    if (page === 'bottles') return manager || warehouse || accounts
    if (page === 'expenses') return expenses && (manager || accounts)
    if (page === 'approvals' || manager) return true
    if (page === 'stock') return warehouse
    return accounts && ['transactions', 'collections', 'receivables', 'settlements'].includes(page)
  }
  return groups.map((g) => ({ ...g, items: g.items.filter(visible) })).filter((g) => g.items.length)
}

type Props = {
  groups: Group[]
  current: Page
  select: (page: Page) => void
  counts: Partial<Record<Page, number>>
  user: string
  logout: () => Promise<void>
  heading: ReactNode
  children: ReactNode
}

export function Workspace({ groups, current, select, counts, user, logout, heading, children }: Props) {
  const [compact, collapse] = useState(false)
  const [drawer, showDrawer] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  const active = groups.find((g) => g.items.includes(current)) ?? groups[0]
  useEffect(() => {
    if (!drawer) return
    const panel = dialog.current
    panel?.showModal()
    const desktop = window.matchMedia('(min-width: 961px)')
    const close = () => panel?.close()
    desktop.addEventListener('change', close)
    return () => desktop.removeEventListener('change', close)
  }, [drawer])
  useEffect(() => {
    const tab = tabs.current?.querySelector<HTMLElement>(`#tab-${current}`)
    tab?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [current])

  function move(event: KeyboardEvent<HTMLDivElement>) {
    const items = active.items
    const index = items.indexOf(current)
    const next = {
      ArrowLeft: (index + items.length - 1) % items.length,
      ArrowRight: (index + 1) % items.length,
      Home: 0,
      End: items.length - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    select(items[next])
    tabs.current?.querySelectorAll('button')[next]?.focus()
  }

  function sidebar(mobile: boolean) {
    return (
      <>
        <div className="desk-brand">
          <img src={compact && !mobile ? '/sales-192.png' : '/wordmark.png'} alt="NEWSIS" />
          {mobile && (
            <button type="button" aria-label="Close navigation" onClick={() => dialog.current?.close()}>
              <X />
            </button>
          )}
        </div>
        <nav aria-label="Sales management">
          {groups.map((group) => (
            <div key={group.title} className="desk-group">
              <h2>{group.title}</h2>
              {group.items.map((id) => {
                const [label, Icon] = pages[id]
                const count = counts[id]
                return (
                  <button
                    key={id}
                    type="button"
                    title={label}
                    aria-label={label}
                    aria-current={current === id ? 'page' : undefined}
                    onClick={() => {
                      if (mobile) dialog.current?.close()
                      select(id)
                      if (window.scrollY) window.scrollTo(0, 0)
                    }}
                  >
                    <Icon aria-hidden />
                    <span>{label}</span>
                    {!!count && <small>{count}</small>}
                  </button>
                )
              })}
            </div>
          ))}
        </nav>
      </>
    )
  }

  return (
    <div className="office desk" data-compact={compact}>
      <aside className="desk-side">{sidebar(false)}</aside>
      {drawer && (
        <dialog
          ref={dialog}
          aria-label="Field Sales navigation"
          className="desk-drawer"
          onClose={() => showDrawer(false)}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget && e.clientX >= e.currentTarget.offsetWidth)
              dialog.current?.close()
          }}
        >
          {sidebar(true)}
        </dialog>
      )}
      <main className="desk-main">
        <header className="desk-bar">
          <button
            className="desk-toggle"
            type="button"
            aria-expanded={!compact}
            aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => collapse(!compact)}
          >
            <PanelLeft />
          </button>
          <button
            className="desk-menu"
            type="button"
            aria-label="Open navigation"
            aria-expanded={drawer}
            onClick={() => showDrawer(true)}
          >
            <Menu />
          </button>
          <strong>Field Sales</strong>
          <span className="desk-crumb">
            <ChevronRight />
            {active.title}
          </span>
          <span className="desk-env" data-live={production}>
            {production ? 'Live ERPNext' : 'Training'}
          </span>
          <span className="desk-avatar" title={user}>
            {user.slice(0, 1).toUpperCase()}
          </span>
          <button
            type="button"
            className="desk-exit"
            aria-label="Sign out"
            title="Sign out"
            onClick={() => logout()}
          >
            <LogOut />
            <span>Sign out</span>
          </button>
        </header>
        <div className="desk-content">
          {heading}
          <div ref={tabs} role="tablist" aria-label={active.title} onKeyDown={move} className="desk-tabs">
            {active.items.map((id) => (
              <button
                type="button"
                role="tab"
                key={id}
                id={`tab-${id}`}
                aria-controls="desk-view"
                aria-selected={current === id}
                tabIndex={current === id ? 0 : -1}
                onClick={() => select(id)}
              >
                {pages[id][0]}
              </button>
            ))}
          </div>
          <div role="tabpanel" id="desk-view" aria-labelledby={`tab-${current}`}>
            {children}
          </div>
        </div>
      </main>
    </div>
  )
}
