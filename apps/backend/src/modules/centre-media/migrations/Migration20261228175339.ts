import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20261228175339 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "centre_image_setting" ("id" text not null, "revision" integer not null, "actor" text not null, "options" jsonb not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "centre_image_setting_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_centre_image_setting_revision_unique" ON "centre_image_setting" ("revision") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_centre_image_setting_deleted_at" ON "centre_image_setting" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "centre_image_setting";`);
  }

}
