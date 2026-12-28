import { acceptsFile, mediaLimits, type MediaAsset } from "../../lib/centre-media-types"

export function sizeLabel(bytes: number, compact = false) {
  if (bytes < 1000) return bytes + " B"
  const mb = bytes >= 1000000
  const value = bytes / (mb ? 1000000 : 1000)
  return (compact ? Number(value.toFixed(mb ? 2 : 1)) : value) + (mb ? " MB" : " KB")
}

export function savedSummary(original: number, asset: MediaAsset) {
  const { width, height, bytes } = asset
  const dimensions = width && height ? " · " + width + " × " + height : ""
  if (!bytes || !asset.mime.startsWith("image/")) return "Saved successfully" + dimensions
  const reduction = Math.min(99, Math.round(100 * (original - bytes) / original))
  const saving = reduction > 0 ? " (" + reduction + "% smaller)" : ""
  const before = original === bytes ? "" : sizeLabel(original, true) + " → "
  return "Saved successfully · " + before + sizeLabel(bytes, true) + saving + dimensions
}

function validate(file: File, maxInputBytes: number) {
  if (!acceptsFile(file.name, file.type)) return "Choose a supported file with a matching extension."
  if (file.name.length > 180 || /[<>\\/\u0000-\u001f\u007f]/.test(file.name)) return "Rename the file using up to 180 plain characters."
  if (!file.size) return "This file is empty."
  if (file.type.startsWith("video/")) {
    if (file.size > mediaLimits.video) return "Video exceeds 20 MiB."
  } else if (file.size > maxInputBytes) return "Image exceeds " + sizeLabel(maxInputBytes) + "."
}

export type Upload = { file: File; requestId: string }
export type Result = { status: "pending" | "active" } | { status: "failed"; error: string } | { status: "saved"; asset: MediaAsset }
export type Row = Upload & Result

export async function uploadBatch(
  items: Upload[], maxInputBytes: number,
  send: (item: Upload) => Promise<MediaAsset>,
  update: (id: string, result: Result) => void,
) {
  let saved = 0
  for (const item of items) {
    const problem = validate(item.file, maxInputBytes)
    if (problem) {
      update(item.requestId, { status: "failed", error: problem })
      continue
    }
    update(item.requestId, { status: "active" })
    try {
      const asset = await send(item)
      update(item.requestId, { status: "saved", asset })
      saved++
    } catch (error) {
      update(item.requestId, { status: "failed", error: error instanceof Error ? error.message : "Upload failed. Try again." })
    }
  }
  return saved
}
