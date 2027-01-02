import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import type { MedusaContainer } from "@medusajs/framework/types"
import { service } from "./centre"
import { socialConfig, type SocialConfig } from "./social-posting"

// One-click "Connect Facebook" for Social Posting.
//
// A manager clicks Connect in admin, approves on Facebook, and the server
// does the rest: code -> long-lived user token -> Pages they manage -> Page
// token + linked Instagram professional account. The connection is stored
// server-side with tokens encrypted at rest; admin only ever sees the Page
// name, Instagram username and status.
//
// The only developer setup left is creating the Meta app once and setting:
//   NEWSIS_META_APP_ID          Meta app id
//   NEWSIS_META_APP_SECRET      Meta app secret (server only)
//   NEWSIS_META_REDIRECT_URI    optional; defaults to
//                               https://admin.newsis.lk/admin/storefront/social/connect/callback
//   NEWSIS_SOCIAL_TOKEN_KEY     optional encryption key; falls back to
//                               COOKIE_SECRET so no extra setup is needed
// Env-var posting credentials (NEWSIS_META_PAGE_ID etc.) still work and are
// used when no DB connection exists.

export const META_SCOPES = [
  "pages_manage_posts", "pages_read_engagement", "pages_show_list",
  "publish_video", "instagram_basic", "instagram_content_publish",
  "business_management",
]

export interface OAuthConfig {
  appId?: string
  appSecret?: string
  redirectUri: string
  graphVersion: string
  tokenKey?: string
}

export function oauthConfig(env: Record<string, string | undefined> = process.env): OAuthConfig {
  const clean = (value?: string) => value?.trim() || undefined
  return {
    appId: clean(env.NEWSIS_META_APP_ID),
    appSecret: clean(env.NEWSIS_META_APP_SECRET),
    redirectUri: clean(env.NEWSIS_META_REDIRECT_URI) ||
      "https://admin.newsis.lk/admin/storefront/social/connect/callback",
    graphVersion: clean(env.NEWSIS_META_GRAPH_VERSION) || "v25.0",
    tokenKey: clean(env.NEWSIS_SOCIAL_TOKEN_KEY) || clean(env.COOKIE_SECRET),
  }
}

export const oauthReady = (config: OAuthConfig) => !!(config.appId && config.appSecret && config.tokenKey)

// --- Token encryption at rest (AES-256-GCM, key derived from env secret) ---
const keyFor = (secret: string) => createHash("sha256").update("newsis-social:" + secret).digest()

export function encryptToken(secret: string, plain: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", keyFor(secret), iv)
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()])
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"),
    body.toString("base64url")].join(".")
}

export function decryptToken(secret: string, stored: string): string {
  const [version, iv, tag, body] = stored.split(".")
  if (version !== "v1" || !iv || !tag || !body) throw new Error("Stored social token is unreadable.")
  const decipher = createDecipheriv("aes-256-gcm", keyFor(secret), Buffer.from(iv, "base64url"))
  decipher.setAuthTag(Buffer.from(tag, "base64url"))
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8")
}

// --- Signed, expiring CSRF state bound to the admin actor ---
export function signState(secret: string, actor: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({
    actor, exp: now + 10 * 60 * 1000, nonce: randomBytes(12).toString("base64url"),
  })).toString("base64url")
  const sig = createHmac("sha256", keyFor(secret)).update(payload).digest("base64url")
  return `${payload}.${sig}`
}

export function verifyState(secret: string, state: string, actor: string, now = Date.now()): boolean {
  const [payload, sig] = state.split(".")
  if (!payload || !sig) return false
  const expected = createHmac("sha256", keyFor(secret)).update(payload).digest()
  const given = Buffer.from(sig, "base64url")
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))
    return data.actor === actor && typeof data.exp === "number" && data.exp > now
  } catch { return false }
}

