import { useId, useState } from "react"
import { Button, Drawer, Input, Label, Select, Text, toast } from "@medusajs/ui"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { imageDefaults, type ImageOptions } from "../../lib/image-options"
import { endpoint, sdk } from "../centre/client"

type Settings = { options: ImageOptions; revision: number; canManage: boolean }
const path = endpoint + "/image-settings"
export const imageSettingsQuery = {
  queryKey: ["storefront-image-settings"],
  queryFn: () => sdk.client.fetch<Settings>(path),
  retry: false,
}

const fields = [
  ["maxInputBytes", "Maximum input (bytes)", 1000000, 25000000],
  ["maxOutputBytes", "Maximum saved size (bytes)", 50000, 1000000],
  ["quality", "Initial quality", 40, 95],
  ["minQuality", "Minimum quality", 40, 95],
  ["maxDimension", "Longest side (pixels)", 320, 2400],
] as const

export default function ImageSettings({ settings, close }: { settings: Settings; close: () => void }) {
  const id = useId()
  const client = useQueryClient()
  const [draft, setDraft] = useState(settings.options)
  const invalidRange = draft.minQuality > draft.quality
  const save = useMutation({
    retry: false,
    mutationFn: () => sdk.client.fetch<Settings>(path, {
      method: "POST", body: { options: draft, revision: settings.revision },
    }),
    onSuccess: result => {
      client.setQueryData(imageSettingsQuery.queryKey, result)
      toast.success("Image settings saved")
      close()
    },
  })
  return <Drawer open onOpenChange={open => { if (!open && !save.isPending) close() }}>
    <Drawer.Content>
      <Drawer.Header>
        <Drawer.Title>Image optimisation</Drawer.Title>
        <Drawer.Description>Applies to new images. Existing files stay unchanged.</Drawer.Description>
      </Drawer.Header>
      <Drawer.Body className="overflow-y-auto">
        <form id={id} className="sfm-stack" onSubmit={event => {
          event.preventDefault()
          if (settings.canManage && !invalidRange && !save.isPending) save.mutate()
        }}>
          {fields.map(([key, label, min, max]) => <div key={key}>
            <Label htmlFor={id + key}>{label}</Label>
            <Input id={id + key} type="number" required min={min} max={max} step={1}
              disabled={save.isPending} value={Number.isNaN(draft[key]) ? "" : draft[key]}
              onChange={event => setDraft({ ...draft, [key]: event.target.valueAsNumber })} />
            <Text size="xsmall" className="text-ui-fg-subtle">{min.toLocaleString()} – {max.toLocaleString()}</Text>
          </div>)}
          {invalidRange && <Text role="alert" size="small" className="text-ui-fg-error">
            Minimum quality cannot exceed initial quality.
          </Text>}
          <div>
            <Label htmlFor={id + "format"}>Preferred format</Label>
            <Select disabled={save.isPending} value={draft.format} onValueChange={format => {
              if (format === "webp" || format === "avif") setDraft({ ...draft, format })
            }}>
              <Select.Trigger id={id + "format"}><Select.Value /></Select.Trigger>
              <Select.Content>
                <Select.Item value="webp">WebP</Select.Item>
                <Select.Item value="avif">AVIF</Select.Item>
              </Select.Content>
            </Select>
          </div>
          {save.isError && <div role="alert">
            <Text size="small" className="text-ui-fg-error">{save.error.message}</Text>
            <Button type="button" size="small" variant="secondary" onClick={() => {
              close()
              void client.invalidateQueries({ queryKey: imageSettingsQuery.queryKey })
            }}>Discard changes and reload</Button>
          </div>}
        </form>
      </Drawer.Body>
      <Drawer.Footer className="flex-wrap gap-y-2">
        <Button type="button" size="small" variant="transparent" disabled={save.isPending}
          onClick={() => setDraft(imageDefaults)}>Restore defaults</Button>
        <Button type="button" size="small" variant="secondary" disabled={save.isPending} onClick={close}>Cancel</Button>
        <Button type="submit" form={id} size="small" disabled={invalidRange || save.isPending}
          isLoading={save.isPending}>Save settings</Button>
      </Drawer.Footer>
    </Drawer.Content>
  </Drawer>
}
