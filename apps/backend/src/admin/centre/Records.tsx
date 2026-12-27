import { useEffect, useRef, useState } from "react"
import {
  ArrowDownMini, ArrowUpMini, BarsThree, EllipsisHorizontal, Palette, Photo, Plus, SquareTwoStack,
} from "@medusajs/icons"
import { Button, DropdownMenu, IconButton, Input, StatusBadge, Switch, Text, usePrompt } from "@medusajs/ui"
import { originalTokens, type Document } from "../../centre/types"
import { artwork } from "./client"
import { Hint, Pick, Toggle } from "./fields"
import { campaignWindow, dateLabel, hex, names, reorder, rows, same, status, statuses, upsert, type Entry, type Group } from "./model"

export function Thumbnail({ item }: { item: Entry }) {
  const image = "title" in item ? item.image || ("poster" in item && item.poster) : undefined
  if ("tokens" in item) return <div className="nc-thumb" aria-hidden>
    {(["primary","secondary","accent","surface"] as const).map(k =>
      <span key={k} style={{ background: hex.test(item.tokens[k] || "") ? item.tokens[k] : originalTokens[k] }} />)}
  </div>
  const url = artwork(image || undefined)
  if (url) return <img className="nc-thumb" alt="" src={url} loading="lazy" />
  return <div className="nc-thumb" aria-hidden>{"title" in item ? <Photo /> : <Palette />}</div>
}

function Remaining({ now, end }: { now: number; end: string }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const started = performance.now()
    const tick = () => setSeconds(Math.max(0, Math.ceil((Date.parse(end) - now - (performance.now() - started)) / 1000)))
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [now, end])
  const days = Math.floor(seconds / 86400)
  const time = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, "0")).join(":")
  return <Hint>{seconds ? (days ? days + "d " : "") + time + " remaining" : "Ended"}</Hint>
}

export type Open = (group: Group, item?: Entry, duplicate?: boolean) => void
type Props = {
  group: Group; doc: Document; live: Document; now: number; canEdit: boolean
  edit: Open; change: (doc: Document) => void
}

