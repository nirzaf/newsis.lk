import type { Asset } from "../centre/types"

export const mediaLimits = { image: 10 * 1024 * 1024, video: 20 * 1024 * 1024, seconds: 120 }
export const mediaTypes = {
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "image/webp": ["webp"],
  "image/avif": ["avif"],
  "video/mp4": ["mp4"],
  "video/webm": ["webm"],
}
export type MediaType = keyof typeof mediaTypes

export function acceptsFile(name: string, mime: string): mime is MediaType {
  const ext = name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase()
  return !!ext && Object.prototype.hasOwnProperty.call(mediaTypes, mime) && mediaTypes[mime as MediaType].includes(ext)
}

export type Usage = { state: "Published" | "Scheduled" | "Draft"; section: string; name: string }
export interface MediaAsset extends Asset {
  source: "upload" | "storefront" | "product"
  revision?: number
  width?: number
  height?: number
  bytes?: number
  duration?: number
  usage: Usage[]
}
export type Crop = { left: number; top: number; width: number; height: number }
export type MediaPage = { assets: MediaAsset[]; count: number; canDelete: boolean }
