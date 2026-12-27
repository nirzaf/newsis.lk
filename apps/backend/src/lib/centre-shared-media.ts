import { createHash } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import files from "../centre/storefront-files.json"
import type { MediaListQuery } from "./centre-media"
import type { MediaAsset } from "./centre-media-types"

// Never list a storage bucket or fetch a user-provided URL. Only include public
// images attached to published products on the shop's sales channel.
function productImage(url?: string | null): url is string {
  if (!url || url.length > 500 || url.includes("..") || /-newsis-centre-/i.test(url)) return false
  if (!/\.(jpe?g|png|webp|avif)$/i.test(url)) return false
  return /^https:\/\/api\.newsis\.lk\/static\/[\w./-]+$/.test(url)
    || (process.env.NODE_ENV !== "production" && /^http:\/\/(localhost|127\.0\.0\.1):9000\/static\/[\w./-]+$/.test(url))
}

export async function productImages(scope: MedusaContainer) {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const images = new Map<string, string>()
  const { data: stores } = await query.graph({ entity: "store", fields: ["default_sales_channel_id"] })
  const channel = stores[0]?.default_sales_channel_id
  if (!channel) return images
  const take = 100
  for (let skip = 0; ; skip += take) {
    const { data } = await query.graph({
      entity: "product", filters: { status: "published" },
      fields: ["id", "title", "thumbnail", "images.url", "variants.thumbnail", "sales_channels.id"],
      pagination: { take, skip, order: { id: "ASC" } },
    })
    for (const product of data) {
      if (!product.sales_channels?.some(item => item?.id === channel)) continue
      const urls = [product.thumbnail, ...product.images?.map(item => item?.url) ?? [],
        ...product.variants?.map(item => item?.thumbnail) ?? []]
      for (const url of urls) {
        if (productImage(url) && !images.has(url)) images.set(url, product.title)
      }
    }
    if (data.length < take) return images
  }
}

function shared(url: string, source: "storefront" | "product", alt?: string): MediaAsset {
  const name = (url.startsWith("/images/categories/") ? "Category · " : "") + decodeURIComponent(url.slice(url.lastIndexOf("/") + 1))
  const ext = name.split(".").pop()!.toLowerCase()
  const mime = ["mp4", "webm"].includes(ext) ? "video/" + ext : "image/" + (ext === "jpg" ? "jpeg" : ext)
  return {
    id: source + "_" + createHash("sha256").update(url).digest("hex").slice(0, 32),
    source, name, url, mime, focalX: 50, focalY: 50, usage: [],
    alt: alt ?? name.replace(/\.[^.]+$/, "").replace(/[_-]/g, " "),
  }
}

export async function sharedAssets(scope: MedusaContainer, { source, kind, q }: MediaListQuery) {
  const assets: MediaAsset[] = []
  if (source === "all" || source === "storefront") {
    for (const file of files) assets.push({ ...shared(file.url, "storefront"), ...file })
  }
  if (kind !== "video" && (source === "all" || source === "product")) {
    for (const [url, title] of await productImages(scope)) assets.push(shared(url, "product", title))
  }
  const term = q.toLowerCase()
  return assets.filter(asset => (kind === "all" || asset.mime.startsWith(kind + "/"))
    && (!term || [asset.name, asset.alt, asset.url].some(value => value.toLowerCase().includes(term))))
}
