import { execFile } from "node:child_process"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { MedusaError } from "@medusajs/framework/utils"
import sharp from "sharp"
import { acceptsFile, mediaLimits, type Crop, type MediaType } from "./centre-media-types"

const execute = promisify(execFile)
const imageOptions = { limitInputPixels: 24_000_000, failOn: "warning" as const }
const format = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp", "image/avif": "heif" }
type ImageType = keyof typeof format
type VideoType = "video/mp4" | "video/webm"
type Picture = { main: Buffer; mobile?: Buffer; thumbnail?: Buffer; width: number; height: number }
export type PreparedMedia = Picture & { mime: MediaType; poster?: Buffer; duration?: number }

export function invalid(message: string): never {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message)
}

export function uploadLimit(name: string, mime: string) {
  if (!acceptsFile(name, mime)) invalid("Choose a JPEG, PNG, WebP, AVIF, MP4 or WebM file with a matching extension.")
  return mime.startsWith("image/") ? mediaLimits.image : mediaLimits.video
}

function signature(data: Buffer, mime: MediaType) {
  const brand = data.toString("latin1", 4, 12)
  switch (mime) {
    case "image/jpeg": return data.readUInt16BE(0) === 0xffd8 && data.readUInt16BE(data.length - 2) === 0xffd9
    case "image/png": return data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
    case "image/webp": return data.toString("latin1", 0, 4) === "RIFF" && brand.endsWith("WEBP")
    case "image/avif": return brand === "ftypavif"
    case "video/mp4": return /^ftyp(?:iso\w|mp4[12]|avc1|M4V |dash|MSNV)/.test(brand)
    case "video/webm": return data.readUInt32BE(0) === 0x1a45dfa3 &&
      data.subarray(0, 128).includes(Buffer.from("4282847765626d", "hex"))
  }
}

// Always decode and re-encode public images. This strips metadata and appended content.
async function picture(data: Buffer, mime: ImageType, crop?: Crop): Promise<Picture> {
  try {
    const source = sharp(data, imageOptions)
    const meta = await source.metadata()
    if (meta.format !== format[mime] || (mime === "image/avif" && meta.compression !== "av1") ||
        (meta.pages ?? 1) !== 1 || Math.max(meta.height, meta.width) > 12000) {
      invalid("Choose a single still image up to 24 megapixels and 12,000 pixels per side.")
    }
    if (crop) {
      if (crop.left + crop.width > meta.width || crop.top + crop.height > meta.height) {
        invalid("The crop must stay within the image.")
      }
      source.extract(crop)
    }
    const { data: main, info: { width, height } } = await source.rotate()
      .resize(2400, 2400, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 88 }).toBuffer({ resolveWithObject: true })
    const variant = (size: number) => Math.max(width, height) > size
      ? sharp(main).resize(size, size, { fit: "inside" }).webp({ quality: 82 }).toBuffer()
      : undefined
    return { main, width, height, mobile: await variant(960), thumbnail: await variant(320) }
  } catch (error) {
    if (error instanceof MedusaError) throw error
    invalid("Could not decode the image. Check the format and the 24 megapixel limit.")
  }
}

