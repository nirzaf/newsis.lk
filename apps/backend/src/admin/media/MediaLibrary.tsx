import { useRef, useState } from "react"
import { CloudArrowUp, Photo } from "@medusajs/icons"
import { Badge, Button, Input, Select, Text, toast } from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { Asset } from "../../centre/types"
import { acceptsFile, mediaLimits, mediaTypes, type MediaAsset, type MediaPage } from "../../lib/centre-media-types"
import { artwork, endpoint, sdk, useDelayed } from "../centre/client"
import MediaEditor from "./MediaEditor"
import "./media.css"

const path = endpoint + "/media"
const key = ["storefront-media"]
const pageSize = 18
type Props = { canEdit: boolean; onSelect?: (asset: Asset) => void }

function validate(file: File) {
  if (!acceptsFile(file.name, file.type)) return "Choose a supported file with a matching extension."
  if (file.name.length > 180 || /[<>\\/]/.test(file.name)) return "Rename the file using up to 180 plain characters."
  if (!file.size) return "This file is empty."
  const video = file.type.startsWith("video/")
  if (file.size > (video ? mediaLimits.video : mediaLimits.image)) return video ? "Video exceeds 20 MiB." : "Image exceeds 10 MiB."
}

export function MediaUploader({ onUploaded }: { onUploaded: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0, name: "" })
  const [problems, setProblems] = useState<string[]>([])
  const client = useQueryClient()
  const upload = useMutation({
    retry: false,
    mutationFn: async (files: File[]) => {
      const errors: string[] = []
      setProblems([])
      for (const [index, file] of files.entries()) {
        setProgress({ done: index, total: files.length, name: file.name })
        const problem = validate(file)
        if (problem) {
          errors.push(file.name + " — " + problem)
          continue
        }
        try {
          await sdk.client.fetch<{ asset: MediaAsset }>(path, {
            method: "POST", query: { name: file.name }, headers: { "content-type": file.type }, body: file,
          })
        } catch (error) {
          errors.push(file.name + " — " + (error instanceof Error ? error.message : "Upload failed. Try again."))
        }
      }
      setProblems(errors)
      return files.length - errors.length
    },
    onSuccess: async count => {
      if (!count) return
      onUploaded()
      await client.invalidateQueries({ queryKey: key })
      toast.success(count === 1 ? "File added to the library" : count + " files added to the library")
    },
  })

  function start(files: FileList | null) {
    if (!files?.length || upload.isPending) return
    if (files.length > 20) return setProblems(["Choose up to 20 files at a time."])
    upload.mutate(Array.from(files))
  }
  return <div>
    <div className={"sfm-drop rounded-lg border border-dashed px-4 py-4 " +
      (dragging ? "bg-ui-bg-highlight border-ui-border-interactive" : "bg-ui-bg-subtle border-ui-border-strong")}
      onDragOver={event => { event.preventDefault(); setDragging(!upload.isPending) }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false) }}
      onDrop={event => { event.preventDefault(); setDragging(false); start(event.dataTransfer.files) }}>
      <input ref={input} type="file" hidden multiple accept={Object.keys(mediaTypes).join(",")}
        aria-label="Upload media files" disabled={upload.isPending}
        onChange={event => { start(event.target.files); event.target.value = "" }} />
      <CloudArrowUp className="text-ui-fg-subtle" aria-hidden="true" />
      <div className="sfm-grow" aria-live="polite" aria-atomic="true">
        {upload.isPending ? <>
          <Text size="small" weight="plus" className="break-all">
            Uploading {progress.done + 1} of {progress.total} · {progress.name}
          </Text>
          <progress aria-label="Files processed" value={progress.done || undefined} max={progress.total || 1} />
        </> : <>
          <Text size="small" weight="plus">Drop images or videos here</Text>
          <Text size="xsmall" className="text-ui-fg-subtle">
            JPEG, PNG, WebP or AVIF up to 10 MiB · MP4 or WebM up to 20 MiB and 2 minutes
          </Text>
        </>}
      </div>
      <Button type="button" variant="secondary" size="small" disabled={upload.isPending}
        isLoading={upload.isPending} onClick={() => input.current?.click()}>Choose files</Button>
    </div>
    {problems.length > 0 && <div role="alert" className="mt-2 text-ui-fg-error break-words">
      {problems.map((problem, index) => <Text key={index} size="small">{problem}</Text>)}
    </div>}
  </div>
}

