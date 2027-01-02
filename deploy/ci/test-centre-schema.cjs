const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const { test } = require("node:test")

const source = fs.readFileSync(path.join(__dirname, "centre-schema.cjs"), "utf8")
const image = ["Migration20261228175339"]
const social = ["Migration20270101213900", "Migration20270102191500"]

async function run(scope, states, expectedMigrations) {
  let reads = 0, applied = 0, closes = 0, pending = 0
  const messages = []
  const process = { env: { NEWSIS_SCHEMA: scope, DATABASE_URL: "postgres://fixture.invalid/isolated" }, exitCode: 0 }
  const orm = {
    em: { getConnection: () => ({
      execute: async (query, args) => {
        assert.equal(reads < states.length, true)
        assert.deepEqual(Array.from(args), expectedMigrations)
        if (scope === "centre-image-v1") {
          assert.match(query, /centre_image_setting/)
          assert.doesNotMatch(query, /storefront_social_connection/)
        } else {
          assert.match(query, /storefront_social_post/)
          assert.match(query, /storefront_social_connection/)
          assert.match(query, /idempotency_key_unique/)
        }
        return [states[reads++]]
      },
    }) },
    migrator: {
      getPendingMigrations: async () => {
        pending++
        return expectedMigrations.map(name => ({ name }))
      },
      up: async () => { applied++ },
    },
    close: async () => { closes++ },
  }
  const mockedRequire = name => {
    if (name === "node:path") return path
    if (name === "@medusajs/framework/mikro-orm/migrations") return { Migrator: class Migrator {} }
    if (name === "@medusajs/framework/mikro-orm/postgresql") {
      return { MikroORM: { init: async config => {
        assert.equal(config.clientUrl, process.env.DATABASE_URL)
        assert.equal(config.migrations.transactional, true)
        assert.equal(config.migrations.allOrNothing, true)
        assert.equal(config.migrations.tableName, "mikro_orm_migrations")
        assert.deepEqual(Array.from(config.migrations.migrationsList, m => m.name), expectedMigrations)
        return orm
      } } }
    }
    const migration = path.basename(name)
    assert.ok(expectedMigrations.includes(migration))
    return { [migration]: class Migration {} }
  }
  await vm.runInNewContext(source, {
    require: mockedRequire,
    process,
    console: { log: (...args) => messages.push(args.join(" ")), error: (...args) => messages.push(args.join(" ")) },
  }, { filename: "centre-schema.cjs" })
  assert.equal(closes, 1)
  return { reads, applied, pending, exitCode: process.exitCode, messages }
}

const imageReady = { ready: true, present: true, indexed: true, applied: 1 }
const imageMissing = { ready: true, present: false, indexed: false, applied: 0 }
const socialReady = { ready: true, present: true, connection: true, indexed: true, applied: 2 }
const socialMissing = { ready: true, present: false, connection: false, indexed: false, applied: 0 }

test("image scope verifies its one installed migration without writing", async () => {
  const result = await run("centre-image-v1", [imageReady], image)
  assert.equal(result.exitCode, 0)
  assert.equal(result.reads, 1)
  assert.equal(result.pending, 0)
  assert.equal(result.applied, 0)
})

test("image scope applies its one migration once and verifies", async () => {
  const result = await run("centre-image-v1", [imageMissing, imageReady], image)
  assert.equal(result.exitCode, 0)
  assert.equal(result.reads, 2)
  assert.equal(result.pending, 1)
  assert.equal(result.applied, 1)
})

test("image scope rejects partial state or incorrect ledger count", async () => {
  for (const state of [{ ...imageReady, indexed: false }, { ...imageReady, applied: 2 }]) {
    const result = await run("centre-image-v1", [state], image)
    assert.equal(result.exitCode, 1)
    assert.equal(result.applied, 0)
    assert.equal(result.pending, 0)
  }
})

test("social scope verifies both installed tables and exact two migrations without writing", async () => {
  const result = await run("centre-social-v1", [socialReady], social)
  assert.equal(result.exitCode, 0)
  assert.equal(result.reads, 1)
  assert.equal(result.pending, 0)
  assert.equal(result.applied, 0)
})

test("social scope applies the exact two migrations and verifies", async () => {
  const result = await run("centre-social-v1", [socialMissing, socialReady], social)
  assert.equal(result.exitCode, 0)
  assert.equal(result.reads, 2)
  assert.equal(result.pending, 1)
  assert.equal(result.applied, 1)
})

test("social scope rejects partial state, missing index or incorrect ledger count", async () => {
  for (const state of [{ ...socialReady, connection: false }, { ...socialReady, indexed: false }, { ...socialReady, applied: 1 }, { ...socialMissing, connection: true }]) {
    const result = await run("centre-social-v1", [state], social)
    assert.equal(result.exitCode, 1)
    assert.equal(result.applied, 0)
    assert.equal(result.pending, 0)
  }
})
