// node -r ts-node/register/transpile-only --test tests/native-image-uploads.cjs
const assert = require("node:assert/strict")
const test = require("node:test")
const { once } = require("node:events")
const { mkdtemp, readFile, readdir, rm } = require("node:fs/promises")
const { join } = require("node:path")
const express = require("express")
const sharp = require("sharp")
const { asValue } = require("@medusajs/framework/awilix")
const { createMedusaContainer, Modules } = require("@medusajs/framework/utils")
const { defineMiddlewares } = require("@medusajs/framework/http")
const { MedusaModule } = require("@medusajs/framework/modules-sdk")
const { default: { service: FileModule } } = require("@medusajs/file")
const { LocalFileService } = require("@medusajs/file-local")
const { RoutesSorter } = require("../node_modules/@medusajs/framework/dist/http/routes-sorter")
const { adminUploadRoutesMiddlewares } = require("../node_modules/@medusajs/medusa/dist/api/admin/uploads/middlewares")
const { nativeImageUploadRoutes } = require("../src/lib/native-image-uploads")
const { imageDefaults } = require("../src/lib/image-options")

async function fixture(t, options = imageDefaults) {
  const directory = await mkdtemp(join(require("node:os").tmpdir(), "newsis-native-test-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const scope = createMedusaContainer()
  const provider = new FileModule({
    fileProviderService: new LocalFileService({}, { upload_dir: directory }),
  })
  scope.register(Modules.FILE, asValue(provider))
  scope.register("centreMedia", asValue({ listCentreImageSettings: async () => [{ revision: 1, options }] }))
  const app = express()
  app.use((req, res, next) => {
    req.scope = scope
    req.allowed = []
    next()
  })
  const core = adminUploadRoutesMiddlewares.filter(r => r.matcher === "/admin/uploads")
  const routes = defineMiddlewares([...core, ...nativeImageUploadRoutes]).routes
  const sorted = new RoutesSorter(routes.flatMap(({ matcher, methods, middlewares }) =>
    middlewares.map(handler => ({ matcher, methods, handler })))).sort()
  assert.deepEqual(sorted.map(r => r.handler.name),
    ["boundMultipart", "authorizeMiddleware", "multerMiddleware", "validateQuery", "nativeImages"])
  for (const route of sorted) {
    assert.deepEqual(route.methods, ["POST"])
    app.post(route.matcher, route.handler)
  }
  // A fallthrough here means the original Medusa handler still owns the request.
  app.post("/admin/uploads", (req, res) => res.json({ original: req.files.map(f => f.originalname) }))
  app.use((error, req, res, next) => {
    res.status(error.type === "forbidden" ? 403 : error.type === "invalid_data" ? 400 : error.type === "not_allowed" ? 400 : 500)
      .json({ message: error.message })
  })
  const server = app.listen(0, "127.0.0.1")
  await once(server, "listening")
  t.after(() => server.close())
  async function send(files, status = 200) {
    const body = new FormData()
    for (const [data, type = "image/png", name = "photo.png"] of files) {
      body.append("files", new Blob([data], { type }), name)
    }
    const res = await fetch("http://127.0.0.1:" + server.address().port + "/admin/uploads", { method: "POST", body })
    const json = await res.json()
    assert.equal(res.status, status, JSON.stringify(json))
    return json
  }
  return { send, provider, directory }
}

const png = () => sharp({ create: { width: 400, height: 200, channels: 4, background: "#ff000077" } }).png().toBuffer()

test("native uploads preserve order, unique keys, settings and real image bytes", async t => {
  const { send, directory } = await fixture(t, { ...imageDefaults, maxDimension: 320, maxOutputBytes: 50000 })
  const source = await png()
  const { files } = await send([[Buffer.concat([source, Buffer.alloc(1100000)])], [source]])
  assert.equal(files.length, 2)
  assert.notEqual(files[0].id, files[1].id)
  for (const { id, url } of files) {
    assert.ok(url.endsWith("/" + id))
    assert.match(id, /\.webp$/)
    const data = await readFile(join(directory, id))
    assert.ok(data.length <= 50000)
    const { format, width, height, hasAlpha } = await sharp(data).metadata()
    assert.deepEqual([format, width, height, hasAlpha], ["webp", 320, 160, true])
    await sharp(data).raw().toBuffer()
  }
})

test("invalid batches, spoofing, input limits and unrelated uploads", async t => {
  const { send, directory } = await fixture(t, { ...imageDefaults, maxInputBytes: 1000000 })
  const source = await png()
  await send([[source], [Buffer.from("bad")]], 400)
  await send([[source, "text/plain", "test.txt"]], 400)
  await send([[source, "image/jpeg", "test.jpg"]], 400)
  await send([[Buffer.concat([source, Buffer.alloc(1000000)])]], 400)
  await send(Array(11).fill([source]), 400)
  await send([[source], [Buffer.alloc(25000000), "text/plain", "test.txt"]], 400)
  await send([[Buffer.alloc(30 * 1024 * 1024)]], 413)
  assert.deepEqual(await send([["a,b", "text/csv", "test.csv"], ["video", "video/mp4", "clip.mp4"]]),
    { original: ["test.csv", "clip.mp4"] })
  assert.deepEqual(await readdir(directory), [])
})

test("core authorization rejects missing actor before processing with RBAC installed", async t => {
  const { send, directory } = await fixture(t)
  t.mock.method(MedusaModule, "isInstalled", key => key === Modules.RBAC)
  await send([[await png()]], 403)
  assert.deepEqual(await readdir(directory), [])
})

test("failed second stream removes both the complete and partial file", async t => {
  const { provider, send, directory } = await fixture(t)
  const open = provider.getUploadStream.bind(provider)
  let count = 0
  provider.getUploadStream = async input => {
    const stream = await open(input)
    if (++count === 2) {
      stream.writeStream.end = function (data) {
        this.write(data.subarray(0, 8), () => this.destroy(new Error("write failed")))
      }
    }
    return stream
  }
  const source = await png()
  assert.equal((await send([[source], [source]], 500)).message, "write failed")
  assert.equal(count, 2)
  assert.deepEqual(await readdir(directory), [])
})

test("exactly 25 MB is accepted and configured AVIF output is readable", async t => {
  const { send, directory } = await fixture(t, { ...imageDefaults, format: "avif" })
  const source = Buffer.concat([await png()], 25000000)
  const { files } = await send([[source]])
  assert.match(files[0].id, /\.avif$/)
  const data = await readFile(join(directory, files[0].id))
  assert.equal((await sharp(data).metadata()).compression, "av1")
  assert.ok(data.length <= imageDefaults.maxOutputBytes)
})

test("mixed batches keep unrelated bytes and preserve distinct keys", async t => {
  const { send, directory } = await fixture(t)
  const { files } = await send([["a,b", "text/csv", "x.csv"], [await png()], ["c,d", "text/csv", "x.csv"]])
  assert.notEqual(files[0].id, files[2].id)
  assert.equal(await readFile(join(directory, files[0].id), "utf8"), "a,b")
  assert.equal(await readFile(join(directory, files[2].id), "utf8"), "c,d")
})

test("busy image slots prevent writes and leave non-images available", async t => {
  const { withImageSlot } = require("../src/lib/image-slots")
  const { send, directory } = await fixture(t)
  await withImageSlot(() => withImageSlot(async () => {
    assert.match((await send([[await png()]], 400)).message, /busy/)
    assert.deepEqual(await send([["a,b", "text/csv", "x.csv"]]), { original: ["x.csv"] })
  }))
  assert.deepEqual(await readdir(directory), [])
})
