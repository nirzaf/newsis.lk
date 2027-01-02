import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { access, readVersion, service } from "../../../../lib/centre"
import { published } from "../../../../centre/schedule"
import {
  captionForOffer, publicSocialConfig, publishOffer, socialPostView,
  type SocialPostBody,
} from "../../../../lib/social-posting"
import {
  connectionView, oauthConfig, readConnection, resolveSocialConfig,
} from "../../../../lib/social-connection"

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  await access(req, "view")
  res.setHeader("Cache-Control", "private, no-store")
  const config = await resolveSocialConfig(req.scope)
  const now = Date.now()
  const document = published(await readVersion(req.scope), now).document
  const offers = document.offers
    .filter(offer => offer.enabled && !offer.archived)
    .map(offer => ({
      id: offer.id, name: offer.name, title: offer.title, image: offer.image,
      href: offer.href, flash: offer.flash,
      caption: captionForOffer(offer, "facebook", config.siteUrl),
    }))
  const store = service(req.scope) as unknown as {
    listStorefrontSocialPosts: (filters: object, config?: object) => Promise<Parameters<typeof socialPostView>[0][]>
  }
  const posts = await store.listStorefrontSocialPosts({}, { order: { created_at: "DESC" }, take: 50 })
  const connection = connectionView(await readConnection(req.scope).catch(() => undefined), oauthConfig())
  res.json({ config: publicSocialConfig(config), connection, offers, posts: posts.map(socialPostView) })
}

export async function POST(req: AuthenticatedMedusaRequest<SocialPostBody>, res: MedusaResponse) {
  const { actor } = await access(req, "publish")
  res.setHeader("Cache-Control", "private, no-store")
  const posts = await publishOffer(req.scope, actor, req.validatedBody, await resolveSocialConfig(req.scope))
  res.status(posts.some(post => post.status === "failed") ? 207 : 201).json({ posts })
}
