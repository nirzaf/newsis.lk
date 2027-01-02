// From apps/backend: node -r ts-node/register/transpile-only --test tests/social-posting.cjs
// Meta Graph API calls are mocked; no network, database or real token is used.
const assert = require("node:assert/strict")
const test = require("node:test")
const root = process.cwd() + "/src/"
const {
  absoluteUrl, captionForOffer, idempotencyKey, newlyLiveOffers, publicSocialConfig,
  publishFacebook, publishInstagram, publishOffer, socialConfig,
} = require(root + "lib/social-posting")
const { defaultDocument } = require(root + "centre/types")
const { Modules } = require("@medusajs/framework/utils")
const { STOREFRONT } = require(root + "modules/storefront")

const config = socialConfig({
  NEWSIS_META_PAGE_ID: "123", NEWSIS_META_PAGE_TOKEN: "page-token",
  NEWSIS_META_IG_USER_ID: "456", NEWSIS_SOCIAL_AUTO_POST: "1",
})
const offer = {
  id: "offer1", name: "Styling powder", title: "Hair Styling Powder", enabled: true,
  flash: false, description: "Free delivery islandwide.", href: "/lk/products/styling-powder",
  image: "/assets/powder.jpg",
}
function mockFetch(responses) {
  const calls = []
  const fetchFn = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method, body: options.body?.toString() })
    const body = responses.shift()
    if (!body) throw Error("Unexpected fetch " + url)
    return { ok: !body.error, status: body.error ? 400 : 200, json: async () => body }
  }
  return { calls, fetchFn }
}

test("config reads server env and never exposes tokens", () => {
  assert.equal(config.autoPost, true)
  assert.equal(config.igToken, "page-token")
  assert.deepEqual(publicSocialConfig(config), {
    facebookConfigured: true, instagramConfigured: true, autoPost: true, graphVersion: "v25.0",
  })
  assert.equal(JSON.stringify(publicSocialConfig(config)).includes("page-token"), false)
  assert.equal(socialConfig({}).autoPost, false)
})

