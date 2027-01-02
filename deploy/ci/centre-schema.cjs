// Run by the operator from the reviewed backend image, or against the
// isolated checkout fixture. Never run as part of application startup.
const { MikroORM } = require("@medusajs/framework/mikro-orm/postgresql")
const { Migrator } = require("@medusajs/framework/mikro-orm/migrations")
const path = require("node:path")

async function migrate() {
  const images = process.env.NEWSIS_SCHEMA === "centre-image-v1"
  const social = process.env.NEWSIS_SCHEMA === "centre-social-v1"
  if ((!images && !social && process.env.NEWSIS_SCHEMA !== "centre-v1") || !process.env.DATABASE_URL) throw Error("Explicit operator scope required")
  const migrationsList = (social ? [["storefront", "Migration20270101213900"], ["storefront", "Migration20270102191500"]]
    : images ? [["centre-media", "Migration20261228175339"]] : [
    ["storefront", "Migration20261227154120"],
    ["centre-media", "Migration20261227154240"],
  ]).map(([module, name]) => ({
    name, class: require(path.resolve("src/modules", module, "migrations", name))[name],
  }))
  const orm = await MikroORM.init({
    clientUrl: process.env.DATABASE_URL, extensions: [Migrator],
    discovery: { warnWhenNoEntities: false },
    migrations: { migrationsList, tableName: "mikro_orm_migrations", transactional: true, allOrNothing: true, snapshot: false },
  })
  try {
    const db = orm.em.getConnection()
    const ledger = async () => {
      if (social) {
        const [state] = await db.execute(`select
          to_regclass('public.storefront_revision') is not null as ready,
          to_regclass('public.storefront_social_post') is not null as present,
          to_regclass('public.storefront_social_connection') is not null as connection,
          to_regclass('public."IDX_storefront_social_post_idempotency_key_unique"') is not null as indexed,
          (select count(*)::int from mikro_orm_migrations where name in (?, ?)) as applied`,
          [migrationsList[0].name, migrationsList[1].name])
        if (state.ready && state.present && state.connection && state.indexed && state.applied === 2) return true
        if (state.ready && !state.present && !state.connection && !state.indexed && !state.applied) return false
        throw Error("Unexpected social posting schema")
      }
      if (images) {
        const [state] = await db.execute(`select
          to_regclass('public.centre_asset') is not null as ready,
          to_regclass('public.centre_image_setting') is not null as present,
          to_regclass('public."IDX_centre_image_setting_revision_unique"') is not null as indexed,
          (select count(*)::int from mikro_orm_migrations where name = ?) as applied`, [migrationsList[0].name])
        if (state.ready && state.present && state.connection && state.indexed && state.applied === 2) return true
        if (state.ready && !state.present && !state.connection && !state.indexed && !state.applied) return false
        throw Error("Unexpected image settings schema")
      }
      const rows = await db.execute("select name from mikro_orm_migrations where name in (?, ?)", migrationsList.map(m=>m.name))
      const tables = await db.execute("select table_name from information_schema.tables where table_schema='public' and table_name in ('centre_asset','storefront_access','storefront_revision')")
      if (tables.length === 0 && rows.length === 0) return false
      if (tables.length !== 3 || rows.length !== 2) throw Error("Partial or conflicting Centre schema. Reconcile before continuing.")
      return true
    }
    if (!await ledger()) {
      const pending = await orm.migrator.getPendingMigrations()
      if (pending.length !== migrationsList.length || pending.some(m=>!migrationsList.some(x=>x.name===m.name))) throw Error("Unexpected migration plan")
      await orm.migrator.up()
      if (!await ledger()) throw Error("Centre schema verification failed")
    }
    console.log("Storefront Centre schema verified")
  } finally {
    await orm.close(true)
  }
}
migrate().catch(error=>{ console.error("Centre migration failed",error.name,error.code || "verify operator logs");process.exitCode=1 })
