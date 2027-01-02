import { useEffect, useState } from "react"
import { Link, useBlocker, useSearchParams } from "react-router-dom"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { defineRouteConfig } from "@medusajs/admin-sdk"
import {
  ArrowPath, BellAlert, Bolt, BuildingStorefront, Calendar, Eye, GridLayout, History, House, Images, Palette, Photo, Plus, Share, Tag,
} from "@medusajs/icons"
import { Button, Container, Heading, IconButton, StatusBadge, Text, toast, usePrompt } from "@medusajs/ui"
import type { AdminState, Document } from "../../../centre/types"
import StorefrontAccess from "../../permissions/StorefrontAccess"
import MediaLibrary from "../../media/MediaLibrary"
import { endpoint, sdk } from "../../centre/client"
import { create, forRequest, groups, names, same, type Area } from "../../centre/model"
import { Hint, Pick } from "../../centre/fields"
import { Editor, type Editing } from "../../centre/Editor"
import { Records, type Open } from "../../centre/Records"
import { Overview } from "../../centre/Overview"
import { Activity, Publishing, actions, type Command } from "../../centre/Publishing"
import { SocialPosting } from "../../centre/SocialPosting"
import "../../centre/centre.css"

export const config = defineRouteConfig({ label: "Storefront", icon: BuildingStorefront })

const navigation = {
  overview: ["Overview", House, "Published campaigns and upcoming changes."],
  heroes: ["Hero Banners", Photo, "Arrange the slides shoppers see on the homepage."],
  offers: ["Promotional Offers", Tag, "Pair artwork with Medusa promotions or feature a collection."],
  flash: ["Flash Sales", Bolt, "Schedule time-limited deals backed by Medusa promotions."],
  announcements: ["Announcement Bar", BellAlert, "Choose messages, audiences and where notices appear."],
  themes: ["Theme & Appearance", Palette, "Manage brand colours, logos, typography and spacing."],
  seasonals: ["Seasonal Campaigns", Calendar, "Coordinate themes, decorations and content around a date range."],
  media: ["Media Library", Images, "Reuse storefront images, videos and posters."],
  social: ["Social Posting", Share, "Post published promotions to the Facebook Page and Instagram."],
  sections: ["Homepage Sections", GridLayout, "Arrange and schedule the sections on your homepage."],
  preview: ["Preview & Publishing", Eye, "Review the storefront at different sizes and times before publishing."],
  history: ["Activity History", History, "Compare revisions and restore a previous draft. Times are in Colombo."],
} as const
const areas = Object.keys(navigation) as Area[]
const queryKey = ["storefront-centre", "state"]
const roles = { admin: "Administrator", editor: "Content editor", manager: "Marketing manager", viewer: "Viewer" }