test("captions carry the shop link on Facebook and link-in-bio on Instagram", () => {
  const facebook = captionForOffer(offer, "facebook", "https://newsis.lk")
  assert.match(facebook, /Hair Styling Powder/)
  assert.match(facebook, /Free delivery islandwide\./)
  assert.match(facebook, /https:\/\/newsis\.lk\/lk\/products\/styling-powder/)
  const instagram = captionForOffer(offer, "instagram", "https://newsis.lk")
  assert.match(instagram, /link in bio/)
  assert.doesNotMatch(instagram, /https:\/\//)
  assert.equal(absoluteUrl("/assets/powder.jpg", "https://newsis.lk"), "https://newsis.lk/assets/powder.jpg")
  assert.equal(absoluteUrl("http://insecure.example/x.jpg", "https://newsis.lk"), undefined)
})

test("facebook publishes photo, video and link posts to the Page", async () => {
  let mock = mockFetch([{ id: "photo1", post_id: "123_789" }])
  const photo = await publishFacebook(config,
    { caption: "Hi", mediaUrl: "https://newsis.lk/assets/powder.jpg" }, mock.fetchFn)
  assert.equal(photo.externalId, "123_789")
  assert.match(mock.calls[0].url, /graph\.facebook\.com\/v25\.0\/123\/photos$/)
  assert.match(mock.calls[0].body, /caption=Hi/)

  mock = mockFetch([{ id: "video1" }])
  await publishFacebook(config,
    { caption: "Hi", title: "Powder", mediaUrl: "https://newsis.lk/promo.mp4" }, mock.fetchFn)
  assert.match(mock.calls[0].url, /\/123\/videos$/)
  assert.match(mock.calls[0].body, /file_url=https/)

  mock = mockFetch([{ id: "123_790" }])
  await publishFacebook(config, { caption: "Hi", linkUrl: "https://newsis.lk/lk/offers" }, mock.fetchFn)
  assert.match(mock.calls[0].url, /\/123\/feed$/)
  assert.match(mock.calls[0].body, /link=https/)
})

test("instagram creates a container, waits for FINISHED and publishes", async () => {
  const mock = mockFetch([
    { id: "container1" }, { status_code: "IN_PROGRESS" }, { status_code: "FINISHED" },
    { id: "media1" }, { permalink: "https://www.instagram.com/p/abc/" },
  ])
  const result = await publishInstagram(config,
    { caption: "Hi", mediaUrl: "https://newsis.lk/promo.mp4" }, mock.fetchFn, async () => {})
  assert.equal(result.externalId, "media1")
  assert.equal(result.externalUrl, "https://www.instagram.com/p/abc/")
  assert.match(mock.calls[0].url, /\/456\/media$/)
  assert.match(mock.calls[0].body, /media_type=REELS/)
  assert.match(mock.calls[3].url, /\/456\/media_publish$/)
  assert.match(mock.calls[3].body, /creation_id=container1/)
})

test("instagram requires media and surfaces Meta errors", async () => {
  await assert.rejects(publishInstagram(config, { caption: "Hi" }, async () => {}), /need an image or video/)
  const mock = mockFetch([{ error: { message: "Invalid OAuth access token." } }])
  await assert.rejects(publishFacebook(config, { caption: "Hi" }, mock.fetchFn), /Invalid OAuth/)
  await assert.rejects(publishFacebook(socialConfig({}), { caption: "Hi" }, mock.fetchFn), /not configured/)
})

test("newly live offers are new or changed enabled offers only", () => {
  const before = defaultDocument()
  before.offers = [offer, { ...offer, id: "same" }]
  const after = defaultDocument()
  after.offers = [
    { ...offer, title: "Changed" }, { ...offer, id: "same" },
    { ...offer, id: "off", enabled: false }, { ...offer, id: "new" },
  ]
  assert.deepEqual(newlyLiveOffers(before, after).map(item => item.id), ["offer1", "new"])
})

function fixture() {
  const live = defaultDocument()
  live.offers = [offer]
  const rows = []
  const service = {
    listStorefrontRevisions: async () => [{
      revision: 1, draft: live, live, scheduled: null, scheduled_at: null, actor: "staff",
    }],
    listStorefrontSocialPosts: async ({ idempotency_key }) =>
      rows.filter(row => row.idempotency_key === idempotency_key),
    createStorefrontSocialPosts: async data => {
      const row = { id: "sfsp_" + rows.length, created_at: new Date(), updated_at: new Date(), ...data }
      rows.push(row)
      return row
    },
    updateStorefrontSocialPosts: async data => {
      const row = rows.find(item => item.id === data.id)
      Object.assign(row, data, { updated_at: new Date() })
      return row
    },
  }
  const scope = { resolve(key) {
    if (key === STOREFRONT) return service
    if (key === Modules.LOCKING) return { execute: async (_key, fn) => fn() }
    if (key === Modules.PROMOTION) return { listPromotions: async () => [] }
    throw Error("Unexpected resolve " + key)
  } }
  return { scope, rows }
}

test("publishOffer records the post and replaying it does not post twice", async () => {
  const { scope, rows } = fixture()
  const mock = mockFetch([{ id: "photo1", post_id: "123_789" }])
  const body = { offerId: "offer1", channels: ["facebook"] }
  const [first] = await publishOffer(scope, "staff", body, config, mock.fetchFn)
  assert.equal(first.status, "published")
  assert.equal(first.externalId, "123_789")
  assert.equal(rows.length, 1)
  assert.equal(rows[0].idempotency_key,
    idempotencyKey("offer1", "facebook", {
      caption: captionForOffer(offer, "facebook", config.siteUrl),
      mediaUrl: "https://newsis.lk/assets/powder.jpg",
      linkUrl: "https://newsis.lk/lk/products/styling-powder", title: offer.title,
    }))
  const [replay] = await publishOffer(scope, "staff", body, config, mock.fetchFn)
  assert.equal(replay.status, "published")
  assert.equal(mock.calls.length, 1)
  assert.equal(rows.length, 1)
})

test("publishOffer records failures for retry and rejects unpublished offers", async () => {
  const { scope, rows } = fixture()
  const failing = mockFetch([{ error: { message: "Page token expired." } }])
  const [failed] = await publishOffer(scope, "staff",
    { offerId: "offer1", channels: ["facebook"] }, config, failing.fetchFn)
  assert.equal(failed.status, "failed")
  assert.match(failed.error, /token expired/)
  assert.equal(rows[0].attempts, 1)
  const retry = mockFetch([{ id: "123_791" }])
  const [retried] = await publishOffer(scope, "staff",
    { offerId: "offer1", channels: ["facebook"] }, config, retry.fetchFn)
  assert.equal(retried.status, "published")
  assert.equal(rows[0].attempts, 2)
  await assert.rejects(publishOffer(scope, "staff",
    { offerId: "missing", channels: ["facebook"] }, config, retry.fetchFn), /Publish this offer first/)
})