export function connectUrl(config: OAuthConfig, state: string): string {
  const params = new URLSearchParams({
    client_id: config.appId!, redirect_uri: config.redirectUri,
    state, scope: META_SCOPES.join(","), response_type: "code",
  })
  return `https://www.facebook.com/${config.graphVersion}/dialog/oauth?${params}`
}

type FetchFn = typeof fetch

async function graphGet(config: OAuthConfig, path: string, params: Record<string, string>, fetchFn: FetchFn) {
  const url = `https://graph.facebook.com/${config.graphVersion}/${path}?${new URLSearchParams(params)}`
  const response = await fetchFn(url, { signal: AbortSignal.timeout(30000) })
  const body = await response.json().catch(() => ({})) as Record<string, any>
  if (!response.ok || body.error)
    throw new Error(body.error?.message || `Meta Graph API request failed (${response.status}).`)
  return body
}

export interface MetaPage { id: string; name: string; accessToken: string }

// code -> short-lived user token -> long-lived user token (~60 days).
// Page tokens derived from a long-lived user token do not expire.
export async function exchangeCode(config: OAuthConfig, code: string, fetchFn: FetchFn = fetch) {
  const short = await graphGet(config, "oauth/access_token", {
    client_id: config.appId!, client_secret: config.appSecret!,
    redirect_uri: config.redirectUri, code,
  }, fetchFn)
  if (!short.access_token) throw new Error("Meta did not return an access token.")
  const long = await graphGet(config, "oauth/access_token", {
    grant_type: "fb_exchange_token", client_id: config.appId!,
    client_secret: config.appSecret!, fb_exchange_token: short.access_token,
  }, fetchFn)
  const token = long.access_token || short.access_token
  const expiresIn = typeof long.expires_in === "number" ? long.expires_in : undefined
  return { userToken: token as string, expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000) : undefined }
}

export async function listPages(config: OAuthConfig, userToken: string, fetchFn: FetchFn = fetch): Promise<MetaPage[]> {
  const body = await graphGet(config, "me/accounts", {
    fields: "id,name,access_token", limit: "100", access_token: userToken,
  }, fetchFn)
  return (Array.isArray(body.data) ? body.data : [])
    .filter((page: any) => page.id && page.access_token)
    .map((page: any) => ({ id: String(page.id), name: String(page.name || page.id), accessToken: page.access_token }))
}

export async function linkedInstagram(config: OAuthConfig, page: MetaPage, fetchFn: FetchFn = fetch) {
  const body = await graphGet(config, encodeURIComponent(page.id), {
    fields: "instagram_business_account{id,username}", access_token: page.accessToken,
  }, fetchFn).catch(() => ({} as Record<string, any>))
  const ig = body.instagram_business_account
  return ig?.id ? { id: String(ig.id), username: ig.username ? String(ig.username) : undefined } : undefined
}

// --- Stored connection (singleton row) ---
export type ConnectionRow = {
  id: string; status: string; page_id: string | null; page_name: string | null
  ig_user_id: string | null; ig_username: string | null
  page_token_enc: string | null; user_token_enc: string | null
  pending_pages_enc: string | null; token_expires_at: Date | null; actor: string
  created_at: Date; updated_at: Date
}

type ConnectionStore = {
  listStorefrontSocialConnections: (filters: object, config?: object) => Promise<ConnectionRow[]>
  createStorefrontSocialConnections: (data: object) => Promise<ConnectionRow>
  updateStorefrontSocialConnections: (data: object) => Promise<ConnectionRow>
  deleteStorefrontSocialConnections: (id: string) => Promise<void>
}
const store = (scope: MedusaContainer) => service(scope) as unknown as ConnectionStore

export async function readConnection(scope: MedusaContainer): Promise<ConnectionRow | undefined> {
  const [row] = await store(scope).listStorefrontSocialConnections({}, { take: 1, order: { created_at: "ASC" } })
  return row
}

