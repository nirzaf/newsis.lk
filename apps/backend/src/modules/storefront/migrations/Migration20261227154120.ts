import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261227154120 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "storefront_access" ("id" text not null, "revision" integer not null, "actor" text not null, "subject" text not null, "previous" text not null, "role" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "storefront_access_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_storefront_access_revision_unique" ON "storefront_access" ("revision") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_storefront_access_deleted_at" ON "storefront_access" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_storefront_access_subject_revision" ON "storefront_access" ("subject", "revision") WHERE deleted_at IS NULL;`);

    this.addSql(`create table if not exists "storefront_revision" ("id" text not null, "revision" integer not null, "action" text not null, "actor" text not null, "reason" text not null, "draft" jsonb not null, "live" jsonb not null, "scheduled" jsonb null, "scheduled_at" timestamptz null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "storefront_revision_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_storefront_revision_revision_unique" ON "storefront_revision" ("revision") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_storefront_revision_deleted_at" ON "storefront_revision" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "storefront_access" cascade;`);

    this.addSql(`drop table if exists "storefront_revision" cascade;`);
  }

}
