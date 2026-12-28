// node -r ts-node/register/transpile-only --test tests/image-optimization.cjs
const assert = require("node:assert/strict")
const { execFileSync } = require("node:child_process")
const { readFile, writeFile, stat } = require("node:fs/promises")
const { join } = require("node:path")
const test = require("node:test")
const sharp = require("sharp")
const root = join(process.cwd(), "src/lib")
const { imageDefaults } = require(join(root, "image-options"))
const { cropImage, optimizeImage, posterAt, prepareUpload, uploadLimit, withMediaDirectory } =
  require(join(root, "centre-media-processing"))

function detail(width, height) {
  const pixels = Buffer.alloc(width * height * 3)
  let seed = 42
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    pixels[i] = seed >>> 24
  }
  return sharp(pixels, { raw: { width, height, channels: 3 } })
}

async function verify(result, options, alpha = false) {
  assert.equal(result.mime, "image/" + options.format)
  for (const [key, limit] of [["main", options.maxDimension], ["mobile", 960], ["thumbnail", 320]]) {
    const data = result[key]
    if (key !== "main" && Math.max(result.width, result.height) <= limit) {
      assert.equal(data, undefined)
      continue
    }
    assert.ok(data.length > 0 && data.length <= options.maxOutputBytes)
    const image = sharp(data, { failOn: "warning" })
    const meta = await image.metadata()
    assert.equal(meta.mediaType, result.mime)
    assert.equal(meta.exif, undefined)
    assert.equal(meta.hasProfile, false)
    assert.ok(Math.max(meta.width, meta.height) <= limit)
    if (key === "main") assert.deepEqual([meta.width, meta.height], [result.width, result.height])
    const pixels = await image.raw().toBuffer()
    if (alpha) {
      assert.ok(meta.hasAlpha)
      assert.ok(Math.abs(pixels[3] - 128) <= 2)
    }
  }
}

test("exact decimal input boundaries and discarded trailing payloads", async () => {
  const png = await detail(128, 96).png().toBuffer()
  const expected = await optimizeImage(png, "test.png", "image/png", imageDefaults)
  for (const bytes of [500000, 1000000, 1100000, 5000000, 10000000, 25000000]) {
    // Padding tests transport sizes and sanitisation only, not compression ratios.
    const input = Buffer.alloc(bytes, 65)
    png.copy(input)
    const result = await optimizeImage(input, "test.PNG", "image/png", imageDefaults)
    assert.deepEqual(result.main, expected.main)
    assert.deepEqual([result.width, result.height], [128, 96])
    await verify(result, imageDefaults)
  }
  const custom = { ...imageDefaults, maxInputBytes: 1000000 }
  assert.equal(uploadLimit("a.png", "image/png", custom), 1000000)
  for (const options of [custom, imageDefaults]) {
    const input = Buffer.alloc(options.maxInputBytes + 1)
    png.copy(input)
    await assert.rejects(optimizeImage(input, "a.png", "image/png", options), /too large/)
  }
})

test("parallel JPEG, PNG, WebP and AVIF uploads, EXIF rotation, alpha and AVIF crops", async t => {
  const options = { ...imageDefaults, format: "avif", maxDimension: 1024 }
  const source = sharp({ create: { width: 1200, height: 600, channels: 4, background: "#8844cc80" } })
  await Promise.all(["jpeg", "png", "webp", "avif"].map(async type => {
    const image = source.clone().toFormat(type)
    if (type === "jpeg") image.withMetadata({ orientation: 6 })
    const input = await image.toBuffer()
    const result = await optimizeImage(input, "test." + type, "image/" + type, options)
    await verify(result, options, type !== "jpeg")
    assert.deepEqual([result.width, result.height], type === "jpeg" ? [512, 1024] : [1024, 512])
    t.diagnostic(type + " " + input.length + " -> AVIF " + result.main.length)
    if (type === "avif") {
      const crop = { left: 4, top: 3, width: 500, height: 200 }
      const edited = await cropImage(result.main, crop, imageDefaults, result.mime)
      assert.deepEqual([edited.width, edited.height], [500, 200])
      await verify(edited, imageDefaults, true)
      await assert.rejects(cropImage(result.main, { ...crop, left: 600 }, options, result.mime), /crop/)
    }
  }))
})

test("quality search keeps resolution and encodes variants from original pixels", async () => {
  const source = detail(1100, 600)
  const png = await source.clone().png().toBuffer()
  const target = await source.clone().webp({ quality: 80 }).toBuffer()
  const options = { ...imageDefaults, maxOutputBytes: target.length }
  const result = await optimizeImage(png, "a.png", "image/png", options)
  await verify(result, options)
  assert.ok(result.main.equals(target))
  const thumb = await source.clone().resize(320, 320, { fit: "inside" }).webp({ quality: 90 }).toBuffer()
  assert.ok(thumb.equals(result.thumbnail))
})

