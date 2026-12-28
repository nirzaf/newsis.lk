import { getImageOptions } from "./image-settings"
import { withImageSlot } from "./image-slots"
import { createHash, randomUUID } from "node:crypto"
import type { FileDTO, IFileModuleService, MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { productImages, sharedAssets } from "./centre-shared-media"
import type { Document } from "../centre/types"
import type CentreMediaService from "../modules/centre-media/service"
import { effective } from "../centre/schedule"
import { authorize, readVersion, writeLock } from "./centre"
import type { MediaEditBody, MediaListQuery } from "./centre-media"
import type { MediaAsset, Usage } from "./centre-media-types"
import { cropImage, invalid, posterAt, prepareUpload, type PreparedMedia } from "./centre-media-processing"

type Row = Awaited<ReturnType<CentreMediaService["retrieveCentreAsset"]>>
type Files = {
  main: FileDTO
  thumbnail: FileDTO
  mobile?: FileDTO
  poster?: FileDTO
  previous?: FileDTO[]
  digest?: string
}
type References = Map<string, Usage[]>
type Sources = { live: Document; draft: Document; scheduled?: Document | null }

const library = (scope: MedusaContainer) => scope.resolve<CentreMediaService>("centreMedia")

// Keep every reference, including disabled and archived records. Scheduled
// content may outlive later edits to a draft.
function* mediaLinks(document: Document) {
  for (const section of ["heroes", "offers", "announcements", "themes", "sections"] as const) {
    for (const item of document[section]) {
      const links = new Set<string>()
      for (const [field, value] of Object.entries(item)) {
        if (!["image", "mobileImage", "video", "mobileVideo", "poster", "fallback", "images", "logo", "mobileLogo", "favicon"].includes(field)) continue
        for (const path of Array.isArray(value) ? value : [value]) {
          if (typeof path === "string" && path) links.add(path)
        }
      }
      if (links.size) yield { section, name: item.name, links }
    }
  }
}

export function indexUsage(sources: Sources): References {
  const refs: References = new Map()
  const documents = [["Published", sources.live], ["Scheduled", sources.scheduled], ["Draft", sources.draft]] as const
  for (const [state, document] of documents) {
    if (!document) continue
    for (const { section, name, links } of mediaLinks(document)) {
      const usage = { state, section, name }
      for (const path of links) {
        const key = path.split("/static/").pop()!
        if (!refs.has(key)) refs.set(key, [])
        refs.get(key)!.push(usage)
      }
    }
  }
  return refs
}

async function references(scope: MedusaContainer) {
  return indexUsage(effective(await readVersion(scope), Date.now()))
}

function variants(files: Files) {
  return [files.main, files.mobile, files.poster, files.thumbnail, ...files.previous ?? []]
    .filter((file): file is FileDTO => Boolean(file))
}

// A generated key embeds its library ID so publication can use a bounded
// primary-key lookup. Check the exact provider URLs too, never just the prefix.
export async function assertMedia(scope: MedusaContainer, document: Document) {
  const required = new Set<string>()
  const ids = new Set<string>()
  const products = new Set<string>()
  for (const { links } of mediaLinks(document)) {
    for (const path of links) {
      // Bundled paths have already passed the document schema.
      if (!path.includes("/static/")) continue
      const id = path.match(/-newsis-centre-(sfa_[a-f0-9]{32})-/)?.[1]
      if (!id) {
        products.add(path)
        continue
      }
      ids.add(id)
      required.add(path)
    }
  }
  if (products.size) {
    const available = await productImages(scope)
    for (const url of products) {
      if (!available.has(url)) invalid("Choose a published product image or upload a file to the Media Library.")
    }
  }
  if (!ids.size) return
  const rows = await library(scope).listCentreAssets({ id: [...ids] }, { select: ["files"], take: ids.size })
  for (const row of rows) {
    for (const file of variants(row.files as Files)) {
      required.delete(file.url)
      required.delete("/static/" + file.id)
    }
  }
  if (required.size) invalid("A file is missing from the Media Library. Select a replacement before continuing.")
}

function present(row: Row, refs: References): MediaAsset {
  const files = row.files as Files
  const order = { Published: 0, Scheduled: 1, Draft: 2 }
  const usage = [...new Set(variants(files).flatMap(file => refs.get(file.id) ?? []))]
    .sort((a, b) => order[a.state] - order[b.state])
  return {
    source: "upload", id: row.id, name: row.name, alt: row.alt, mime: row.mime, revision: row.revision,
    width: row.width, height: row.height, bytes: row.bytes, duration: row.duration ?? undefined,
    focalX: row.focal_x, focalY: row.focal_y, url: files.main.url, thumbnail: files.thumbnail.url,
    mobile: files.mobile?.url, poster: files.poster?.url, usage,
  }
}

export async function listMedia(scope: MedusaContainer, filters: MediaListQuery) {
  const { q, kind, source, offset, limit } = filters
  const term = { $ilike: "%" + q.replace(/[\\%_]/g, "\\$&") + "%" }
  const [[rows, count], refs, shared] = await Promise.all([
    source === "all" || source === "upload" ? library(scope).listAndCountCentreAssets({
      ...(q && { $or: [{ name: term }, { alt: term }] }),
      ...(kind !== "all" && { mime: { $like: kind + "/%" } }),
    }, { take: limit, skip: offset, order: { created_at: "DESC", id: "DESC" } }) : [[], 0] as const,
    references(scope),
    sharedAssets(scope, filters),
  ])
  const assets = rows.map(row => present(row, refs))
  const start = Math.max(0, offset - count)
  for (const asset of shared.slice(start, start + limit - assets.length)) {
    asset.usage = refs.get(asset.url.split("/static/").pop()!) ?? []
    assets.push(asset)
  }
  return { assets, count: count + shared.length }
}

type Save = (data: Buffer, mime?: string) => Promise<FileDTO>

// Upload sequentially to retain every key for cleanup, even if a later variant fails.
async function withFiles<T>(provider: IFileModuleService, id: string, work: (save: Save) => Promise<T>) {
  const created: string[] = []
  try {
    return await work(async (data, mime = "image/webp") => {
      const file = await provider.createFiles({
        access: "public", filename: "newsis-centre-" + id + "-" + randomUUID() + "." + mime.split("/")[1],
        mimeType: mime, content: data.toString("base64"),
      })
      created.push(file.id)
      return file
    })
  } catch (error) {
    if (created.length) await provider.deleteFiles(created)
    throw error
  }
}

type Details = Pick<MediaEditBody, "name" | "alt" | "focalX" | "focalY">
function fields(actor: string, details: Details) {
  return { name: details.name, alt: details.alt, focal_x: details.focalX, focal_y: details.focalY, updated_by: actor }
}

async function store(scope: MedusaContainer, actor: string, details: Details, media: PreparedMedia,
  id = "sfa_" + randomUUID().replaceAll("-", ""), digest?: string) {
  const row = await withFiles(scope.resolve(Modules.FILE), id, async save => {
    const variantMime = media.mime.startsWith("image/") ? media.mime : "image/webp"
    const main = await save(media.main, media.mime)
    const mobile = media.mobile ? await save(media.mobile, variantMime) : undefined
    const poster = media.poster ? await save(media.poster) : undefined
    const thumbnail = media.thumbnail && media.thumbnail !== media.poster ? await save(media.thumbnail, variantMime) : poster ?? main
    const files: Files = { main, mobile, poster, thumbnail, digest }
    return library(scope).createCentreAssets({
      id, ...fields(actor, details), created_by: actor, mime: media.mime, bytes: media.main.length,
      width: media.width, height: media.height, duration: media.duration ?? null, files,
    })
  })
  return present(row, new Map())
}

type MediaCommand = { actor: string } & (
  | { action: "upload"; directory: string; name: string; mime: string; requestId?: string; digest: string }
  | { action: "edit"; id: string; details: MediaEditBody }
  | { action: "delete"; id: string; revision: number }
)

export async function changeMedia(scope: MedusaContainer, input: MediaCommand): Promise<MediaAsset | null> {
  const { actor } = input
  if (input.action === "upload") {
    await authorize(scope, actor, "edit")
    const upload = async (key?: string) => {
      if (key) {
        const [prior] = await library(scope).listCentreAssets({ id: [key] })
        if (prior) {
          if (prior.created_by !== actor || (prior.files as Files).digest !== input.digest) {
            throw new MedusaError(MedusaError.Types.CONFLICT, "This upload ID was already used for a different file.")
          }
          return present(prior, await references(scope))
        }
      }
      const options = await getImageOptions(scope)
      const prepared = await prepareUpload(input.directory, input.name, input.mime, options)
      return store(scope, actor, { name: input.name, alt: "", focalX: 50, focalY: 50 }, prepared, key, input.digest)
    }
    // Preserve old clients without a request key. A lost response from a new
    // client reuses its asset across API processes without re-encoding.
    if (!input.requestId) return upload()
    const key = "sfa_" + createHash("sha256").update(JSON.stringify([actor, input.requestId])).digest("hex").slice(0, 32)
    return scope.resolve(Modules.LOCKING).execute("centre-media-" + key, () => upload(key), { timeout: 5, expire: 100 })
  }
  const service = library(scope)
  const { id } = input
  if (!/^sfa_[a-f0-9]{32}$/.test(id)) invalid("Shared media is read-only. Manage the original at its source.")
  const assetLock = "centre-media-" + id
  const locks = input.action === "delete" ? [writeLock, assetLock] : assetLock
  return scope.resolve(Modules.LOCKING).execute(locks, async () => {
    await authorize(scope, actor, input.action === "delete" ? "publish" : "edit")
    const row = await service.retrieveCentreAsset(id)
    if (row.revision !== (input.action === "delete" ? input.revision : input.details.revision)) {
      throw new MedusaError(MedusaError.Types.CONFLICT, "This file has changed. Refresh the library and try again.")
    }
    const refs = await references(scope)
    if (input.action === "delete") {
      if (present(row, refs).usage.length) {
        throw new MedusaError(MedusaError.Types.CONFLICT, "Remove this file from published, scheduled and draft content first.")
      }
      // Retain the bytes for old snapshots. New publications must pass assertMedia.
      await service.updateCentreAssets({ id, updated_by: actor, revision: row.revision + 1 })
      await service.softDeleteCentreAssets(id)
      return null
    }
    const details = input.details
    const files = row.files as Files
    const provider = scope.resolve(Modules.FILE)
    if (details.crop) {
      if (row.mime !== "image/webp" && row.mime !== "image/avif") invalid("Only images can be cropped.")
      const crop = details.crop
      const mime = row.mime
      const prepared = await withImageSlot(async () =>
        cropImage(await provider.getAsBuffer(files.main.id), crop, await getImageOptions(scope), mime))
      const { left, top, width, height } = details.crop
      const project = (percent: number, size: number, start: number, length: number) =>
        Math.max(0, Math.min(100, Math.round((percent * size - start * 100) / length)))
      return store(scope, actor, {
        ...details, focalX: project(details.focalX, row.width, left, width),
        focalY: project(details.focalY, row.height, top, height),
      }, prepared)
    }
    const updated = await withFiles(provider, id, async save => {
      let replacement: Files | undefined
      if (details.posterTime !== undefined) {
        if ((row.mime !== "video/mp4" && row.mime !== "video/webm") || !row.duration || details.posterTime >= row.duration) {
          invalid("Choose a frame within the video.")
        }
        const mime = row.mime
        const seconds = details.posterTime
        const frame = await withImageSlot(async () =>
          posterAt(await provider.getAsBuffer(files.main.id), mime, seconds, await getImageOptions(scope)))
        const poster = await save(frame.main)
        const previous = [...files.previous ?? [], files.thumbnail]
        if (files.poster && files.poster.id !== files.thumbnail.id) previous.push(files.poster)
        replacement = { digest: files.digest, main: files.main, poster, thumbnail: frame.thumbnail ? await save(frame.thumbnail) : poster, previous }
      }
      return service.updateCentreAssets({
        id, ...fields(actor, details), revision: row.revision + 1, ...(replacement && { files: replacement }),
      })
    })
    return present(updated, refs)
  }, { timeout: 5, expire: 60 })
}

const mediaStep = createStep("newsis-centre-media-change", async (input: MediaCommand, { container }) =>
  new StepResponse(await changeMedia(container, input)))

export const mediaWorkflow = createWorkflow("newsis-centre-media", function (input: MediaCommand) {
  return new WorkflowResponse(mediaStep(input))
})