export async function withMediaDirectory<T>(work: (directory: string) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), "newsis-media-"))
  try {
    return await work(directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

// Force a local demuxer. Never pass user-supplied paths, network protocols or filters to FFmpeg.
function inputOptions(mime: VideoType) {
  return ["-v", "error", "-max_alloc", "134217728", "-threads", "2", "-max_pixels", "8847360",
    "-protocol_whitelist", "file", "-f", mime === "video/mp4" ? "mov" : "matroska"]
}

async function frame(input: string, mime: VideoType, seconds: number) {
  const { stdout } = await execute("ffmpeg", [
    "-nostdin", "-xerror", ...inputOptions(mime), "-ss", String(seconds), "-i", input,
    "-map", "0:v:0", "-frames:v", "1", "-threads", "2", "-vf",
    "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease",
    "-c:v", "png", "-f", "image2pipe", "pipe:1",
  ], { timeout: 15000, maxBuffer: 16 * 1024 * 1024, encoding: "buffer", killSignal: "SIGKILL" })
  if (!stdout.length) invalid("Choose a frame before the video ends.")
  return picture(stdout, "image/png")
}

function processingError(error: unknown): never {
  if (error instanceof MedusaError) throw error
  if ((error as NodeJS.ErrnoException).code === "ENOENT") {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Video processing is unavailable.")
  }
  invalid("Cannot read this video. Choose a valid H.264 MP4 or VP8, VP9 or AV1 WebM.")
}

export async function posterAt(data: Buffer, mime: VideoType, seconds: number) {
  return withMediaDirectory(async directory => {
    const input = join(directory, "source")
    await writeFile(input, data)
    try {
      return await frame(input, mime, seconds)
    } catch (error) {
      processingError(error)
    }
  })
}

async function video(directory: string, mime: VideoType): Promise<PreparedMedia> {
  const input = join(directory, "source")
  const mp4 = mime === "video/mp4"
  const output = join(directory, mp4 ? "clean.mp4" : "clean.webm")
  try {
    const { stdout } = await execute("ffprobe", [
      ...inputOptions(mime), "-show_entries", "stream=codec_name,codec_type,width,height:stream_side_data=rotation:format=duration",
      "-of", "json", input,
    ], { timeout: 10000, maxBuffer: 65536, killSignal: "SIGKILL" })
    type Stream = { codec_name: string; codec_type: string; width: number; height: number; side_data_list?: { rotation?: number }[] }
    const { streams, format }: { streams: Stream[]; format: { duration: string } } = JSON.parse(stdout)
    const [track, ...other] = streams.filter(s => s.codec_type === "video")
    const duration = Number(format.duration)
    if (!track || other.length || !(mp4 ? ["h264"] : ["vp8", "vp9", "av1"]).includes(track.codec_name) ||
        !(track.width > 0 && track.height > 0) || track.width * track.height > 8847360 ||
        Math.max(track.width, track.height) > 4096 || !(duration > 0 && duration <= mediaLimits.seconds)) {
      invalid("Choose a single H.264 MP4 or VP8, VP9 or AV1 WebM video up to 4K and 2 minutes.")
    }
    // Rebuild the container with only the playable tracks. Drop chapters, attachments and metadata.
    await execute("ffmpeg", [
      "-nostdin", "-xerror", ...inputOptions(mime), "-i", input,
      "-map", "0:v:0", "-map", "0:a:0?", "-map_metadata", "-1", "-map_chapters", "-1",
      "-c", "copy", "-fs", String(mediaLimits.video + 1), ...(mp4 ? ["-movflags", "+faststart"] : []), output,
    ], { timeout: 20000, maxBuffer: 65536, killSignal: "SIGKILL" })
    const main = await readFile(output)
    if (!main.length || main.length > mediaLimits.video) invalid("The processed video exceeds 20 MiB.")
    const poster = await frame(output, mime, 0)
    const rotate = track.side_data_list?.some(s => Math.abs(s.rotation ?? 0) === 90)
    return { main, mime, duration, width: rotate ? track.height : track.width, height: rotate ? track.width : track.height,
      poster: poster.main, thumbnail: poster.thumbnail ?? poster.main }
  } catch (error) {
    processingError(error)
  }
}

export async function prepareUpload(directory: string, name: string, mime: string): Promise<PreparedMedia> {
  const limit = uploadLimit(name, mime)
  const data = await readFile(join(directory, "source"))
  if (data.length < 12 || data.length > limit || !signature(data, mime as MediaType)) {
    invalid("The file is empty, too large or does not match its declared type.")
  }
  if (mime === "video/mp4" || mime === "video/webm") return video(directory, mime)
  return { ...await picture(data, mime as ImageType), mime: "image/webp" }
}

export async function cropImage(data: Buffer, crop: Crop): Promise<PreparedMedia> {
  return { ...await picture(data, "image/webp", crop), mime: "image/webp" }
}
