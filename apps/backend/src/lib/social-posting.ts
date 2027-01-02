import { createHash } from "node:crypto"
import { validateAndTransformBody, type MiddlewareRoute } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { published } from "../centre/schedule"
import type { Document, Offer } from "../centre/types"
import { readVersion, service } from "./centre"
import { enrichOffers } from "./centre-deals"

// Automatic Facebook Page / Instagram posting for published promotions.
// Credentials live only in server environment variables, never in the
// storefront document or the admin bundle:
//   NEWSIS_META_PAGE_ID            Facebook Page id
//   NEWSIS_META_PAGE_TOKEN         Page access token (pages_manage_posts)
//   NEWSIS_META_IG_USER_ID         Instagram professional account id
//   NEWSIS_META_IG_TOKEN           token with instagram_content_publish
//                                  (defaults to the Page token)
//   NEWSIS_META_GRAPH_VERSION      optional, defaults to v25.0
//   NEWSIS_SOCIAL_AUTO_POST=1      post newly published offers automatically
//   NEWSIS_SITE_URL                optional, defaults to https://newsis.lk
export type Channel = "facebook" | "instagram"
export interface SocialConfig {
  pageId?: string
  pageToken?: string
  igUserId?: string
  igToken?: string
  graphVersion: string
  autoPost: boolean
  siteUrl: string
}
export interface PostInput { caption: string; mediaUrl?: string; linkUrl?: string; title?: string }
export interface PostResult { externalId: string; externalUrl?: string }
type FetchFn = typeof fetch

export function socialConfig(env: Record<string, string | undefined> = process.env): SocialConfig {
  const clean = (value?: string) => value?.trim() || undefined
  return {
    pageId: clean(env.NEWSIS_META_PAGE_ID),
    pageToken: clean(env.NEWSIS_META_PAGE_TOKEN),
    igUserId: clean(env.NEWSIS_META_IG_USER_ID),
    igToken: clean(env.NEWSIS_META_IG_TOKEN) || clean(env.NEWSIS_META_PAGE_TOKEN),
    graphVersion: clean(env.NEWSIS_META_GRAPH_VERSION) || "v25.0",
    autoPost: env.NEWSIS_SOCIAL_AUTO_POST === "1",
    siteUrl: (clean(env.NEWSIS_SITE_URL) || "https://newsis.lk").replace(/\/+$/, ""),
  }
}

// What the admin UI may see: readiness only, never a token or account id.
export function publicSocialConfig(config: SocialConfig) {
  return {
    facebookConfigured: !!(config.pageId && config.pageToken),
    instagramConfigured: !!(config.igUserId && config.igToken),
    autoPost: config.autoPost,
    graphVersion: config.graphVersion,
  }
}

