import { useState } from "react"
import { Button, Input, StatusBadge, Text, usePrompt } from "@medusajs/ui"
import { ArrowUturnLeft, Calendar, Eye } from "@medusajs/icons"
import { useQuery } from "@tanstack/react-query"
import { defaultDocument, type AdminState, type Document } from "../../centre/types"
import { endpoint, sdk } from "./client"
import { DateField, Field, Hint, Pick } from "./fields"
import { dateLabel, differences, groups, names, rows, same } from "./model"
import { Preview } from "./Preview"

export const actions = {
  save: "Draft saved", rollback: "Draft restored", publish: "Published", schedule: "Publication scheduled",
  unpublish: "Original storefront restored", cancel: "Publication cancelled",
}
export type Command = { action: keyof typeof actions; target?: number; document?: Document; reason?: string; when?: string }
type Props = {
  state: AdminState; doc: Document; now: number; pending: boolean; submit: (command: Command) => void
}

function Summary({ before, after }: { before: Document; after: Document }) {
  const changed = differences(before, after)
  return <div className="nc-panel">
    <Text size="small" weight="plus">{changed.length ? "Unpublished changes" : "Draft matches published content"}</Text>
    {changed.length > 0 && <Hint>{changed.join(" · ")}</Hint>}
  </div>
}

export function Publishing({ state, doc, now, pending, submit }: Props) {
  const confirm = usePrompt()
  const [when, setWhen] = useState<string>()
  const [reason, setReason] = useState("")
  const [source, setSource] = useState("draft")
  const scheduled = (state as AdminState & { scheduled?: Document | null }).scheduled
  const invalid = !!when && Date.parse(when) <= now
  const dirty = !same(doc, state.draft)
  const canPublish = state.role === "admin" || state.role === "manager"

  async function run(action: "publish" | "schedule" | "cancel" | "unpublish") {
    const [title, description] = {
      publish: ["Publish now", "Replace the public storefront with this entire draft, including unsaved changes."],
      schedule: ["Schedule publication", "Publish this snapshot on " + dateLabel(when) + " in Colombo. Subsequent draft edits will not be included."],
      cancel: ["Cancel publication", "Remove the scheduled snapshot. The saved draft and current storefront will stay in place."],
      unpublish: ["Unpublish", "Restore the original Newsis storefront and cancel pending publication. The saved draft stays available."],
    }[action]
    if (await confirm({ title: title + "?", description, confirmText: title,
      cancelText: "Go back", variant: action === "unpublish" || action === "cancel" ? "danger" : "confirmation" })) {
      submit({ action, reason, when: action === "schedule" ? when : undefined,
        document: action === "publish" || action === "schedule" ? doc : undefined })
    }
  }

  return <div className="nc-stack">
    <Summary before={state.live} after={doc} />
    {state.scheduledAt && <div className="nc-between nc-panel">
      <div>
        <Text size="small" weight="plus">Scheduled for {dateLabel(state.scheduledAt)} in Colombo</Text>
        <Hint>Cancel this publication before scheduling another or publishing now.</Hint>
      </div>
      {canPublish && <Button size="small" variant="secondary" disabled={pending || dirty} onClick={() => run("cancel")}>Cancel publication</Button>}
    </div>}
    {canPublish ? <div className="nc-stack">
      <Field label="Change note" placeholder="Optional note for activity history" maxLength={400} value={reason} change={setReason} />
      {!state.scheduledAt && <div className="nc-row nc-end">
        <DateField label="Publication time in Colombo" value={when} change={setWhen} />
        <Button size="small" variant="secondary" disabled={!when || invalid || pending} onClick={() => run("schedule")}><Calendar /> Schedule publication</Button>
        <Button size="small" disabled={pending} onClick={() => run("publish")}>Publish now</Button>
      </div>}
      {invalid && <Hint error>Choose a future date and time.</Hint>}
      {dirty && <Hint>Save the draft before cancelling or unpublishing. Publishing and scheduling include your unsaved edits.</Hint>}
    </div> : <Hint>Managers and administrators can publish or schedule this draft.</Hint>}
    <div className="nc-divider" />
    <Pick label="Preview source" value={source} change={setSource}
      options={{ draft: "Current draft", live: "Published content", ...(scheduled ? { scheduled: "Scheduled publication" } : {}) }} />
    <Preview document={source === "live" ? state.live : source === "scheduled" && scheduled ? scheduled : doc} />
    {canPublish && <div className="nc-between nc-panel">
      <div><Text weight="plus" size="small">Return to the original storefront</Text><Hint>This also cancels a scheduled publication.</Hint></div>
      <Button variant="danger" size="small" disabled={dirty || pending} onClick={() => run("unpublish")}>Unpublish</Button>
    </div>}
  </div>
}

type Version = Pick<AdminState, "draft" | "live">

