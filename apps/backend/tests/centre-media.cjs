// apps/backend: node -r ts-node/register/transpile-only --test tests/centre-media.cjs
// Uses the installed Medusa workflow engine and File module on disposable local storage.
// Only the database and distributed locks are substituted. FFmpeg and ffprobe must be on PATH.
const assert = require("node:assert/strict")
const test = require("node:test")
const { execFileSync } = require("node:child_process")
const { readFile, readdir } = require("node:fs/promises")
const { join } = require("node:path")
const { Readable } = require("node:stream")
const sharp = require("sharp")
const { asValue } = require("@medusajs/framework/awilix")
const { createMedusaContainer, Modules } = require("@medusajs/framework/utils")
const { default: { service: FileModule } } = require("@medusajs/file")
const { LocalFileService } = require("@medusajs/file-local")
const root = process.cwd() + "/src/"
const { mediaEditBody, mediaListQuery, guardCentreFile } = require(root + "lib/centre-media")
const { mediaLimits } = require(root + "lib/centre-media-types")
const { withMediaDirectory } = require(root + "lib/centre-media-processing")
const { assertMedia, listMedia } = require(root + "lib/centre-media-library")
const { defaultDocument } = require(root + "centre/types")
const library = require(root + "api/admin/storefront/media/route")
const asset = require(root + "api/admin/storefront/media/[id]/route")

const site = "http://localhost:9000/static"
const actor = "user_media_test"
const makeFileService = directory => new FileModule({
  fileProviderService: new LocalFileService({}, { upload_dir: directory, backend_url: site }),
})
const png = () => sharp({ create: { width: 1200, height: 600, channels: 4, background: "#fae3ff" } }).png().toBuffer()
function movie(directory, type) {
  const path = join(directory, "synthetic." + type)
  execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=480x240:rate=8:duration=1",
    "-threads", "1", "-c:v", type === "mp4" ? "libx264" : "libvpx-vp9", path])
  return readFile(path)
}

function setup(directory) {
  const scope = createMedusaContainer()
  const records = new Map()
  const state = { role: "manager", revision: 1, live: defaultDocument(), draft: defaultDocument(), scheduled: null }
  const locks = []
  const service = {
    async listCentreImageSettings() { return state.options ? [{ options: state.options, revision: 1 }] : [] },
    async createCentreAssets(input) {
      assert.equal(input.created_by, actor)
      const row = { ...input, revision: 1 }
      records.set(row.id, row)
      return row
    },
    async retrieveCentreAsset(id) { return records.get(id) },
    async updateCentreAssets(input) {
      const row = { ...records.get(input.id), ...input }
      records.set(row.id, row)
      return row
    },
    async softDeleteCentreAssets(id) { records.delete(id) },
    async listCentreAssets({ id }) { return id.map(key => records.get(key)).filter(Boolean) },
    async listAndCountCentreAssets(filters, config) {
      state.filters = filters
      return [Array.from(records.values()).slice(config.skip, config.skip + config.take), records.size]
    },
  }
  scope.register("query", asValue({ graph: async ({ entity, filters, pagination }) => {
    if (entity === "store") return { data: [{ default_sales_channel_id: "online" }] }
    assert.equal(entity, "product")
    assert.equal(filters.status, "published")
    return { data: (state.products ?? []).slice(pagination.skip, pagination.skip + pagination.take) }
  }}))
  scope.register("centreMedia", asValue(service))
  scope.register("storefrontCentre", asValue({
    listStorefrontAccesses: async () => [{ role: state.role }],
    listStorefrontRevisions: async () => [state],
  }))
  scope.register(Modules.FILE, asValue(makeFileService(directory)))
  scope.register(Modules.LOCKING, asValue({ execute: async (keys, job) => { locks.push(keys); return job() } }))
  const admin = { scope, auth_context: { actor_type: "user", actor_id: actor } }
  const res = {
    setHeader(name, value) { assert.equal(name, "Cache-Control"); assert.equal(value, "private, no-store") },
    status(code) { assert.equal(code, 201); return this },
    json(data) { this.data = data },
  }
  async function upload(data, name = "file.png", mime = "image/png", size = data.length, requestId) {
    const req = Object.assign(Readable.from([data.subarray(0, 7), data.subarray(7)]), {
      ...admin, query: { name, requestId }, get: header => header === "content-type" ? mime : size ?? undefined,
    })
    await library.POST(req, res)
    return res.data.asset
  }
  async function edit(current, changes) {
    const { id, name, alt, revision, focalX, focalY } = current
    const validatedBody = mediaEditBody.parse({ name, alt, revision, focalX, focalY, ...changes })
    await asset.POST({ ...admin, params: { id }, validatedBody }, res)
    return res.data.asset
  }
  const remove = current => asset.DELETE({ ...admin, params: { id: current.id }, query: { revision: current.revision } }, res)
  return { scope, admin, res, state, upload, edit, remove, records, locks, service }
}