export function absoluteUrl(url: string | undefined, siteUrl: string): string | undefined {
  if (!url) return undefined
  if (/^https:\/\//.test(url)) return url
  if (url.startsWith("/")) return siteUrl + url
  return undefined
}

const isVideo = (url?: string) => !!url && /\.(mp4|mov|m4v)(\?|#|$)/i.test(url)

export function captionForOffer(offer: Offer, channel: Channel, siteUrl: string): string {
  const link = absoluteUrl(offer.href, siteUrl) || siteUrl + "/lk/offers"
  const lines = [
    offer.title,
    offer.subtitle,
    offer.description,
    offer.badge,
    offer.deal?.label,
    offer.deal && !offer.deal.automatic ? `Use code ${offer.deal.code} at checkout.` : undefined,
    offer.terms,
    channel === "facebook" ? `Shop now: ${link}` : "Shop now — link in bio.",
    "#Newsis #SriLanka",
  ]
  return [...new Set(lines.map(line => line?.trim()).filter(Boolean))].join("\n\n").slice(0, 2200)
}

export const idempotencyKey = (offerId: string, channel: Channel, input: PostInput) =>
  createHash("sha256").update(JSON.stringify([offerId, channel, input.caption, input.mediaUrl, input.linkUrl])).digest("hex")

async function graph(config: SocialConfig, path: string, token: string,
  params: Record<string, string>, fetchFn: FetchFn, method: "GET" | "POST" = "POST") {
  const url = `https://graph.facebook.com/${config.graphVersion}/${path}`
  const response = await fetchFn(method === "GET" ? `${url}?${new URLSearchParams(params)}` : url, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: method === "POST" ? new URLSearchParams(params) : undefined,
    signal: AbortSignal.timeout(60000),
  })
  const body = await response.json().catch(() => ({})) as {
    id?: string; post_id?: string; permalink?: string; status_code?: string
    error?: { message?: string; code?: number }
  }
  if (!response.ok || body.error)
    throw new Error(body.error?.message || `Meta Graph API request failed (${response.status}).`)
  return body
}

export async function publishFacebook(config: SocialConfig, input: PostInput, fetchFn: FetchFn = fetch): Promise<PostResult> {
  if (!config.pageId || !config.pageToken)
    throw new Error("Facebook is not connected yet. Use Connect Facebook in Social Posting.")
  const page = encodeURIComponent(config.pageId)
  const result = isVideo(input.mediaUrl)
    ? await graph(config, `${page}/videos`, config.pageToken,
      { file_url: input.mediaUrl!, description: input.caption, ...(input.title ? { title: input.title } : {}) }, fetchFn)
    : input.mediaUrl
      ? await graph(config, `${page}/photos`, config.pageToken, { url: input.mediaUrl, caption: input.caption }, fetchFn)
      : await graph(config, `${page}/feed`, config.pageToken,
        { message: input.caption, ...(input.linkUrl ? { link: input.linkUrl } : {}) }, fetchFn)
  const externalId = result.post_id || result.id
  if (!externalId) throw new Error("Meta did not return a Facebook post id.")
  return { externalId, externalUrl: `https://www.facebook.com/${externalId}` }
}

export async function publishInstagram(config: SocialConfig, input: PostInput, fetchFn: FetchFn = fetch,
  sleep: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))): Promise<PostResult> {
  if (!config.igUserId || !config.igToken)
    throw new Error("Instagram is not connected yet. Connect Facebook in Social Posting and link the Instagram account to the Page.")
  if (!input.mediaUrl) throw new Error("Instagram posts need an image or video. Add media to the offer or paste a media URL.")
  const ig = encodeURIComponent(config.igUserId)
  const container = await graph(config, `${ig}/media`, config.igToken, isVideo(input.mediaUrl)
    ? { media_type: "REELS", video_url: input.mediaUrl, caption: input.caption, share_to_feed: "true" }
    : { image_url: input.mediaUrl, caption: input.caption }, fetchFn)
  if (!container.id) throw new Error("Meta did not return an Instagram media container.")
  // Meta processes the container asynchronously; publish only when FINISHED.
  for (let attempt = 0; attempt < 30; attempt++) {
    const status = await graph(config, encodeURIComponent(container.id), config.igToken,
      { fields: "status_code" }, fetchFn, "GET")
    if (status.status_code === "FINISHED") break
    if (status.status_code === "ERROR" || status.status_code === "EXPIRED")
      throw new Error(`Instagram media processing ${status.status_code.toLowerCase()}. Check the media URL and format.`)
    if (attempt === 29) throw new Error("Instagram media is still processing. Try again in a few minutes.")
    await sleep(10000)
  }
  const publishedPost = await graph(config, `${ig}/media_publish`, config.igToken,
    { creation_id: container.id }, fetchFn)
  if (!publishedPost.id) throw new Error("Meta did not return an Instagram post id.")
  const permalink = await graph(config, encodeURIComponent(publishedPost.id), config.igToken,
    { fields: "permalink" }, fetchFn, "GET").catch(() => undefined)
  return { externalId: publishedPost.id, externalUrl: permalink?.permalink }
}

export const publishToChannel = (config: SocialConfig, channel: Channel, input: PostInput, fetchFn: FetchFn = fetch) =>
  channel === "facebook" ? publishFacebook(config, input, fetchFn) : publishInstagram(config, input, fetchFn)