export default function MediaLibrary({ canEdit, onSelect }: Props) {
  const [query, setQuery] = useState("")
  const [source, setSource] = useState("all")
  const [kind, setKind] = useState("all")
  const [page, setPage] = useState(0)
  const [editing, setEditing] = useState<MediaAsset>()
  const client = useQueryClient()
  const q = useDelayed(query.trim(), 250)
  const offset = page * pageSize
  const library = useQuery({
    queryKey: [...key, q, kind, source, page],
    queryFn: ({ signal }) => sdk.client.fetch<MediaPage>(path, {
      signal, query: { q, kind, source, offset, limit: pageSize },
    }),
    retry: false,
  })
  const count = library.data?.count ?? 0
  const assets = library.data?.assets ?? []

  function reset() {
    setPage(0)
    setQuery("")
    setKind("all")
    setSource("all")
  }
  function refresh(action: "edit" | "copy" | "delete") {
    setEditing(undefined)
    if (action === "copy") reset()
    if (action === "delete" && page && assets.length === 1) setPage(page - 1)
    void client.invalidateQueries({ queryKey: key })
  }

  return <section aria-label="Media library" className="sfm-stack">
    {canEdit && <MediaUploader onUploaded={reset} />}
    <Text size="small" className="text-ui-fg-subtle">
      Hero artwork works best at 1920 × 640 on desktop and 1088 × 800 on mobile. Keep important details near the focal point.
    </Text>
    <div className="sfm-row">
      <div className="sfm-grow">
        <Input type="search" aria-label="Search media" placeholder="Search names and alternative text"
          value={query} maxLength={180} onChange={e => { setQuery(e.target.value); setPage(0) }} />
      </div>
      <div className="sfm-filter">
        <Select value={kind} onValueChange={value => { setKind(value); setPage(0) }}>
          <Select.Trigger aria-label="Media type"><Select.Value /></Select.Trigger>
          <Select.Content>
            <Select.Item value="all">All media</Select.Item>
            <Select.Item value="image">Images</Select.Item>
            <Select.Item value="video">Videos</Select.Item>
          </Select.Content>
        </Select>
      </div>
      <div className="sfm-filter">
        <Select value={source} onValueChange={value => { setSource(value); setPage(0) }}>
          <Select.Trigger aria-label="Media source"><Select.Value /></Select.Trigger>
          <Select.Content>
            <Select.Item value="all">All sources</Select.Item>
            <Select.Item value="storefront">Website</Select.Item>
            <Select.Item value="product">Products</Select.Item>
            <Select.Item value="upload">Uploads</Select.Item>
          </Select.Content>
        </Select>
      </div>
      {library.data && <Text size="small" className="text-ui-fg-subtle" aria-live="polite">
        {count === 1 ? "1 file" : count + " files"}
      </Text>}
    </div>
    {library.isLoading ? <div className="sfm-grid" role="status" aria-label="Loading media">
      {[0,1,2].map(n => <div key={n} className="sfm-preview rounded-lg bg-ui-bg-subtle motion-safe:animate-pulse" />)}
    </div> : library.isError ? <div className="sfm-row" role="alert">
      <Text size="small">Could not load the library. Check your connection and access.</Text>
      <Button type="button" variant="secondary" size="small" onClick={() => void library.refetch()}>Try again</Button>
    </div> : !assets.length ? <div className="sfm-empty text-ui-fg-subtle py-6" role="status">
      <Photo aria-hidden="true" />
      {q || kind !== "all" || source !== "all" || page ? <>
        <Text size="small">No files match these filters.</Text>
        <Button type="button" variant="secondary" size="small" onClick={reset}>Show all media</Button>
      </> : <Text size="small">{canEdit ? "Upload your first file to reuse it across the storefront." : "The media library is empty."}</Text>}
    </div> : <ul className="sfm-grid">
      {assets.map(asset => <li key={asset.id} className="min-w-0">
        <button type="button" className="sfm-tile rounded-lg text-left" aria-label={"View details for " + asset.name}
          onClick={() => setEditing(asset)}>
          <div className="sfm-preview rounded-lg bg-ui-bg-subtle">
            <img loading="lazy" alt="" src={artwork(asset.thumbnail ?? asset.poster ?? asset.url)}
              style={{ objectFit: asset.source === "product" ? "contain" : "cover", objectPosition: asset.focalX + "% " + asset.focalY + "%" }} />
            {asset.duration && <Badge size="2xsmall" className="absolute bottom-2 right-2">{Math.ceil(asset.duration)}s</Badge>}
          </div>
          <Text size="small" weight="plus" className="truncate mt-2" title={asset.name}>{asset.name}</Text>
          <Text size="xsmall" className="text-ui-fg-subtle">
            {{ storefront: "Website", product: "Product", upload: "Upload" }[asset.source]} · {asset.mime.split("/")[1].toUpperCase()}
            {asset.width && asset.height ? " · " + asset.width + " × " + asset.height : ""}
            {asset.usage.length ? " · In use" : asset.source === "upload" ? " · Unused" : ""}
          </Text>
        </button>
        {onSelect && <div className="sfm-row mt-2">
          <Button type="button" size="small" variant="secondary" aria-label={"Select " + asset.name}
            onClick={() => onSelect(asset)}>Select {asset.duration ? "video" : "image"}</Button>
          {asset.poster && <Button type="button" size="small" variant="transparent"
            onClick={() => onSelect({ id: asset.id, name: asset.name, url: asset.poster!, mime: asset.source === "storefront" ? "image/jpeg" : "image/webp",
              alt: asset.alt, thumbnail: asset.thumbnail })}>Use poster</Button>}
        </div>}
      </li>)}
    </ul>}
    {count > pageSize && <div className="sfm-row justify-end">
      <Text size="small" className="text-ui-fg-subtle">{offset + 1}–{offset + assets.length} of {count}</Text>
      <Button type="button" size="small" variant="secondary" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
      <Button type="button" size="small" variant="secondary" disabled={offset + pageSize >= count} onClick={() => setPage(page + 1)}>Next</Button>
    </div>}
    {editing && <MediaEditor key={editing.id} asset={editing} canEdit={canEdit && editing.source === "upload"}
      canDelete={canEdit && editing.source === "upload" && !!library.data?.canDelete && !onSelect} onSelect={onSelect}
      close={() => setEditing(undefined)} refresh={refresh} />}
  </section>
}
