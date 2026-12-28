import { randomUUID } from "node:crypto"
import { extname } from "node:path"
import { finished } from "node:stream/promises"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse, MiddlewareRoute } from "@medusajs/framework/http"
import type { IFileModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { invalid, optimizeImage } from "./centre-media-processing"
import { getImageOptions } from "./image-settings"
import { withImageSlot } from "./image-slots"

type Upload = { originalname: string; mimetype: string; buffer: Buffer }

// Core Multer uses memoryStorage without limits. Enforce the proxy ceiling even
// on direct calls, before parsing. Browser FormData includes Content-Length.
let parsing = 0
function boundMultipart(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  if (!req.is("multipart/form-data")) return next()
  const length = Number(req.headers["content-length"])
  if (!Number.isSafeInteger(length) || length <= 0) {
    res.status(411).json({ message: "Send uploads with a Content-Length header." })
    return
  }
  if (length > 30 * 1024 * 1024) {
    res.status(413).json({ message: "Split the upload into requests of at most 30 MiB." })
    return
  }
  if (parsing >= 4) {
    res.status(429).json({ message: "Uploads are busy. Retry shortly." })
    return
  }
  parsing++
  res.once("close", () => { parsing-- })
  next()
}

// A supported image cannot bypass validation by changing both multipart labels.
function isImage({ originalname, mimetype, buffer }: Upload) {
  return mimetype.startsWith("image/") || /\.(?:jpe?g|png|webp|avif)$/i.test(originalname) ||
    buffer.toString("hex", 0, 3) === "ffd8ff" || buffer.toString("hex", 0, 8) === "89504e470d0a1a0a" ||
    (buffer.toString("latin1", 0, 4) === "RIFF" && buffer.toString("latin1", 8, 12) === "WEBP") ||
    /^ftypavi[fs]/.test(buffer.toString("latin1", 4, 12))
}

// createFiles(array) uses Promise.all and loses successful keys on rejection.
// Local streams expose the key before the first write, including partial writes.
async function saveBatch(provider: IFileModuleService, files: Upload[], res: MedusaResponse) {
  const keys: string[] = []
  const saved: { id: string; url: string }[] = []
  try {
    for (const file of files) {
      if (res.destroyed) throw new Error("Upload disconnected")
      const stream = await provider.getUploadStream({
        access: "public", filename: randomUUID() + extname(file.originalname), mimeType: file.mimetype,
      })
      keys.push(stream.fileKey)
      stream.writeStream.end(file.buffer)
      const result = await stream.promise
      saved.push({ id: result.key, url: result.url })
    }
    if (res.destroyed) throw new Error("Upload disconnected")
    res.status(200).json({ files: saved })
    await finished(res, { cleanup: true })
  } catch (error) {
    if (keys.length) await provider.deleteFiles(keys)
    throw error
  }
}

async function nativeImages(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const files = (req as MedusaRequest & { files?: Upload[] }).files
  if (!files?.some(isImage)) return next()
  if (files.length > 10 || files.reduce((sum, file) => sum + file.buffer.length, 0) > 25_000_000) {
    invalid("Send up to 10 files and 25 MB per image batch.")
  }
  await withImageSlot(async () => {
    const options = await getImageOptions(req.scope)
    for (const file of files) {
      if (!isImage(file)) continue
      const image = await optimizeImage(file.buffer, file.originalname, file.mimetype, options, false)
      if (image.main.length > options.maxOutputBytes) invalid("Image exceeds the configured output limit.")
      file.buffer = image.main
      file.mimetype = image.mime
      file.originalname = "image." + image.mime.split("/")[1]
    }
    await saveBatch(req.scope.resolve(Modules.FILE), files, res)
  })
}

// In 2.25.1 regex matchers precede static matchers. Equal static matchers
// preserve source order: core file.create, Multer, query validation, then us.
export const nativeImageUploadRoutes: MiddlewareRoute[] = [
  { matcher: /^\/admin\/uploads\/?$/i, methods: ["POST"], middlewares: [boundMultipart] },
  { matcher: "/admin/uploads", methods: ["POST"], middlewares: [nativeImages] },
]