export function Records({ group, doc, live, now, canEdit, edit, change }: Props) {
  const prompt = usePrompt()
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState("current")
  const [target, setTarget] = useState("")
  const moving = useRef("")
  const [announcement, announce] = useState("")
  const list = rows(doc, group)
  const published = rows(live, group)
  const dirty = (item: Entry) => {
    const index = list.indexOf(item)
    return published[index]?.id !== item.id || !same(item, published[index])
  }
  const visible = list.filter(item => {
    const match = filter === "current" ? !item.archived : filter === "all" || (filter === "Draft" ? dirty(item) :
      status(item, doc, now) === filter && (filter !== "Published" || !dirty(item)))
    return match && [item.name, "title" in item && item.title, "kind" in item && item.kind]
      .some(text => text && text.toLowerCase().includes(search.trim().toLowerCase()))
  })
  const sortable = canEdit && !search && filter === "current" && visible.length > 1
  const update = (item: Entry) => change(upsert(doc, group, item))

  async function archive(item: Entry) {
    if (!item.archived && !await prompt({ title: "Archive " + item.name + "?", description: "Remove it from the next publication. You can restore it from the Archived list.",
      confirmText: "Archive", cancelText: "Cancel" })) return
    update({ ...item, archived: !item.archived, enabled: false })
    if (item.archived) setFilter("current")
  }

  async function original() {
    if (!await prompt({ title: "Restore Original Newsis?", description: "Pause custom themes in this draft, including seasonal themes. Your saved designs will remain available.",
      confirmText: "Restore original", cancelText: "Cancel" })) return
    change({ ...doc, themes: doc.themes.map(theme => ({ ...theme, enabled: false })) })
  }

  function move(from: string, to: string) {
    if (from && to && sortable && from !== to) {
      change(reorder(doc, group, from, to))
      const label = visible.find(item => item.id === from)?.name
      announce(label + " moved to position " + (visible.findIndex(item => item.id === to) + 1))
    }
    moving.current = ""
    setTarget("")
  }

  return <div className="nc-stack">
    {group === "seasonals" && <div className="nc-panel">
      <Toggle label="Enable seasonal campaigns and effects" value={doc.seasonalEnabled} disabled={!canEdit}
        change={seasonalEnabled => change({ ...doc, seasonalEnabled })} />
      <Hint>Publish to apply this switch. When enabled, the existing festive calendar applies outside configured campaigns.</Hint>
    </div>}
    {group === "themes" && <div className="nc-between nc-panel">
      <div className="nc-row">
        <Thumbnail item={{ id: "default", name: "Original Newsis", tokens: originalTokens, enabled: true }} />
        <div><Text weight="plus" size="small">Original Newsis</Text><Hint>Permanent default</Hint></div>
      </div>
      {canEdit && <Button size="small" variant="secondary" disabled={!doc.themes.some(t => t.enabled)} onClick={original}>Restore original</Button>}
    </div>}
    <div className="nc-tools">
      <Input type="search" aria-label="Search records" placeholder="Search name or title" value={search} onChange={e => setSearch(e.target.value)} />
      <Pick label="Status" options={{ current: "Current", all: "All statuses", ...Object.fromEntries(Object.keys(statuses).map(s => [s, s])) }}
        value={filter} change={setFilter} />
    </div>
    {visible.length > 0 ? <>
      <Hint>{visible.length} of {list.length} · Colombo time{sortable ? " · Drag to arrange within a priority." : ""}</Hint>
      <div className="sr-only" role="status">{announcement}</div>
      <div role="list" className="nc-records" aria-label={names[group] + " list"}>
        {visible.map((item, i) => {
          const schedule = status(item, doc, now)
          const { startsAt, endsAt } = campaignWindow(item, doc, now)
          const draft = dirty(item)
          const label = draft && schedule === "Published" ? "Draft" : schedule
          return <div key={item.id} role="listitem" data-record={item.id} className="nc-record" data-drop={target === item.id}
            onDragOver={e => {
              if (!moving.current || !sortable) return
              e.preventDefault()
              e.dataTransfer.dropEffect = "move"
              setTarget(item.id)
            }}
            onDrop={e => { e.preventDefault(); move(moving.current, item.id) }}>
            {sortable && <button type="button" className="nc-grip" aria-label={"Reorder " + item.name}
              title="Drag or use the up and down arrow keys" draggable
              onTouchStart={() => { moving.current = item.id }}
              onTouchMove={e => {
                const touch = e.touches[0]
                const row = document.elementFromPoint(touch.clientX, touch.clientY)?.closest<HTMLElement>("[data-record]")
                setTarget(row?.dataset.record ?? "")
              }}
              onTouchEnd={() => move(moving.current, target)}
              onTouchCancel={() => move("", "")}
              onDragStart={e => {
                moving.current = item.id
                e.dataTransfer.effectAllowed = "move"
                e.dataTransfer.setData("text/plain", item.id)
              }}
              onDragEnd={() => move("", "")}
              onKeyDown={e => {
                if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
                e.preventDefault()
                move(item.id, visible[i + (e.key === "ArrowDown" ? 1 : -1)]?.id)
              }}><BarsThree /></button>}
            <Thumbnail item={item} />
            <div className="nc-subject">
              {canEdit ? <button className="nc-name" onClick={() => edit(group, item)}>{item.name}</button> :
                <Text size="small" weight="plus">{item.name}</Text>}
              <Hint>{startsAt || endsAt ? `${dateLabel(startsAt)} – ${dateLabel(endsAt)}` :
                ("title" in item && item.title !== item.name ? item.title : "No date limit")}</Hint>
              {group === "flash" && schedule === "Published" && endsAt && <Remaining now={now} end={endsAt} />}
              {!!item.priority && <Hint>Priority {item.priority}</Hint>}
            </div>
            <div className="nc-row nc-state">
              <StatusBadge color={statuses[label]}>{label}</StatusBadge>
              {draft && label !== "Draft" && <Hint>Draft</Hint>}
            </div>
            {canEdit && <div className="nc-row nc-buttons">
              {!item.archived && <Switch aria-label={"Enable " + item.name} size="small" checked={item.enabled}
                onCheckedChange={enabled => update({ ...item, enabled })} />}
              <DropdownMenu>
                <DropdownMenu.Trigger asChild>
                  <IconButton variant="transparent" size="small" aria-label={"Actions for " + item.name}><EllipsisHorizontal /></IconButton>
                </DropdownMenu.Trigger>
                <DropdownMenu.Content>
                  <DropdownMenu.Item onSelect={() => edit(group, item)}>Edit</DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={() => edit(group, item, true)}><SquareTwoStack />{group === "themes" ? "Save as new theme" : "Duplicate"}</DropdownMenu.Item>
                  {sortable && <>
                    <DropdownMenu.Item disabled={!i} onSelect={() => move(item.id, visible[i - 1].id)}><ArrowUpMini />Move up</DropdownMenu.Item>
                    <DropdownMenu.Item disabled={i === visible.length - 1} onSelect={() => move(item.id, visible[i + 1].id)}><ArrowDownMini />Move down</DropdownMenu.Item>
                  </>}
                  <DropdownMenu.Separator />
                  <DropdownMenu.Item onSelect={() => void archive(item)}>{item.archived ? "Restore paused" : "Archive"}</DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu>
            </div>}
          </div>
        })}
      </div>
    </> : <div className="nc-empty">
      <Text weight="plus" size="small">{list.length ? "No matching records" : "No " + names[group].toLowerCase() + " yet"}</Text>
      {list.length ? <Button size="small" variant="secondary" onClick={() => { setFilter("current"); setSearch("") }}>Clear filters</Button> :
        canEdit && <Button size="small" variant="secondary" onClick={() => edit(group)}><Plus /> Create {names[group].toLowerCase()}</Button>}
    </div>}
  </div>
}
