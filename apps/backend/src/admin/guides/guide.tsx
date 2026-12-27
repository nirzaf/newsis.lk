import { useEffect, useRef, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { Button, Container, Input, Text } from "@medusajs/ui"
import { ArrowUpRightMini, CheckCircle, ChevronRight, MagnifyingGlass } from "@medusajs/icons"
import { filterLessons, lessons, sections, storefrontLessons, type Area, type Lesson } from "./catalog"
import "./guide.css"
import "./icons.css"

function Tile({ path }: { path: string }) {
  return <span aria-hidden className="qt-tile" data-to={path}/>
}

function readProgress(storageKey: string, items: Lesson[]): string[] {
  try {
    const keys = JSON.parse(localStorage.getItem(storageKey) || "[]")
    return items.filter(l => Array.isArray(keys) && keys.includes(l.key)).map(l => l.key)
  } catch { return [] }
}

function useProgress(items = lessons) {
  const storageKey = items === storefrontLessons ? "qts.guide.storefront.read.v1" : "qts.guide.read.v1"
  const [read, setRead] = useState(() => readProgress(storageKey, items))
  function toggle(key: string) {
    const next = read.includes(key) ? read.filter(k => k !== key) : [...read, key]
    setRead(next)
    try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* Private browsing */ }
  }
  return { read, toggle }
}

function Parcel() {
  return <svg className="qt-parcel" viewBox="0 0 260 142" fill="none" aria-hidden>
    <g stroke="#8EB7FB" strokeOpacity=".34" strokeDasharray="4 5">
      <path d="M0 76 104 17 238 94 155 141M23 133 237 13M28 31 206 134"/>
      <ellipse cx="135" cy="104" rx="93" ry="27"/>
    </g>
    <ellipse cx="135" cy="109" rx="59" ry="14" fill="#041B49" opacity=".4"/>
    <g className="qt-float" stroke="#C2DFFF" strokeWidth="1.2" strokeLinejoin="round">
      <path d="M85 45 134 18 184 45 134 73Z" fill="#D4E7FF"/>
      <path d="M85 45v52l49 28V73Z" fill="#76A4FE"/>
      <path d="M184 45v52l-50 28V73Z" fill="#3366D5"/>
      <path d="m104 34 12-7 49 28v23l-12 6V61Z" fill="#F5FAFF"/>
      <path d="M94 74v13l20 11V85Z" fill="white"/>
      <path d="m98 81 12 7m-12-3 6 4" stroke="#4773D2"/>
    </g>
    <g className="qt-check"><circle cx="186" cy="35" r="17" fill="#68E3CE" stroke="#D2FFF8"/>
      <path d="m179 35 5 5 10-11" stroke="#094958" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
    </g>
  </svg>
}

function Diagram({ item, step }: { item: Lesson; step: number }) {
  return <div className="qt-demo">
    <div className="qt-window">
      <div className="qt-chrome"><i/><i/><i/><b>Example · {item.area.name}</b></div>
      <div className="qt-canvas">
        <div className="qt-rail"><i/><i/><i/><i/></div>
        <div className="qt-sheet">
          {item.example.map((value,i) => <div key={i} aria-current={i===step?"step":undefined}
            className={step===i ? i===2 ? "qt-focus qt-confirm" : "qt-focus" : ""}>
            {i===2 && <CheckCircle aria-hidden/>}{value}
          </div>)}
        </div>
      </div>
      <svg aria-hidden className="qt-pointer" style={{ top: 42 + 37 * step }} width="27" height="30" viewBox="0 0 27 30">
        <path d="M2 2 24 15l-10 2-5 10Z" fill="currentColor" stroke="white" strokeWidth="2" strokeLinejoin="round"/>
      </svg>
    </div>
  </div>
}