function Difference({ before, after }: { before: Document; after: Document }) {
  return <>
    {before.seasonalEnabled !== after.seasonalEnabled && <Hint>Seasonal effects {after.seasonalEnabled ? "enabled" : "disabled"}</Hint>}
    {groups.map(group => {
      const old = rows(before, group), next = rows(after, group)
      if (same(old, next)) return null
      const ids = Array.from(new Set([...next, ...old].map(row => row.id)))
      return <section className="nc-stack" key={group}>
        <Text weight="plus" size="small">{names[group]}</Text>
        {ids.map(id => {
          const a = old.findIndex(row => row.id === id), b = next.findIndex(row => row.id === id)
          if (a === b && same(old[a], next[b])) return null
          return <details key={id}>
            <summary>{(next[b] || old[a]).name} · {a < 0 ? "Added" : b < 0 ? "Removed" : a !== b ? "Position " + (a + 1) + " to " + (b + 1) : "Edited"}</summary>
            <div className="nc-pair">{[old[a], next[b]].map((value, i) => <div key={i}>
              <Hint>{i ? "After" : "Before"}</Hint><pre>{value ? JSON.stringify(value, null, 2) : "Absent"}</pre>
            </div>)}</div>
          </details>
        })}
      </section>
    })}
    {same(before, after) && <Hint>No content changes.</Hint>}
  </>
}

function useVersion(revision: number) {
  return useQuery<Version>({
    queryKey: ["storefront-centre", "revision", revision],
    queryFn: ({ signal }) => revision <= 0 ? Promise.resolve({ draft: defaultDocument(), live: defaultDocument() })
      : sdk.client.fetch<Version>(endpoint + "/history/" + revision, { signal, cache: "no-store" }),
    retry: false, gcTime: 0,
  })
}

function Comparison({ revision, canRestore, pending, submit }: {
  revision: number; canRestore: boolean; pending: boolean; submit: Props["submit"]
}) {
  const previous = useVersion(revision - 1)
  const version = useVersion(revision)
  const prompt = usePrompt()
  if (previous.isError || version.isError) return <Hint error>Could not load revision details. Reopen to retry.</Hint>
  if (!previous.data || !version.data) return <Hint>Loading changes…</Hint>
  async function restore() {
    if (await prompt({ title: "Roll back to revision " + revision + "?", description: "Replace the saved draft with this earlier draft. Published and scheduled content will stay as it is.",
      confirmText: "Restore draft", cancelText: "Cancel" })) submit({ action: "rollback", target: revision })
  }
  return <div className="nc-panel nc-stack">
    {(["draft","live"] as const).map(key => <div key={key}>
      <Text size="small" weight="plus">{key === "draft" ? "Draft changes" : "Published changes"}</Text>
      <Difference before={previous.data![key]} after={version.data![key]} />
    </div>)}
    {canRestore && <div>
      <Button variant="secondary" size="small" disabled={pending} onClick={restore}><ArrowUturnLeft /> Restore draft</Button>
    </div>}
  </div>
}

export function Activity({ state, doc, pending, submit }: Omit<Props, "now">) {
  const [search, setSearch] = useState("")
  const [expanded, setExpanded] = useState<number>()
  const dirty = !same(state.draft, doc)
  const entries = state.history.filter(entry =>
    [entry.actor, entry.action, entry.reason, String(entry.revision), actions[entry.action as keyof typeof actions]]
      .some(value => value?.toLowerCase().includes(search.toLowerCase().trim())))
  return <div className="nc-stack">
    <Input aria-label="Search activity" placeholder="Search by revision, user, action or note" value={search} type="search" onChange={e => setSearch(e.target.value)} />
    {dirty && <Hint>Save or discard your changes before rolling back.</Hint>}
    {!entries.length && <div className="nc-empty"><Hint>{search ? "No matching activity." : "The first saved change will appear here."}</Hint></div>}
    {entries.map(entry => <div key={entry.revision}>
      <div className="nc-between nc-history">
        <div>
          <div className="nc-row">
            <StatusBadge color={entry.action === "publish" ? "green" : "grey"}>v{entry.revision}</StatusBadge>
            <Text size="small" weight="plus">{actions[entry.action as keyof typeof actions] || entry.action}</Text>
          </div>
          <Hint>{dateLabel(entry.createdAt)} · {entry.actor}</Hint>
          {entry.reason && <Text size="small">{entry.reason}</Text>}
        </div>
        <Button size="small" variant="secondary" aria-expanded={expanded === entry.revision}
          onClick={() => setExpanded(expanded === entry.revision ? undefined : entry.revision)}>
          <Eye />{expanded === entry.revision ? "Hide changes" : "View changes"}
        </Button>
      </div>
      {expanded === entry.revision && <Comparison revision={entry.revision} canRestore={state.role !== "viewer" && state.revision > entry.revision}
        pending={pending || dirty} submit={submit} />}
    </div>)}
    {state.role !== "viewer" && !!state.revision && <details>
      <summary>Original Newsis · v0</summary>
      <Comparison revision={0} canRestore pending={pending || dirty} submit={submit} />
    </details>}
  </div>
}