export const socialPostBody = z.strictObject({
  offerId: z.string().trim().min(1).max(140),
  channels: z.array(z.enum(["facebook", "instagram"])).min(1).max(2),
  caption: z.string().trim().min(1).max(2200).optional(),
  mediaUrl: z.string().trim().max(2000).refine(url => /^https:\/\//.test(url), "Media URL must be a public https URL.").optional(),
})
export type SocialPostBody = z.infer<typeof socialPostBody>
export const socialRoutes: MiddlewareRoute[] = [
  { matcher: "/admin/storefront/social", method: "POST", middlewares: [validateAndTransformBody(socialPostBody)] },
]

type SocialRow = {
  id: string; idempotency_key: string; offer_id: string; channel: string; status: string
  caption: string; media_url: string | null; link_url: string | null
  external_id: string | null; external_url: string | null; error: string | null
  attempts: number; actor: string; created_at: Date; updated_at: Date
}
export const socialPostView = (row: SocialRow) => ({
  id: row.id, offerId: row.offer_id, channel: row.channel, status: row.status,
  caption: row.caption, mediaUrl: row.media_url, linkUrl: row.link_url,
  externalId: row.external_id, externalUrl: row.external_url, error: row.error,
  attempts: row.attempts, actor: row.actor,
  createdAt: row.created_at.toISOString(), updatedAt: row.updated_at.toISOString(),
})

async function liveOffer(scope: MedusaContainer, offerId: string): Promise<Offer> {
  const now = Date.now()
  const document = published(await readVersion(scope), now).document
  const offer = document.offers.find(item => item.id === offerId && item.enabled && !item.archived)
  if (!offer) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Publish this offer first, then post it to social media.")
  const [enriched] = await enrichOffers(scope, [offer], now, false)
  return enriched ?? offer
}

// One row per offer/channel/content hash. Replaying a publish returns the
// existing post instead of posting again; a failed row may be retried.
export async function publishOffer(scope: MedusaContainer, actor: string, body: SocialPostBody,
  config: SocialConfig = socialConfig(), fetchFn: FetchFn = fetch) {
  // Callers pass resolveSocialConfig(scope) so the DB "Connect Facebook"
  // connection wins over env credentials.
  const offer = await liveOffer(scope, body.offerId)
  const linkUrl = absoluteUrl(offer.href, config.siteUrl)
  const mediaUrl = body.mediaUrl || absoluteUrl(offer.image, config.siteUrl)
  const results: ReturnType<typeof socialPostView>[] = []
  for (const channel of [...new Set(body.channels)]) {
    const input: PostInput = {
      caption: body.caption || captionForOffer(offer, channel, config.siteUrl),
      mediaUrl, linkUrl, title: offer.title,
    }
    const key = idempotencyKey(offer.id, channel, input)
    const result = await scope.resolve(Modules.LOCKING).execute(`newsis-social-${key}`, async () => {
      const store = service(scope) as unknown as {
        listStorefrontSocialPosts: (filters: object, config?: object) => Promise<SocialRow[]>
        createStorefrontSocialPosts: (data: object) => Promise<SocialRow>
        updateStorefrontSocialPosts: (data: object) => Promise<SocialRow>
      }
      let [row] = await store.listStorefrontSocialPosts({ idempotency_key: key }, { take: 1 })
      if (row?.status === "published") return row
      if (!row) {
        try {
          row = await store.createStorefrontSocialPosts({
            idempotency_key: key, offer_id: offer.id, channel, status: "pending",
            caption: input.caption, media_url: mediaUrl ?? null, link_url: linkUrl ?? null,
            external_id: null, external_url: null, error: null, attempts: 0, actor,
          })
        } catch {
          [row] = await store.listStorefrontSocialPosts({ idempotency_key: key }, { take: 1 })
          if (!row) throw new Error("Could not record the social post. Try again.")
          if (row.status === "published") return row
        }
      }
      const attempts = row.attempts + 1
      try {
        const posted = await publishToChannel(config, channel, input, fetchFn)
        return await store.updateStorefrontSocialPosts({
          id: row.id, status: "published", attempts, actor,
          external_id: posted.externalId, external_url: posted.externalUrl ?? null, error: null,
        })
      } catch (error) {
        return await store.updateStorefrontSocialPosts({
          id: row.id, status: "failed", attempts, actor,
          error: (error instanceof Error ? error.message : "Posting failed.").slice(0, 500),
        })
      }
    }, { timeout: 30 })
    results.push(socialPostView(result as SocialRow))
  }
  return results
}

// Offers that are live now but were not live, or changed, in the previous
// revision. Used by the subscriber when NEWSIS_SOCIAL_AUTO_POST=1.
export function newlyLiveOffers(previous: Document, current: Document): Offer[] {
  const before = new Map(previous.offers.map(offer => [offer.id, JSON.stringify(offer)]))
  return current.offers.filter(offer => offer.enabled && !offer.archived &&
    before.get(offer.id) !== JSON.stringify(offer))
}

export async function autoPostPublished(scope: MedusaContainer, actor: string,
  previous: Document, current: Document, config: SocialConfig = socialConfig()) {
  if (!config.autoPost) return []
  const results: ReturnType<typeof socialPostView>[] = []
  for (const offer of newlyLiveOffers(previous, current)) {
    try {
      results.push(...await publishOffer(scope, actor,
        { offerId: offer.id, channels: ["facebook", "instagram"] }, config))
    } catch (error) {
      console.warn("Social auto-post failed for offer", offer.id,
        error instanceof Error ? error.message : "unknown error")
    }
  }
  return results
}