type Progress = ReturnType<typeof useProgress>
function Walkthrough({ item, progress, inline }: { item: Lesson; progress: Progress; inline?: boolean }) {
  const [step, setStep] = useState(0)
  const read = progress.read.includes(item.key)
  const erp = item.control.startsWith("ERPNext") || item.control === "QTS Sync Record"
  const destination = item.area.path.startsWith("/settings/") ? "Settings → " + item.area.name : item.area.name
  const start = item.area.name === "Storefront" ? "Open Storefront → " + item.control + ". On a phone, use the Storefront area menu." :
    erp ? "Start in ERPNext. Search for “" + item.control.split(" · ").at(-1) + "”." :
    "Open " + destination + ". Choose the relevant record if needed. Look for “" + item.control + "” or the section menu."
  const labels = ["Find it", "What to do", "Check"]
  return <section className="qt-lesson" aria-label={item.title}>
    <div className="qt-row">
      <div className="qt-topic">
        <Tile path={item.area.path}/>
        <div>
          <Text size="small" leading="compact" className="qt-eyebrow">{erp ? "ERPNext" : item.area.name}</Text>
          <Text size="small" leading="compact" weight="plus" className="qt-title">{item.title}</Text>
        </div>
      </div>
      {read && <small className="qt-read"><CheckCircle/> Read</small>}
    </div>
    <div className="qt-steps">
      {labels.map((label, i) => <button type="button" key={label} aria-current={step === i ? "step" : undefined}
        onClick={() => setStep(i)}><b>{i+1}</b>{label}</button>)}
    </div>
    <Diagram step={step} item={item}/>
    <div aria-live="polite" aria-atomic="true" className="qt-instruction">
      <Text key={step} size="small" leading="compact">{[start, item.instruction, item.check][step]}</Text>
    </div>
    <div className="qt-row qt-controls">
      <Button type="button" size="small" variant="secondary" disabled={!step} onClick={() => setStep(step-1)}>Back</Button>
      <small>{step+1} of 3</small>
      {step < 2 ? <Button type="button" size="small" onClick={() => setStep(step+1)}>Next <ChevronRight/></Button> :
        <Button type="button" size="small" variant={read ? "secondary" : "primary"} onClick={() => progress.toggle(item.key)}>
          {read ? "Mark unread" : "Mark as read"}</Button>}
    </div>
    {!inline && <div className="qt-footer">
      <Link to={item.area.path}>Open {item.area.name === "Storefront" ? item.control : item.area.name} <ArrowUpRightMini/></Link>
      <small>Guide only · No store changes</small>
    </div>}
  </section>
}

function LessonList({ items, current, select, read }: {
  items: Lesson[]; current: Lesson; select: (l: Lesson) => void; read: string[]
}) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const parent = list.current
    const selected = parent?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
    if (!parent || !selected) return
    const y = selected.getBoundingClientRect().top - parent.getBoundingClientRect().top
    if (y < 0 || y + selected.offsetHeight > parent.clientHeight) parent.scrollTop += y - 8
  }, [current])
  return <div ref={list} className="qt-list" aria-label="Tasks">
    {items.map(i => <button key={i.key} type="button" aria-pressed={current === i} onClick={() => select(i)}>
      <div><small>{i.area.name === "Storefront" ? i.control : i.area.name}</small><Text size="small" leading="compact" weight="plus">{i.title}</Text></div>
      {read.includes(i.key) ? <CheckCircle aria-label="Read" className="qt-read"/> : <ChevronRight/>}
    </button>)}
  </div>
}

export function ContextGuide({ area }: { area: Area }) {
  const [open,setOpen] = useState(false)
  const items = filterLessons("", undefined, area.path)
  const [item,setItem] = useState(items[0])
  const progress = useProgress()
  const shortcuts = items.filter(i => /^(Fulfil an order|Refund a payment|Request a return|Set a selling price|Manage variants|Read stock|Create a discount|Manage addresses)/.test(i.title))
  return <Container className="qt-guides qt-widget">
    <div className="qt-bar">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Tile path={area.path}/>
        <Text size="small" leading="compact" weight="plus">{area.name} guide</Text>
        <ChevronRight className={open ? "qt-turn" : ""}/>
      </button>
      {!open && shortcuts.length>0 && <div className="qt-quick">
        {shortcuts.map(i => <button type="button" key={i.key} onClick={() => { setItem(i); setOpen(true) }}>{i.title}</button>)}
      </div>}
      <Link to={"/guides?task="+item.key}>All guides <ArrowUpRightMini/></Link>
    </div>
    {open && <div className="qt-grid">
      {items.length > 1 && <LessonList items={items} current={item} select={setItem} read={progress.read}/>}
      <Walkthrough key={item.key} item={item} progress={progress} inline/>
    </div>}
  </Container>
}

const docs = "https://github.com/nirzaf/newsis.lk/blob/main/docs/release-notes"

const storefrontSections = Array.from(new Set(storefrontLessons.map(item => item.area.section)))