export default function Storefront() {
  const [params, setParams] = useSearchParams()
  const area = areas.find(key => key === params.get("area")) ?? "overview"
  const group = groups.find(key => key === area)
  const navigate = (next: Area) => setParams({ area: next })
  const prompt = usePrompt()
  const client = useQueryClient()
  const [local, setLocal] = useState<{ doc: Document; revision: number }>()
  const [editing, setEditing] = useState<Editing>()
  const read = useQuery({
    queryKey, retry: false, gcTime: 0,
    queryFn: ({ signal }) => sdk.client.fetch<AdminState>(endpoint, { signal, cache: "no-store" }),
    refetchInterval: 60000,
  })
  const state = read.data
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const start = performance.now()
    setElapsed(0)
    const timer = window.setInterval(() => setElapsed(performance.now() - start), 15000)
    return () => window.clearInterval(timer)
  }, [read.dataUpdatedAt])

  const write = useMutation({
    mutationFn: (body: Command & { revision: number }) => sdk.client.fetch<AdminState>(endpoint, { method: "POST", body }),
    retry: false,
    onMutate: () => client.cancelQueries({ queryKey }),
    onSuccess: (result, request) => {
      client.setQueryData(queryKey, result)
      void client.invalidateQueries({ queryKey: ["storefront-media"] })
      setLocal(undefined)
      setEditing(undefined)
      toast.success(actions[request.action])
    },
    onError: error => {
      toast.error(error.message || "Could not save changes.")
      void read.refetch()
    },
  })
  const dirty = !!local && !same(local.doc, state?.draft)
  const protectedChanges = dirty || !!editing || write.isPending
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    protectedChanges && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (blocker.state !== "blocked") return
    if (write.isPending) { blocker.reset(); return }
    if (window.confirm("Leave Storefront and discard unsaved changes?")) blocker.proceed()
    else blocker.reset()
  }, [blocker, write.isPending])
  useEffect(() => {
    if (!protectedChanges) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [protectedChanges])

  if (read.isPending) return <Container aria-busy="true" className="nc-stack nc-loading">
    <Heading>Storefront</Heading><Text size="small">Loading campaigns…</Text>
    <div /><div /><div />
  </Container>
  if (!state || (read.error && [401,403].includes((read.error as { status?: number }).status ?? 0))) {
    return <Container className="nc-stack">
      <Heading>Storefront</Heading>
      <Hint error>Could not load the storefront. Check your session and Storefront access.</Hint>
      <div><Button size="small" onClick={() => read.refetch()}>Retry</Button></div>
    </Container>
  }

  const canPublish = state.role === "admin" || state.role === "manager"
  const canEdit = canPublish || state.role === "editor"
  const pending = write.isPending
  const stale = !!local && local.revision !== state.revision
  const doc = local?.doc ?? state.draft
  const now = state.now + elapsed
  const problem = stale ? "A newer revision is available. Discard local edits and review the latest draft before saving." : write.error?.message
  const change = (next: Document) => {
    if (!canEdit || pending) return
    write.reset()
    setLocal({ doc: next, revision: local?.revision ?? state.revision })
  }
  const edit: Open = (group, item, duplicate) => {
    if (!canEdit || pending) return
    change(doc)
    const initial = !item ? create(group) : duplicate
      ? { ...item, id: crypto.randomUUID(), name: (item.name + " copy").slice(0, 140), archived: false, enabled: false } : item
    setEditing({ group, initial, isNew: !item || !!duplicate })
  }
  const submit = (request: Command) => {
    if (stale || pending || !canEdit || (!canPublish && !["save", "rollback"].includes(request.action))) return
    write.mutate({ ...request, revision: local?.revision ?? state.revision,
      document: request.document ? forRequest(request.document) : undefined })
  }
  async function refresh() {
    if (dirty && !await prompt({ title: "Discard unsaved changes?", description: "Load the latest saved draft and remove your unsaved changes.",
      confirmText: "Discard changes", cancelText: "Keep editing" })) return
    setLocal(undefined)
    write.reset()
    void read.refetch()
  }

  return <Container className="nc-root nc-centre">
    <header className="nc-between nc-head">
      <div className="nc-row">
        <div className="nc-emblem"><BuildingStorefront /></div>
        <div>
          <Heading level="h1">Storefront</Heading>
          <Hint>{roles[state.role]} · Revision {state.revision}</Hint>
        </div>
      </div>
      <div className="nc-row">
        <IconButton size="small" variant="transparent" title={dirty ? "Discard changes" : "Refresh"}
          aria-label={dirty ? "Discard changes" : "Refresh"} disabled={pending || read.isFetching}
          onClick={refresh}><ArrowPath /></IconButton>
        {dirty && <StatusBadge color="orange">Unsaved</StatusBadge>}
        {canEdit && <Button size="small" variant="secondary" isLoading={pending && write.variables?.action === "save"}
          disabled={!dirty || pending || stale} onClick={() => submit({ action: "save", document: doc })}>Save draft</Button>}
        {area !== "preview" && <Button size="small" disabled={pending} onClick={() => navigate("preview")}><Eye /> Preview</Button>}
      </div>
    </header>
    <div className="nc-layout">
      <nav aria-label="Storefront areas" className="nc-nav">
        {areas.map(key => {
          const [label, Icon] = navigation[key]
          return <Link key={key} to={"?area=" + key} aria-current={area === key ? "page" : undefined}>
            <Icon />{label}
          </Link>
        })}
      </nav>
      <div className="nc-mobile">
        <Pick<string> label="Storefront area" options={Object.fromEntries(areas.map(key => [key, navigation[key][0]]))}
          value={area} change={key => navigate(key as Area)} />
      </div>
      <div className="nc-main nc-stack">
        <div className="nc-between">
          <div>
            <Heading level="h2">{navigation[area][0]}</Heading>
            <Hint>{navigation[area][2]}</Hint>
          </div>
          {group && canEdit && <Button size="small" disabled={pending || stale} onClick={() => edit(group)}>
            <Plus /> New {names[group].toLowerCase()}
          </Button>}
        </div>
        {problem && <div role="alert"><Hint error>{problem}</Hint></div>}
        {read.isError && <Hint error>Refresh failed. You are viewing the last loaded revision.</Hint>}
        <fieldset disabled={pending} className="nc-stack">
          {area === "overview" && <>
            <Overview state={state} doc={doc} now={now} edit={edit} navigate={navigate} />
            {state.role === "admin" && <StorefrontAccess />}
          </>}
          {group && <Records key={group} group={group} doc={doc} live={state.live} now={now} canEdit={canEdit}
            edit={edit} change={change} />}
          {area === "media" && <MediaLibrary canEdit={canEdit} />}
          {area === "social" && <SocialPosting canPublish={canPublish} />}
          {area === "preview" && <Publishing key={state.revision} state={state} doc={doc} now={now} pending={pending || stale} submit={submit} />}
          {area === "history" && <Activity state={state} doc={doc} pending={pending || stale} submit={submit} />}
        </fieldset>
      </div>
    </div>
    {editing && canEdit && <Editor {...editing} document={doc} canPublish={canPublish} pending={pending}
      error={problem} close={() => { setEditing(undefined); if (!dirty) setLocal(undefined) }}
      save={document => submit({ action: "save", document })}
      preview={document => { change(document); setEditing(undefined); navigate("preview") }} />}
  </Container>
}
