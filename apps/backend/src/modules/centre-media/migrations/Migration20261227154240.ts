import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261227154240 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "centre_asset" ("id" text not null, "name" text not null, "alt" text not null, "mime" text not null, "width" integer not null, "height" integer not null, "bytes" integer not null, "duration" real null, "focal_x" integer not null default 50, "focal_y" integer not null default 50, "files" jsonb not null, "revision" integer not null default 1, "created_by" text not null, "updated_by" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "centre_asset_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_centre_asset_deleted_at" ON "centre_asset" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "centre_asset" cascade;`);
  }

}
