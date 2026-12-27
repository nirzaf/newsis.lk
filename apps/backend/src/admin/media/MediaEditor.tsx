import { useId, useRef, useState } from "react"
import { Button, Drawer, Input, Label, Select, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { useMutation } from "@tanstack/react-query"
import type { Asset } from "../../centre/types"
import type { Crop, MediaAsset } from "../../lib/centre-media-types"
import { artwork, endpoint, sdk } from "../centre/client"

type Action = "edit" | "copy" | "delete"
type Props = {
  asset: MediaAsset
  canEdit: boolean
  canDelete: boolean
  onSelect?: (asset: Asset) => void
  close: () => void
  refresh: (action: Action) => void
}

const crops = [
  { label: "Keep original", value: "none", ratio: 0 },
  { label: "Desktop hero", value: "desktop", ratio: 3 },
  { label: "Tablet hero", value: "tablet", ratio: 2.45 },
  { label: "Mobile hero", value: "mobile", ratio: 1.36 },
  { label: "Square", value: "square", ratio: 1 },
  { label: "Portrait", value: "portrait", ratio: 4 / 5 },
]

function cropAt(asset: MediaAsset, preset: string, zoom: number, x: number, y: number): Crop | undefined {
  const ratio = crops.find(c => c.value === preset)?.ratio
  if (!ratio || !asset.width || !asset.height) return
  const width = Math.max(1, Math.round(Math.min(asset.width, asset.height * ratio) / zoom))
  const height = Math.max(1, Math.round(Math.min(asset.height, asset.width / ratio) / zoom))
  const start = (size: number, cut: number, focal: number) =>
    Math.max(0, Math.min(size - cut, Math.round(size * focal / 100 - cut / 2)))
  return { width, height, left: start(asset.width, width, x), top: start(asset.height, height, y) }
}

function Slider({ label, value, change, min = 0, max = 100 }: {
  label: string; value: number; change: (value: number) => void; min?: number; max?: number
}) {
  const id = useId()
  return <div className="sfm-grow">
    <Label htmlFor={id}>{label} · {value}%</Label>
    <input type="range" id={id} className="sfm-slider" min={min} max={max} value={value}
      onChange={event => change(event.target.valueAsNumber)} />
  </div>
}

export default function MediaEditor({ asset, canEdit, canDelete, onSelect, close, refresh }: Props) {
  const id = useId()
  const video = useRef<HTMLVideoElement>(null)
  const [name, setName] = useState(asset.name)
  const [alt, setAlt] = useState(asset.alt)
  const [x, setX] = useState(asset.focalX ?? 50)
  const [y, setY] = useState(asset.focalY ?? 50)
  const [preset, setPreset] = useState("none")
  const [zoom, setZoom] = useState(100)
  const [posterTime, setPosterTime] = useState<number>()
  const [videoError, setVideoError] = useState(false)
  const prompt = usePrompt()
  const crop = cropAt(asset, preset, zoom / 100, x, y)
  const dirty = canEdit && (name !== asset.name || alt !== asset.alt || x !== asset.focalX || y !== asset.focalY ||
    posterTime !== undefined || !!crop)
  const invalid = !name.trim() || /[<>\u0000-\u001f\u007f]/.test(name + alt)
  const path = endpoint + "/media/" + encodeURIComponent(asset.id)
  const mutation = useMutation({
    retry: false,
    mutationFn: async (action: Action) => {
      if (action === "delete") {
        await sdk.client.fetch(path, { method: "DELETE", query: { revision: asset.revision } })
      } else {
        const label = crop && name === asset.name ? name.slice(0, 170) + " (crop)" : name
        await sdk.client.fetch(path, { method: "POST", body: {
          name: label, alt, focalX: x, focalY: y, revision: asset.revision, crop, posterTime,
        } })
      }
    },
    onSuccess: (_, action) => {
      toast.success(action === "delete" ? "Removed from library" : action === "copy" ? "Cropped copy added" : "Media updated")
      refresh(action)
    },
  })

  async function dismiss() {
    if (mutation.isPending) return
    if (!dirty || await prompt({
      title: "Discard media changes?", description: "Your unsaved edits will be lost.",
      confirmText: "Discard changes", cancelText: "Keep editing", variant: "danger",
    })) close()
  }

  async function remove() {
    if (await prompt({
      title: "Remove this file from the library?",
      description: "You won’t be able to select " + asset.name + " again. Existing file URLs remain available for revision history.",
      confirmText: "Remove file", cancelText: "Cancel", variant: "danger",
    })) mutation.mutate("delete")
  }

  return <Drawer open onOpenChange={open => { if (!open) void dismiss() }}>
    <Drawer.Content>
      <Drawer.Header>
        <Drawer.Title>Media details</Drawer.Title>
        <Drawer.Description>
          {asset.mime.split("/")[1].toUpperCase()}
          {asset.width && asset.height ? " · " + asset.width + " × " + asset.height : ""}
          {asset.bytes ? " · " + Math.ceil(asset.bytes / 1024).toLocaleString() + " KiB" : ""}
        </Drawer.Description>
      </Drawer.Header>
      <Drawer.Body className="overflow-y-auto">
        <div className="sfm-stack">
          {asset.source !== "upload" && <Text size="small" className="text-ui-fg-subtle">
            {asset.source === "product" ? "Product photo" : "Website artwork"} · Read-only. You can reuse this file in a banner or section without changing the original.
          </Text>}
          {asset.duration ? <>
            <video className="sfm-playback rounded-lg bg-ui-bg-subtle" ref={video} src={artwork(asset.url)} aria-label={asset.name}
              poster={artwork(asset.poster)} controls muted playsInline preload="metadata" onError={() => setVideoError(true)} />
            {videoError ? <Text role="alert" className="text-ui-fg-error" size="small">
              This browser cannot play the video. Check its codec or upload another version.
            </Text> : canEdit && <div className="sfm-row">
              <Button type="button" size="small" variant="secondary" disabled={mutation.isPending} onClick={() => {
                const player = video.current
                if (!player) return
                player.pause()
                setPosterTime(Math.min(player.currentTime, Math.max(0, asset.duration! - 0.1)))
              }}>Use current frame as poster</Button>
              {posterTime !== undefined && <>
                <Text size="small" aria-live="polite">{posterTime.toFixed(2)} s</Text>
                <Button type="button" size="small" variant="transparent" onClick={() => setPosterTime(undefined)}>Undo</Button>
              </>}
            </div>}
          </> : <>
            <div className="rounded-lg bg-ui-bg-subtle">
              <button type="button" className="sfm-frame overflow-hidden" aria-label="Set focal point on image"
                disabled={!canEdit || mutation.isPending}
                onClick={event => {
                  const rect = event.currentTarget.getBoundingClientRect()
                  setX(event.detail ? Math.round(100 * (event.clientX - rect.left) / rect.width) : 50)
                  setY(event.detail ? Math.round(100 * (event.clientY - rect.top) / rect.height) : 50)
                }}>
                <img src={artwork(asset.url)} alt={asset.alt} draggable={false} />
                {crop && asset.width && asset.height && <span className="sfm-crop" style={{
                  left: crop.left / asset.width * 100 + "%", top: crop.top / asset.height * 100 + "%",
                  width: crop.width / asset.width * 100 + "%", height: crop.height / asset.height * 100 + "%",
                }} />}
                {canEdit && <span className="sfm-point" style={{ left: x + "%", top: y + "%" }} />}
              </button>
            </div>
            {canEdit && <fieldset disabled={mutation.isPending} className="sfm-stack">
              <Text size="small" className="text-ui-fg-subtle">Click the image or adjust the sliders to set the focal point.</Text>
              <div className="sfm-row">
                <Slider label="Horizontal" value={x} change={setX} />
                <Slider label="Vertical" value={y} change={setY} />
              </div>
              <div className="sfm-row">
                <Label htmlFor={id + "-crop"}>Crop</Label>
                <div className="sfm-grow">
                  <Select value={preset} onValueChange={setPreset} disabled={mutation.isPending}>
                    <Select.Trigger id={id + "-crop"}><Select.Value /></Select.Trigger>
                    <Select.Content>{crops.map(choice =>
                      <Select.Item key={choice.value} value={choice.value}>{choice.label}</Select.Item>)}</Select.Content>
                  </Select>
                </div>
                {crop && <Text size="small">{crop.width} × {crop.height}</Text>}
              </div>
              {crop && <Slider label="Zoom" min={100} max={300} value={zoom} change={setZoom} />}
            </fieldset>}
          </>}
          <div>
            <Label htmlFor={id + "-name"}>Name</Label>
            <Input id={id + "-name"} className="mt-1" readOnly={!canEdit} disabled={mutation.isPending}
              value={name} maxLength={180} onChange={event => setName(event.target.value)} />
          </div>
          <div>
            <Label htmlFor={id + "-alt"}>Alternative text</Label>
            <Textarea id={id + "-alt"} className="mt-1" maxLength={220} readOnly={!canEdit} disabled={mutation.isPending}
              placeholder="Describe what matters in this artwork" value={alt} onChange={event => setAlt(event.target.value)} />
          </div>
          {canEdit && invalid && <Text size="small" role="alert" className="text-ui-fg-error">Enter a name and use plain text without angle brackets.</Text>}
          <div>
            <Text weight="plus" size="small">Used in</Text>
            {asset.usage.length ? <ul>{asset.usage.map((use, index) => <li key={index}>
              <Text size="small" className="text-ui-fg-subtle break-words">{use.state} · {use.section} · {use.name}</Text>
            </li>)}</ul> : <Text size="small" className="text-ui-fg-subtle">No published, scheduled or draft references.</Text>}
          </div>
          {canEdit && <Text size="small" className="text-ui-fg-subtle">
            {crop ? "This saves a separate copy. The original stays in the library." :
              "These defaults apply the next time you select the file. Existing placements stay unchanged."}
          </Text>}
          {mutation.isError && <Text size="small" className="text-ui-fg-error" role="alert">{mutation.error.message}</Text>}
        </div>
      </Drawer.Body>
      <Drawer.Footer className="flex-wrap gap-y-2">
        {canDelete && <Button type="button" size="small" variant="danger" className="mr-auto"
          disabled={mutation.isPending || !!asset.usage.length || dirty} onClick={() => void remove()}>Remove file</Button>}
        <Button type="button" size="small" variant="secondary" onClick={() => void dismiss()} disabled={mutation.isPending}>Close</Button>
        {onSelect && !dirty && <Button type="button" size="small" onClick={() => onSelect(asset)}>Select file</Button>}
        {canEdit && (dirty || !onSelect) && <Button type="button" size="small"
          disabled={mutation.isPending || !dirty || invalid} isLoading={mutation.isPending && mutation.variables !== "delete"}
          onClick={() => mutation.mutate(crop ? "copy" : "edit")}>{crop ? "Save cropped copy" : "Save changes"}</Button>}
      </Drawer.Footer>
    </Drawer.Content>
  </Drawer>
}
