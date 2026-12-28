// node -r ts-node/register/transpile-only --test tests/image-settings.cjs
const assert = require("node:assert/strict")
const test = require("node:test")
const { asValue } = require("@medusajs/framework/awilix")
const { createMedusaContainer, MedusaError, Modules } = require("@medusajs/framework/utils")
const { GET, POST } = require("../src/api/admin/storefront/image-settings/route")
const { getImageOptions } = require("../src/lib/image-settings")
const { imageDefaults, imageSettingsBody } = require("../src/lib/image-options")
const { writeLock } = require("../src/lib/centre")

const forbidden = { type: MedusaError.Types.FORBIDDEN }
const options = { ...imageDefaults, maxOutputBytes: 500_000, format: "avif" }

function setup(role) {
  const scope = createMedusaContainer()
  const state = { role, rows: [] }
  scope.register("storefrontCentre", asValue({
    async listStorefrontAccesses({ subject }) {
      assert.equal(subject, "user_test")
      return state.role ? [{ role: state.role }] : []
    },
  }))
  scope.register("centreMedia", asValue({
    async listCentreImageSettings(_, config) {
      assert.deepEqual(config.order, { revision: "DESC" })
      assert.equal(config.take, 1)
      return state.rows.slice(-1)
    },
    async createCentreImageSettings(row) { state.rows.push(row); return row },
  }))
  scope.register(Modules.LOCKING, asValue({
    async execute(key, run) {
      assert.equal(key, writeLock)
      if (state.revoke) state.role = "manager"
      return run()
    },
  }))
  const req = { scope, auth_context: { actor_type: "user", actor_id: "user_test" },
    validatedBody: imageSettingsBody.parse({ options, revision: 0 }) }
  const res = {
    setHeader(name, value) { assert.equal(name, "Cache-Control"); assert.equal(value, "private, no-store") },
    json(data) { this.data = data },
  }
  return { req, res, state }
}

test("only Centre users can read settings and only administrators can change them", async () => {
  for (const role of [undefined, "none", "viewer", "editor", "manager"]) {
    const { req, res, state } = setup(role)
    if (!role || role === "none") await assert.rejects(GET(req, res), forbidden)
    else {
      await GET(req, res)
      assert.deepEqual(res.data, { options: imageDefaults, revision: 0, canManage: false })
    }
    await assert.rejects(POST(req, res), forbidden)
    assert.equal(state.rows.length, 0)
  }
  const { req, res } = setup("admin")
  req.auth_context.actor_type = "api-key"
  await assert.rejects(GET(req, res), forbidden)
  await assert.rejects(POST(req, res), forbidden)
})

test("revoking administrator access while a save waits prevents the write", async () => {
  const { req, res, state } = setup("admin")
  state.revoke = true
  await assert.rejects(POST(req, res), forbidden)
  assert.equal(state.rows.length, 0)
})

test("settings apply immediately, reject stale saves and restore defaults as a new revision", async () => {
  const { req, res, state } = setup("admin")
  assert.deepEqual(await getImageOptions(req.scope), imageDefaults)
  await POST(req, res)
  assert.deepEqual(res.data, { options, revision: 1, canManage: true })
  assert.deepEqual(await getImageOptions(req.scope), options)
  await assert.rejects(POST(req, res), { type: MedusaError.Types.CONFLICT })
  req.validatedBody = { options: imageDefaults, revision: 1 }
  await POST(req, res)
  await GET(req, res)
  assert.deepEqual(res.data, { options: imageDefaults, revision: 2, canManage: true })
  assert.deepEqual(state.rows, [
    { actor: "user_test", revision: 1, options },
    { actor: "user_test", revision: 2, options: imageDefaults },
  ])
})

test("invalid persisted limits fail closed", async () => {
  const { req, state } = setup("admin")
  state.rows.push({ revision: 1, options: { ...options, maxOutputBytes: 1_000_001 } })
  await assert.rejects(getImageOptions(req.scope), { name: "ZodError" })
})
