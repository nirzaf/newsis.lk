import { useState } from "react"
import { ArrowRight, Plus } from "@medusajs/icons"
import { Button, StatusBadge, Text } from "@medusajs/ui"
import type { AdminState, Document } from "../../centre/types"
import { campaignWindow, dateLabel, differences, groups, names, rows, status, type Area } from "./model"
import { Hint } from "./fields"
import { Thumbnail, type Open } from "./Records"

export function Overview({ state, doc, now, edit, navigate }: {
  state: AdminState; doc: Document; now: number; edit: Open; navigate: (area: Area) => void
}) {
  const [tab, setTab] = useState<"Active" | "Scheduled" | "Expiring offers">("Active")
  const changes = differences(state.live, doc)
  const campaigns = groups.filter(group => group !== "sections")
    .flatMap(group => rows(state.live, group).map(item => ({ item, group, window: campaignWindow(item, state.live, now), status: status(item, state.live, now) })))
  const active = campaigns.filter(c => c.status === "Published")
  const lists = {
    Active: active.sort((a, b) => (b.item.priority || 0) - (a.item.priority || 0)),
    Scheduled: campaigns.filter(c => c.status === "Scheduled").sort((a, b) => (a.window.startsAt || "").localeCompare(b.window.startsAt || "")),
    "Expiring offers": active.filter(({ item, window }) => "flash" in item && window.endsAt && Date.parse(window.endsAt) <= now + 7 * 86400000)
      .sort((a, b) => (a.window.endsAt || "").localeCompare(b.window.endsAt || "")),
  }
  return <div className="nc-stack">
    <div className="nc-between nc-panel">
      <div>
        <Text size="small" weight="plus">{changes.length ? "Unpublished changes" : "Draft matches the storefront"}</Text>
        <Hint>{changes.length ? changes.join(" · ") : "No changes waiting for publication."}</Hint>
        {state.scheduledAt && <Hint>Publication due {dateLabel(state.scheduledAt)} in Colombo</Hint>}
      </div>
      <Button variant="secondary" size="small" onClick={() => navigate("preview")}>Review draft <ArrowRight /></Button>
    </div>
    <div className="nc-between">
      <Text size="small" weight="plus">Campaign calendar</Text>
      <Hint>{dateLabel(now)} · Colombo</Hint>
    </div>
    <div className="nc-tabs" role="group" aria-label="Campaigns">
      {(Object.keys(lists) as (keyof typeof lists)[]).map(key =>
        <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{key} <span>{lists[key].length}</span></button>)}
    </div>
    {lists[tab].length ? <div aria-label={tab} className="nc-campaigns">
      {lists[tab].map(({ item, group, window }) => <button key={group + item.id} className="nc-campaign"
        onClick={() => navigate(group)}>
        <Thumbnail item={item} />
        <div className="nc-subject">
          <Text size="small" weight="plus">{item.name}</Text>
          <Hint>{names[group]}</Hint>
        </div>
        <div className="nc-dates">{tab === "Scheduled" ? "Starts " + dateLabel(window.startsAt) :
          window.endsAt ? "Ends " + dateLabel(window.endsAt) : "No end date"}</div>
        <ArrowRight />
      </button>)}
    </div> : <div className="nc-empty"><Hint>{tab === "Expiring offers" ? "No active offers end in the next seven days." :
      tab === "Scheduled" ? "No upcoming starts in the published content." : "No active campaigns."}</Hint></div>}
    {state.role !== "viewer" && <>
      <Text size="small" weight="plus">Quick actions</Text>
      <div className="nc-row">{(["heroes","offers","announcements","flash"] as const).map(group =>
        <Button size="small" variant="secondary" key={group} onClick={() => edit(group)}><Plus />{names[group]}</Button>)}</div>
    </>}
    {state.history[0] && <div className="nc-between nc-history">
      <div className="nc-row"><StatusBadge>v{state.revision}</StatusBadge><Hint>Last updated {dateLabel(state.history[0].createdAt)}</Hint></div>
      <Button size="small" variant="transparent" onClick={() => navigate("history")}>Activity history <ArrowRight /></Button>
    </div>}
  </div>
}
