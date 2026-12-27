import { useState } from "react"
import { Button, FocusModal, IconButton, Text } from "@medusajs/ui"
import { Photo, XMark } from "@medusajs/icons"
import type { Asset } from "../../centre/types"
import MediaLibrary from "../media/MediaLibrary"
import { artwork } from "./client"
import { Hint } from "./fields"

export function Media({ label, value, change, video = false }: {
  label: string; value?: string; change: (url: string | undefined, asset?: Asset) => void; video?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState("")
  const url = artwork(value)
  return <div className="nc-media">
    {url ? video ? <video src={url} controls muted preload="metadata" aria-label={label} />
      : <img src={url} alt="" loading="lazy" /> : <Photo />}
    <div>
      <Text size="small" weight="plus">{label}</Text>
      <div className="nc-row">
        <Button type="button" size="small" variant="secondary" aria-label={`${value ? "Replace" : "Choose"} ${label}`}
          onClick={() => { setError(""); setOpen(true) }}>{value ? "Replace" : video ? "Choose video" : "Choose image"}</Button>
        {value && <IconButton variant="transparent" size="small" type="button" aria-label={"Remove " + label}
          onClick={() => change(undefined)}><XMark /></IconButton>}
      </div>
    </div>
    {open && <FocusModal open onOpenChange={setOpen}>
      <FocusModal.Content className="nc-root">
        <FocusModal.Header>
          <FocusModal.Title>{label}</FocusModal.Title>
        </FocusModal.Header>
        <FocusModal.Body className="overflow-auto">
          <div className="nc-stack nc-pad">
            <FocusModal.Description>Upload or select {video ? "a video" : "an image"} from the media library.</FocusModal.Description>
            {error && <div role="alert"><Hint error>{error}</Hint></div>}
            <MediaLibrary canEdit onSelect={asset => {
              if (!asset.mime.startsWith(video ? "video/" : "image/")) {
                setError(video ? "Select an MP4 or WebM video." : "Select an image for this field.")
                return
              }
              change(asset.url, asset)
              setOpen(false)
            }} />
          </div>
        </FocusModal.Body>
      </FocusModal.Content>
    </FocusModal>}
  </div>
}