test("native File uploads, responsive images, search, focal edits and non-destructive crops", () =>
  withMediaDirectory(async dir => {
    const { scope, state, upload, edit, records } = setup(dir)
    const input = await png()
    for (const type of ["jpeg", "png", "webp", "avif"]) {
      const image = await upload(await sharp(input).toFormat(type).toBuffer(), "art." + type, "image/" + type)
      assert.equal(image.mime, "image/webp")
      assert.equal(image.width, 1200)
      assert.match(image.url, /^http:\/\/localhost:9000\/static\/\d+-newsis-centre-sfa_[a-f0-9]{32}-[a-f0-9-]+\.webp$/)
      const files = records.get(image.id).files
      const reopened = makeFileService(dir)
      for (const [name, width] of [["main", 1200], ["mobile", 960], ["thumbnail", 320]]) {
        const bytes = await reopened.getAsBuffer(files[name].id)
        const info = await sharp(bytes).metadata()
        assert.equal(info.width, width)
        assert.equal(info.format, "webp")
      }
    }
    const result = await listMedia(scope, mediaListQuery.parse({ kind: "image", q: "Sale_10%", limit: "2" }))
    assert.equal(result.count, 4)
    assert.equal(result.assets.length, 2)
    assert.deepEqual(state.filters.mime, { $like: "image/%" })
    assert.equal(state.filters.$or[1].alt.$ilike, "%Sale\\_10\\%%")
    const before = result.assets[0]
    const saved = await edit(before, { name: "Bottles", alt: "Two glass bottles", focalX: 75, focalY: 35 })
    assert.equal(saved.revision, 2)
    assert.equal(saved.alt, "Two glass bottles")
    assert.equal(saved.url, before.url)
    await assert.rejects(edit(before, { alt: "Old" }), { message: /changed/ })
    await assert.rejects(edit(saved, { crop: { left: 1, top: 0, width: 1200, height: 600 } }), { message: /crop/ })
    const copy = await edit(saved, { crop: { left: 600, top: 60, width: 600, height: 300 } })
    assert.notEqual(copy.id, saved.id)
    assert.deepEqual([copy.width, copy.height, copy.focalX, copy.focalY], [600, 300, 50, 50])
    assert.equal(records.get(saved.id).revision, 2)
  }))

test("real MP4 and WebM container checks, thumbnails, frame selection and retained poster references", () =>
  withMediaDirectory(async dir => {
    const { scope, state, upload, edit, remove } = setup(dir)
    for (const type of ["mp4", "webm"]) {
      const data = await movie(dir, type)
      const video = await upload(data, "film." + type, "video/" + type)
      assert.deepEqual([video.width, video.height, video.duration], [480, 240, 1])
      assert.match(video.poster, /\.webp$/)
      assert.notEqual(video.thumbnail, video.poster)
      const updated = await edit(video, { posterTime: 0.5 })
      assert.notEqual(updated.poster, video.poster)
      assert.equal(updated.url, video.url)
      await assert.rejects(edit(updated, { posterTime: 1 }), { message: /frame/ })
      state.live.heroes[0].poster = video.poster
      await assertMedia(scope, state.live)
      await assert.rejects(remove(updated), { message: /published/ })
      delete state.live.heroes[0].poster
    }
  }))