test("high detail forces dimension reduction and bounded responsive files", async t => {
  const input = await detail(2400, 1600).png().toBuffer()
  for (const options of [imageDefaults, { ...imageDefaults, format: "avif", maxDimension: 640, maxOutputBytes: 50000 }]) {
    const result = await withMediaDirectory(async directory => {
      await writeFile(join(directory, "source"), input)
      return prepareUpload(directory, "large.png", "image/png", options)
    })
    await verify(result, options)
    assert.ok(result.width < options.maxDimension)
    assert.ok(Math.abs(result.width - result.height * 1.5) <= 1)
    t.diagnostic(`PNG ${input.length} -> ${options.format} ${result.width}x${result.height} ` +
      `main ${result.main.length}, mobile ${result.mobile?.length}, thumbnail ${result.thumbnail?.length}`)
  }
})

test("rejects invalid content, wrong types, overlarge rasters and cleans failed uploads", async () => {
  const png = await detail(30, 20).png().toBuffer()
  const optimize = (data, name = "a.png", mime = "image/png") => optimizeImage(data, name, mime, imageDefaults)
  await assert.rejects(optimize(png, "a.jpg"), /extension/)
  await assert.rejects(optimize(png, "a.jpg", "image/jpeg"), /declared type/)
  await assert.rejects(optimize(png, "a.mp4", "video/mp4"), /Choose/)
  await assert.rejects(optimize(Buffer.alloc(0)), /empty/)
  await assert.rejects(optimize(png.subarray(0, 60)), /decode/)
  for (const [width, height] of [[12001, 1], [6000, 4001]]) {
    const image = await sharp({ create: { width, height, channels: 3, background: "red" } }).png().toBuffer()
    await assert.rejects(optimize(image), /24 megapixel/)
  }
  let path
  await assert.rejects(withMediaDirectory(async directory => {
    path = directory
    await writeFile(join(directory, "source"), Buffer.alloc(1000001))
    await prepareUpload(directory, "a.png", "image/png", { ...imageDefaults, maxInputBytes: 1000000 })
  }), /size limit/)
  await assert.rejects(stat(path), { code: "ENOENT" })
})

test("MP4 retains its video limits and WebP posters even with AVIF settings", () =>
  withMediaDirectory(async directory => {
    const options = { ...imageDefaults, format: "avif", maxOutputBytes: 50000, maxDimension: 480 }
    assert.equal(uploadLimit("a.mp4", "video/mp4", options), 20 * 1024 * 1024)
    const path = join(directory, "source")
    execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=960x480:rate=5:duration=1",
      "-threads", "1", "-c:v", "libx264", "-f", "mp4", path])
    const video = await prepareUpload(directory, "a.mp4", "video/mp4", options)
    assert.equal(video.mime, "video/mp4")
    assert.deepEqual([video.width, video.height], [960, 480])
    const frame = await posterAt(await readFile(path), video.mime, 0.4, options)
    for (const buffer of [video.poster, video.thumbnail, frame.main, frame.thumbnail]) {
      assert.ok(buffer.length <= options.maxOutputBytes)
      const info = await sharp(buffer).metadata()
      assert.equal(info.format, "webp")
      assert.ok(info.width <= 480)
    }
  }))

test("an expired processing budget fails closed even after a successful encode", async t => {
  const png = await detail(64, 64).png().toBuffer()
  const timeout = t.mock.method(sharp.prototype, "timeout")
  let now = 0
  t.mock.method(performance, "now", () => now)
  const toBuffer = sharp.prototype.toBuffer
  t.mock.method(sharp.prototype, "toBuffer", async function (...args) {
    const result = await toBuffer.apply(this, args)
    if (result.info.format === "webp") now = 31000
    return result
  })
  await assert.rejects(optimizeImage(png, "test.png", "image/png", imageDefaults), /timed out/)
  assert.deepEqual(timeout.mock.calls.map(call => call.arguments[0].seconds), [30, 30])
})

test("already optimised simple WebP keeps its pixels and bytes, trailing data does not", async () => {
  const image = await detail(420, 300).webp({quality:70}).toBuffer()
  const processImage = data => optimizeImage(data, "ready.webp", "image/webp", imageDefaults)
  const result = await processImage(image)
  assert.equal(result.main, image)
  await verify(result, imageDefaults)
  const padded = Buffer.concat([image, Buffer.from("untrusted appendix")])
  assert.equal((await processImage(padded)).main.includes("untrusted appendix"), false)
})
