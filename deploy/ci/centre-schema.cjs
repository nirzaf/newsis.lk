// Run by the operator from the reviewed backend image, or against the
// isolated checkout fixture. Never run as part of application startup.
const { MikroORM } = require("@medusajs/framework/mikro-orm/postgresql")
const { Migrator } = require("@medusajs/framework/mikro-orm/migrations")
const path = require("node:path")

async function migrate() {
  if (process.env.NEWSIS_SCHEMA !== "centre-v1" || !process.env.DATABASE_URL) throw Error("Explicit operator scope required")
  const migrationsList = [
    ["storefront", "Migration20261227154120"],
    ["centre-media", "Migration20261227154240"],
  ].map(([module, name]) => ({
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
      const rows = await db.execute("select name from mikro_orm_migrations where name in (?, ?)", migrationsList.map(m=>m.name))
      const tables = await db.execute("select table_name from information_schema.tables where table_schema='public' and table_name in ('centre_asset','storefront_access','storefront_revision')")
      if (tables.length === 0 && rows.length === 0) return false
      if (tables.length !== 3 || rows.length !== 2) throw Error("Partial or conflicting Centre schema. Reconcile before continuing.")
      return true
    }
    if (!await ledger()) {
      const pending = await orm.migrator.getPendingMigrations()
      if (pending.length !== 2 || pending.some(m=>!migrationsList.some(x=>x.name===m.name))) throw Error("Unexpected migration plan")
      await orm.migrator.up()
      if (!await ledger()) throw Error("Centre schema verification failed")
    }
    console.log("Storefront Centre schema verified")
  } finally {
    await orm.close(true)
  }
}
migrate().catch(error=>{ console.error("Centre migration failed",error.name,error.code || "verify operator logs");process.exitCode=1 })