test("archive, gallery, logo, published and scheduled references block removal under the publication lock", () =>
  withMediaDirectory(async dir => {
    const { scope, state, upload, remove, records, locks } = setup(dir)
    const image = await upload(await png())
    await assertMedia(scope, state.draft)
    state.live.heroes[0].mobileImage = image.mobile
    state.live.heroes[0].image = image.url
    state.scheduled = defaultDocument()
    state.scheduled.themes.push({ name: "Theme", favicon: image.thumbnail })
    state.draft.sections.push({ name: "Earlier", kind: "gallery", archived: true, images: [image.url] })
    await assertMedia(scope, state.draft)
    const list = await listMedia(scope, mediaListQuery.parse({}))
    assert.deepEqual(list.assets[0].usage.map(u => u.state), ["Published", "Scheduled", "Draft"])
    for (const key of ["live", "scheduled", "draft"]) {
      await assert.rejects(remove(image), { message: /published/ })
      assert.ok(locks.at(-1).includes("newsis-storefront-revision"))
      state[key] = defaultDocument()
    }
    const bad = defaultDocument()
    bad.heroes[1].fallback = image.url.replace(".webp", "-wrong.webp")
    await assert.rejects(assertMedia(scope, bad), { message: /missing/ })
    bad.heroes[1].fallback = site + "/unmanaged.jpg"
    await assert.rejects(assertMedia(scope, bad), { message: /Library/ })
    await remove(image)
    assert.equal(records.size, 0)
    bad.heroes[1].fallback = image.url
    await assert.rejects(assertMedia(scope, bad), { message: /missing/ })
    assert.ok((await readdir(dir)).length > 0, "Retain bytes for cached revisions")
  }))

test("permission boundaries, native deletion guard and forged edit fields", () =>
  withMediaDirectory(async dir => {
    const { state, admin, res, upload, edit, remove } = setup(dir)
    const data = await png()
    state.role = "viewer"
    await library.GET({ ...admin, query: {} }, res)
    assert.equal(res.data.canDelete, false)
    await assert.rejects(upload(data), { message: /access/ })
    await assert.rejects(library.GET({ ...admin, auth_context: { actor_type: "customer" } }, res), { message: /access/ })
    state.role = "editor"
    const image = await upload(data)
    await assert.rejects(remove(image), { message: /access/ })
    state.role = "viewer"
    await assert.rejects(edit(image, { alt: "Viewer" }), { message: /access/ })
    for (const patch of [{ revision: 0 }, { alt: "<script>" }, { focalX: 101 }, { id: "other" },
      { files: {} }, { posterTime: -1 }, { updated_by: "other" }, { crop: { top: 0, left: -1, height: 12, width: 20 } }]) {
      assert.equal(mediaEditBody.safeParse({ revision: 1, name: "x", alt: "", focalX: 0, focalY: 50, ...patch }).success, false)
    }
    const guard = id => guardCentreFile({ params: { id } }, res, error => error)
    assert.match(guard(image.url.split("/").pop()).message, /Media Library/)
    assert.equal(guard("product.jpg"), undefined)
    assert.equal(guard("123-newsis-centre-poster.jpg"), undefined)
  }))

test("rejects oversized, truncated and spoofed files before persistent storage", () =>
  withMediaDirectory(async dir => {
    const { upload, records } = setup(dir)
    const data = await png()
    await assert.rejects(upload(data, "bad.png", "image/png", mediaLimits.image + 1), { message: /size limit/ })
    await assert.rejects(upload(data, "bad.mp4", "video/mp4", mediaLimits.video + 1), { message: /size limit/ })
    await assert.rejects(upload(Buffer.alloc(mediaLimits.image + 1), "big.png", "image/png", null), { message: /size limit/ })
    await assert.rejects(upload(data, "bad.png", "image/png", 5), { message: /incomplete/ })
    await assert.rejects(upload(data, "bad.jpg", "image/png"), { message: /matching extension/ })
    await assert.rejects(upload(data, "../bad.png", "image/png"), { message: /parameters/ })
    await assert.rejects(upload(data, "bad.avif", "image/avif"), { message: /declared type/ })
    await assert.rejects(upload(Buffer.from("<svg onload=alert(1)>"), "bad.svg", "image/svg+xml"), { message: /matching extension/ })
    await assert.rejects(upload(data.subarray(0, 40)), { message: /decode/ })
    await assert.rejects(upload(Buffer.from("0000ftypisominvalid"), "bad.mp4", "video/mp4"), { message: /video/ })
    assert.equal(records.size, 0)
    assert.deepEqual(await readdir(dir), [])
  }))