async function saveConnection(scope: MedusaContainer, data: Record<string, unknown>) {
  const existing = await readConnection(scope)
  return existing
    ? store(scope).updateStorefrontSocialConnections({ id: existing.id, ...data })
    : store(scope).createStorefrontSocialConnections(data)
}

// After OAuth: one Page connects immediately; several Pages wait for the
// manager to pick one in admin (pending list stored encrypted).
export async function storePendingPages(scope: MedusaContainer, actor: string,
  config: OAuthConfig, userToken: string, expiresAt: Date | undefined, pages: MetaPage[]) {
  if (!pages.length)
    throw new Error("No Facebook Pages found for this account. Connect with an account that manages the Newsis Page.")
  const base = {
    actor, status: "pending", page_id: null, page_name: null,
    ig_user_id: null, ig_username: null, page_token_enc: null,
    user_token_enc: encryptToken(config.tokenKey!, userToken),
    pending_pages_enc: encryptToken(config.tokenKey!, JSON.stringify(pages)),
    token_expires_at: expiresAt ?? null,
  }
  await saveConnection(scope, base)
  if (pages.length === 1) return finalizeConnection(scope, actor, config, pages[0].id)
  return { pending: pages.map(page => ({ id: page.id, name: page.name })) }
}

export async function finalizeConnection(scope: MedusaContainer, actor: string,
  config: OAuthConfig, pageId: string, fetchFn: FetchFn = fetch) {
  const row = await readConnection(scope)
  if (!row?.pending_pages_enc) throw new Error("No pending Facebook connection. Click Connect Facebook again.")
  const pages = JSON.parse(decryptToken(config.tokenKey!, row.pending_pages_enc)) as MetaPage[]
  const page = pages.find(item => item.id === pageId)
  if (!page) throw new Error("That Page is not in the connected account. Click Connect Facebook again.")
  const ig = await linkedInstagram(config, page, fetchFn)
  await saveConnection(scope, {
    actor, status: "connected", page_id: page.id, page_name: page.name,
    ig_user_id: ig?.id ?? null, ig_username: ig?.username ?? null,
    page_token_enc: encryptToken(config.tokenKey!, page.accessToken),
    pending_pages_enc: null,
  })
  return { pending: undefined }
}

export async function disconnect(scope: MedusaContainer) {
  const row = await readConnection(scope)
  if (row) await store(scope).deleteStorefrontSocialConnections(row.id)
}

// What admin may see: names and status only, never tokens or raw ids
// beyond the Page id needed to pick from the pending list.
export function connectionView(row: ConnectionRow | undefined, config: OAuthConfig) {
  const pending = row?.status === "pending" && row.pending_pages_enc && config.tokenKey
    ? (JSON.parse(decryptToken(config.tokenKey, row.pending_pages_enc)) as MetaPage[])
        .map(page => ({ id: page.id, name: page.name }))
    : undefined
  return {
    oauthReady: oauthReady(config),
    status: row?.status ?? "disconnected",
    pageName: row?.page_name ?? undefined,
    igUsername: row?.ig_username ?? undefined,
    instagramLinked: !!row?.ig_user_id,
    tokenExpiresAt: row?.token_expires_at?.toISOString(),
    pendingPages: pending,
  }
}

// DB connection wins; env-var credentials remain as fallback.
export async function resolveSocialConfig(scope: MedusaContainer,
  env: Record<string, string | undefined> = process.env): Promise<SocialConfig> {
  const base = socialConfig(env)
  const oauth = oauthConfig(env)
  const row = await readConnection(scope).catch(() => undefined)
  if (row?.status !== "connected" || !row.page_id || !row.page_token_enc || !oauth.tokenKey) return base
  try {
    const pageToken = decryptToken(oauth.tokenKey, row.page_token_enc)
    return {
      ...base, pageId: row.page_id, pageToken,
      igUserId: row.ig_user_id ?? base.igUserId,
      igToken: row.ig_user_id ? pageToken : base.igToken,
    }
  } catch { return base }
}