export function GuideLibrary() {
  const [params] = useSearchParams()
  const storefront = params.get("book") === "storefront"
  return <Library key={storefront ? "storefront" : "commerce"} storefront={storefront}/>
}

function Library({ storefront }: { storefront: boolean }) {
  const items = storefront ? storefrontLessons : lessons
  const topics = storefront ? storefrontSections : sections
  const [params,setParams] = useSearchParams()
  const [query,setQuery] = useState("")
  const [section,setSection] = useState("")
  const progress = useProgress(items)
  const [status,setStatus] = useState("All")
  const results = filterLessons(query,section,undefined,items).filter(lesson =>
    status === "All" || progress.read.includes(lesson.key) === (status === "Read")
  )
  const search = useRef<HTMLInputElement>(null)
  function clearFilters() {
    setQuery("")
    setSection("")
    setStatus("All")
    search.current?.focus()
  }
  const item = results.find(l => l.key === params.get("task")) || results[0]
  function select(l: Lesson) {
    const next = new URLSearchParams(params)
    next.set("task",l.key)
    setParams(next, {replace:true, preventScrollReset:true})
  }
  return <Container className="qt-guides qt-library">
    <div className="qt-hero">
      <div>
        <div className="qt-brand"><Tile path="/guides"/> QTS Commerce</div>
        <h1>{storefront ? "Storefront guide" : "Commerce guides"}</h1>
        <Text size="small" leading="compact">{items.length} step-by-step walkthroughs for your store.</Text>
        <div className="qt-progress"><progress value={progress.read.length} max={items.length} aria-label="Reading progress"/>{progress.read.length} read on this device</div>
      </div>
      <Parcel/>
    </div>
    <nav className="qt-release" aria-label="Guides and release notes">
      <Link to={storefront ? "/guides" : "/guides?book=storefront"}>
        {storefront ? "Commerce guides" : "Storefront guide"} <ChevronRight/>
      </Link>
      {storefront && <a className="qt-manual" href="https://github.com/nirzaf/newsis.lk/blob/main/docs/storefront-centre.md"
        target="_blank" rel="noopener noreferrer">Illustrated guide <ArrowUpRightMini/></a>}
      <a href={docs + "/README.md"} target="_blank" rel="noopener noreferrer">Release Notes <ArrowUpRightMini/></a>
      <a className="qt-manual" href={docs + "/user-guide/README.md"} target="_blank" rel="noopener noreferrer">User Guide <ArrowUpRightMini/></a>
      <a href={docs + "/user-guide/feature-index.md"} target="_blank" rel="noopener noreferrer">Feature index <ArrowUpRightMini/></a>
      <a href={docs + "/CHANGELOG.md"} target="_blank" rel="noopener noreferrer">Changelog <ArrowUpRightMini/></a>
    </nav>
    <div className="qt-search">
      <div className="qt-tools">
        <Input ref={search} type="search" placeholder="Search guides by task or keyword" aria-label="Search guides"
          value={query} onChange={e => setQuery(e.target.value)}/>
        <div role="group" aria-label="Reading status" className="qt-status">
          {["All","Unread","Read"].map(label =>
            <button key={label} type="button" aria-pressed={status === label}
              onClick={() => setStatus(label)}>{label}</button>)}
        </div>
      </div>
      <div className="qt-filters" role="group" aria-label="Guide topics">
        {["",...topics].map(s => <button key={s} type="button" aria-pressed={section===s}
          onClick={() => setSection(s)}>
          <Tile path={items.find(l => l.area.section === s)?.area.path || "/guides"}/>
          {s || "All guides"}</button>)}
      </div>
    </div>
    {item ? <div className="qt-grid">
      <div className="qt-results">
        <div className="qt-count" aria-live="polite">{results.length} {results.length === 1 ? "task" : "tasks"}</div>
        <LessonList items={results} current={item} read={progress.read} select={select}/>
      </div>
      <Walkthrough key={item.key} item={item} progress={progress}/>
    </div> : <div className="qt-empty"><MagnifyingGlass/>
      <Text size="small" leading="compact" role="status">
        {query || section ? "No guides match these filters." :
          status === "Read" ? "Guides you mark as read will appear here." : "You’ve read all the guides on this device."}
      </Text>
      <Button size="small" variant="secondary" onClick={clearFilters}>Clear filters</Button>
    </div>}
  </Container>
}