test("a database failure after upload cleans up every created provider key", () =>
  withMediaDirectory(async dir => {
    const { service, upload } = setup(dir)
    service.createCentreAssets = async () => { throw new Error("Registration failed") }
    await assert.rejects(upload(await png()), { message: /Registration failed/ })
    assert.deepEqual(await readdir(dir), [])
  }))

test("SDK binary upload and Medusa /static delivery after reopening the provider, including video ranges", () =>
  withMediaDirectory(async dir => {
    const express = require("express")
    const { once } = require("node:events")
    const Medusa = require("@medusajs/js-sdk").default
    const { serveStaticFiles } = require("@medusajs/framework/http")
    const { admin, scope } = setup(dir)
    const app = express()
    const path = "/admin/storefront/media"
    app.post(path, async (req, res, next) => {
      try {
        await library.POST(Object.assign(req, admin), res)
      } catch (error) {
        next(error)
      }
    })
    serveStaticFiles(app, dir)
    const server = app.listen(0, "127.0.0.1")
    try {
      await once(server, "listening")
      const baseUrl = "http://127.0.0.1:" + server.address().port
      const sdk = new Medusa({ baseUrl, auth: { type: "session" } })
      const upload = async (name, mime, data) => {
        const { asset } = await sdk.client.fetch(path, {
          method: "POST", headers: { "content-type": mime }, query: { name }, body: new File([data], name, { type: mime }),
        })
        return asset
      }
      const image = await upload("Sample summer.png", "image/png", await png())
      const film = await upload("Sample.mp4", "video/mp4", await movie(dir, "mp4"))
      scope.register(Modules.FILE, asValue(makeFileService(dir)))
      const request = (url, options) => fetch(baseUrl + new URL(url).pathname, options)
      const still = await request(image.mobile)
      assert.equal(still.status, 200)
      assert.equal(still.headers.get("content-type"), "image/webp")
      assert.match(still.headers.get("content-security-policy"), /sandbox/)
      assert.equal((await sharp(await still.arrayBuffer()).metadata()).width, 960)
      const clip = await request(film.url, { headers: { Range: "bytes=0-39" } })
      assert.equal(clip.status, 206)
      assert.equal(clip.headers.get("content-type"), "video/mp4")
      assert.equal((await clip.arrayBuffer()).byteLength, 40)
    } finally {
      server.close()
      server.closeAllConnections()
    }
  }))

test("existing site media appears without uploads, with usage, poster and read-only protections", () =>
  withMediaDirectory(async dir => {
    const { scope, state, admin, res, records } = setup(dir)
    const read = query => listMedia(scope, mediaListQuery.parse(query))
    const { assets, count } = await read({ kind: "video" })
    assert.equal(count, 2)
    assert.deepEqual(assets.map(asset => asset.url), ["/hero/rose-desktop.mp4", "/hero/rose-mobile.mp4"])
    assert.equal(assets[0].poster, "/hero/rose-desktop.jpg")
    assert.deepEqual(assets[0].usage.map(u => u.state), ["Published", "Draft"])
    assert.ok(assets.every(asset => asset.source === "storefront" && asset.duration > 0))
    const match = await read({ q: "NeWsIs banner", source: "storefront" })
    assert.equal(match.count, 1, "a duplicate banner must not appear twice")
    assert.equal(match.assets[0].url, "/assets/Newsis%20Banner.jpg")
    assert.equal((await read({ source: "upload" })).count, 0)
    assert.equal((await read({ q: "no-match-at-all" })).count, 0)
    const { documentSchema } = require(root + "centre/schema")
    for (const url of [match.assets[0].url, "/assets/missing.jpg", "/assets/%2e%2e/a.jpg", "/assets/hidden.txt"]) {
      state.draft.heroes[0].image = url
      assert.equal(documentSchema.safeParse(state.draft).success, url === match.assets[0].url)
    }
    for (const item of [assets[0], match.assets[0]]) {
      const req = { ...admin, params: { id: item.id }, query: { revision: 1 } }
      await assert.rejects(asset.POST({ ...req, validatedBody: { revision: 1 } }, res), { message: /read-only/ })
      await assert.rejects(asset.DELETE(req, res), { message: /read-only/ })
    }
    assert.equal(records.size, 0)
    assert.equal(mediaListQuery.safeParse({ source: "private" }).success, false)
  }))

