import { useMemo, useRef, useState } from "react"
import { Button, Drawer, FocusModal, Text, usePrompt } from "@medusajs/ui"
import { Eye } from "@medusajs/icons"
import type { Document } from "../../centre/types"
import { names, same, upsert, validate, type Entry, type Group } from "./model"
import { Block, DateField, Field, Hint, Numeric, Pick, Toggle } from "./fields"
import { ContentFields } from "./ContentFields"
import { Appearance, Season } from "./Appearance"
import { Preview } from "./Preview"

export type Editing = { group: Group; initial: Entry; isNew: boolean }

type Props = Editing & {
  document: Document; canPublish: boolean; pending: boolean; error?: string
  close: () => void; save: (doc: Document) => void; preview: (doc: Document) => void
}

export function Editor({ group, initial, isNew, document, close, canPublish, save, preview, pending, error }: Props) {
  const [item, setItem] = useState(initial)
  const [linked, setLinked] = useState(document)
  const [attempted, setAttempted] = useState(false)
  const panel = useRef<HTMLFieldSetElement>(null)
  const prompt = usePrompt()
  const theme = group === "themes"
  const [isolate, setIsolate] = useState(true)
  const draft = useMemo(() => upsert(linked, group, item), [linked, group, item])
  const illustration = useMemo(() => {
    if (!isolate || !("tokens" in item)) return draft
    // Force only the edited design in this simulator. Never submit these overrides as draft changes.
    return { ...draft, themes: [{ ...item, enabled: true, archived: false, startsAt: undefined,
      endsAt: undefined, seasonalId: undefined }], seasonals: draft.seasonals.map(s => ({ ...s, themeId: undefined })) }
  }, [isolate, item, draft])
  const errors = validate(item, group)
  const patch = (part: Partial<Entry>) => setItem(current => ({ ...current, ...part } as Entry))

  async function cancel() {
    if (pending) return
    if ((linked !== document || !same(initial, item)) && !await prompt({
      title: "Discard these edits?", description: "Changes made in this editor will be lost.",
      confirmText: "Discard edits", cancelText: "Keep editing",
    })) return
    close()
  }

  function submit(action: (doc: Document) => void) {
    setAttempted(true)
    const invalid = panel.current?.querySelector<HTMLInputElement>("input:invalid")
    if (invalid) {
      const section = invalid.closest("details")
      if (section) section.open = true
      invalid.reportValidity()
      return
    }
    if (!errors.length && !pending) action(draft)
  }

  const heading = (isNew ? "New " : "Edit ") + names[group].toLowerCase()
  const description = "Saving updates the entire draft. Publish separately after review."
  const content = <div className={theme ? "nc-split" : "nc-editor"}>
    <fieldset ref={panel} className="nc-stack" disabled={pending}>
      <Field label="Internal name" value={item.name} change={name => patch({ name })} maxLength={140}
        tip="Visible to staff only." />
      <div className="nc-pair">
        <Toggle label="Enabled" value={item.enabled} change={enabled => patch({ enabled })} />
        <Numeric label="Priority" min={-10000} max={10000} fallback={0} value={item.priority}
          change={priority => patch({ priority })} tip="Higher values appear first. Equal values follow the list order." />
      </div>
      {item.archived && <Hint>Archived. Restore this item in the list before publishing.</Hint>}
      <Block title="Schedule in Colombo" open={group === "seasonals" || group === "flash" || theme || !!item.startsAt || !!item.endsAt}
        help={group === "flash" ? "Both dates are required. Match the linked promotion’s window." : "Use local Sri Lanka time (UTC+05:30). Leave either end blank for no limit."}>
        <div className="nc-pair">
          <DateField label="Start" value={item.startsAt} change={startsAt => patch({ startsAt })} />
          <DateField label="End" value={item.endsAt} change={endsAt => patch({ endsAt })} />
        </div>
        {group !== "seasonals" && <Pick label="Seasonal campaign" value={item.seasonalId || ""}
          options={{ "": "Independent", ...Object.fromEntries(document.seasonals.map(s => [s.id, s.name])) }}
          change={seasonalId => patch({ seasonalId: seasonalId || undefined })} />}
        {(group === "seasonals" || theme) && <Hint>For overlapping dates, use different priorities. The highest active priority wins.</Hint>}
      </Block>
      {"title" in item ? <ContentFields group={group} item={item} patch={patch} canPublish={canPublish} /> :
        "tokens" in item ? <Appearance theme={item} patch={patch} /> :
        <Season item={item} doc={linked} change={(doc, season) => { setLinked(doc); setItem(season) }} />}
    </fieldset>
    {theme && <aside className="nc-live">
      <Text weight="plus" size="small">Live draft preview</Text>
      <Toggle label="Show this theme regardless of schedule" value={isolate} change={setIsolate} />
      <Hint>{isolate ? "This affects only this preview. Your schedule stays unchanged." : "Using the theme active at the simulated time."}</Hint>
      <Preview compact document={illustration} />
    </aside>}
  </div>

  const actions = <div className="nc-stack nc-actions">
    {(error || (attempted && errors.length > 0)) && <div role="alert" className="nc-errors">
      {error && <Hint error>{error}</Hint>}
      {attempted && errors.map(msg => <Hint key={msg} error>{msg}</Hint>)}
    </div>}
    <div className="nc-between">
      <Button type="button" variant="transparent" size="small" onClick={cancel} disabled={pending}>Cancel</Button>
      <div className="nc-row">
        <Button type="button" size="small" variant="secondary" onClick={() => submit(preview)} disabled={pending}><Eye /> Apply & preview</Button>
        <Button type="button" size="small" isLoading={pending} disabled={pending}
          onClick={() => submit(save)}>Save draft</Button>
      </div>
    </div>
  </div>

  if (!isNew && !theme) return <Drawer open onOpenChange={open => { if (!open) void cancel() }}>
    <Drawer.Content className="nc-root">
      <Drawer.Header>
        <Drawer.Title>{heading}</Drawer.Title>
        <Drawer.Description className="text-ui-fg-subtle">{description}</Drawer.Description>
      </Drawer.Header>
      <Drawer.Body className="overflow-auto">{content}</Drawer.Body>
      <Drawer.Footer>{actions}</Drawer.Footer>
    </Drawer.Content>
  </Drawer>
  return <FocusModal open onOpenChange={open => { if (!open) void cancel() }}>
    <FocusModal.Content className="nc-root">
      <FocusModal.Header><FocusModal.Title>{heading}</FocusModal.Title></FocusModal.Header>
      <FocusModal.Body className="overflow-auto">
        <div className={theme ? "nc-wide" : "nc-selection"}>
          <FocusModal.Description className="text-ui-fg-subtle">{description}</FocusModal.Description>
          {content}
        </div>
      </FocusModal.Body>
      <FocusModal.Footer>{actions}</FocusModal.Footer>
    </FocusModal.Content>
  </FocusModal>
}
