const test = require("node:test")
const assert = require("node:assert/strict")
const { uploadBatch, savedSummary } = require("./uploads")
const { imageDefaults } = require("../../lib/image-options")

const item = (size, name = "photo.jpg", type = "image/jpeg") =>
  ({ file: { name, type, size }, requestId: crypto.randomUUID() })
const asset = { mime: "image/webp", bytes: 486000, width: 1920, height: 640 }

test("picker accepts all image boundaries and supported formats up to the configured decimal limit", async () => {
  const valid = [item(500000), item(1000000), item(1100000), item(5000000, "a.PNG", "image/png"),
    item(10000000, "a.webp", "image/webp"), item(25000000, "a.avif", "image/avif")]
  const invalid = [item(25000001), item(0), item(1000, "wrong.png"), item(1000, "../a.jpg")]
  const sent = []
  const send = async entry => { sent.push(entry); return asset }
  assert.equal(await uploadBatch([...valid, ...invalid], imageDefaults.maxInputBytes, send, () => {}), valid.length)
  assert.deepEqual(sent, valid)
  assert.equal(await uploadBatch(valid, 1000000, send, () => {}), 2)
})

test("video keeps its 20 MiB limit independently of image settings", async () => {
  const max = 20 * 1024 * 1024
  const sent = []
  await uploadBatch([item(max, "a.mp4", "video/mp4"), item(max + 1, "b.webm", "video/webm")],
    1000000, async entry => { sent.push(entry.file.name); return asset }, () => {})
  assert.deepEqual(sent, ["a.mp4"])
})

test("a server failure leaves other saves intact and retries only the failed ID", async () => {
  const entries = [item(1000), item(2000), item(3000)]
  const ids = entries.map(entry => entry.requestId)
  const calls = []
  const events = []
  const run = batch => uploadBatch(batch, 1000000, async entry => {
    calls.push(entry.requestId)
    if (calls.length === 2) throw new Error("Server unavailable")
    return asset
  }, (id, result) => events.push([id, result.status]))
  assert.equal(await run(entries), 2)
  assert.deepEqual(events, [[ids[0], "active"], [ids[0], "saved"], [ids[1], "active"],
    [ids[1], "failed"], [ids[2], "active"], [ids[2], "saved"]])
  assert.equal(await run([entries[1]]), 1)
  assert.deepEqual(calls, [...ids, ids[1]])
})

test("saved result reports final dimensions and only positive savings", () => {
  assert.equal(savedSummary(5800000, asset), "Saved successfully · 5.8 MB → 486 KB (92% smaller) · 1920 × 640")
  assert.doesNotMatch(savedSummary(400000, asset), /smaller/)
  assert.doesNotMatch(savedSummary(486000, asset), /→/)
})

test("the settings action requires management permission and stays out of attachment pickers", () => {
  global.__BACKEND_URL__ = "http://localhost:9000"
  require.extensions[".css"] = () => {}
  const { MediaUploader } = require("./MediaLibrary")
  const { createElement: h } = require("react")
  const { renderToStaticMarkup } = require("react-dom/server")
  const { QueryClient, QueryClientProvider } = require("@tanstack/react-query")
  function render(canManage, showSettings) {
    const client = new QueryClient()
    client.setQueryData(["storefront-image-settings"], {
      options: { ...imageDefaults, maxInputBytes: 12000000 }, canManage, revision: 1,
    })
    return renderToStaticMarkup(h(QueryClientProvider, { client }, h(MediaUploader, { showSettings })))
  }
  assert.match(render(true, true), /Image settings/)
  assert.doesNotMatch(render(false, true), /Image settings/)
  const picker = render(true, false)
  assert.doesNotMatch(picker, /Image settings/)
  assert.match(picker, /12 MB/)
  assert.match(picker, /20 MiB/)
})