test("published product photos are deduplicated, channel-scoped and rechecked on save", () =>
  withMediaDirectory(async dir => {
    const { scope, state, upload, admin, res } = setup(dir)
    const base = "https://api.newsis.lk/static/newsis/"
    const urls = ["test.jpg", "gallery.webp", "variant.png"].map(name => base + name)
    const forbidden = ["https://api.newsis.lk.evil/static/bad.jpg", "https://erp.newsis.lk/private/files/x.jpg",
      base + "../private.jpg", base + "wrong.svg", base + "123-newsis-centre-sfa_dead-file.webp"]
    const product = { title: "Hair tonic", sales_channels: [{ id: "online" }], thumbnail: urls[0],
      images: [urls[0], urls[1], ...forbidden].map(url => ({ url })), variants: [{ thumbnail: urls[2] }] }
    state.products = [
      ...Array.from({ length: 100 }, () => ({ sales_channels: [{ id: "another" }], thumbnail: base + "off.jpg" })),
      product, product,
    ]
    const read = query => listMedia(scope, mediaListQuery.parse(query))
    const catalogue = await read({ source: "product", q: "HAIR tonic" })
    assert.deepEqual(catalogue.assets.map(item => item.url), urls)
    assert.equal(catalogue.count, 3)
    assert.equal((await read({ source: "product", kind: "video" })).count, 0)
    const image = await upload(await png())
    const { count } = await read({ source: "storefront" })
    const first = await read({ limit: 2 })
    assert.equal(first.count, count + 4)
    assert.deepEqual(first.assets.map(item => item.source), ["upload", "storefront"])
    assert.equal(first.assets[0].url, image.url)
    const tail = await read({ limit: 4, offset: count })
    assert.deepEqual(tail.assets.map(item => item.source), ["storefront", "product", "product", "product"])
    assert.equal((await read({ offset: first.count })).assets.length, 0)
    state.draft.heroes[0].image = urls[0]
    await assertMedia(scope, state.draft)
    assert.equal((await read({ source: "product" })).assets[0].usage[0].state, "Draft")
    await assert.rejects(asset.DELETE({ ...admin, params: { id: catalogue.assets[0].id }, query: { revision: 1 } }, res), { message: /read-only/ })
    state.products = []
    await assert.rejects(assertMedia(scope, state.draft), /published product/)
  }))

test("image policy bounds each stored file and retry reuses the original asset", () =>
  withMediaDirectory(async dir => {
    const { state, upload, records, edit } = setup(dir)
    const { imageDefaults } = require(root + "lib/image-options")
    state.options = { ...imageDefaults, maxOutputBytes: 50000, format: "avif" }
    const source = await sharp(require("node:crypto").randomBytes(1250*650*3),
      { raw: { width:1250, height:650, channels:3 } }).png().toBuffer()
    const requestId = require("node:crypto").randomUUID()
    const send = bytes => upload(bytes, "sample.png", "image/png", bytes.length, requestId)
    const first = await send(source)
    const before = await readdir(dir)
    assert.equal((await send(source)).id, first.id)
    await assert.rejects(send(await png()), { type: "conflict", message: /already used/ })
    assert.deepEqual(await readdir(dir), before)
    assert.equal(records.size, 1)
    assert.equal(first.mime,"image/avif")
    const crop = await edit(first,{crop:{left:0,top:0,width:100,height:100}})
    assert.equal(crop.width,100)
    for (const row of records.values()) {
      for (const key of ["main","mobile","thumbnail"]) {
        if (!row.files[key]) continue
        assert.match(row.files[key].url,/\.avif$/)
        const data = await makeFileService(dir).getAsBuffer(row.files[key].id)
        assert.ok(data.length <= state.options.maxOutputBytes)
        assert.equal((await sharp(data).metadata()).compression, "av1")
      }
    }
  }))
