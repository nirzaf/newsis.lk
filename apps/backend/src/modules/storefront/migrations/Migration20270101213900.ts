import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20270101213900 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "storefront_social_post" ("id" text not null, "idempotency_key" text not null, "offer_id" text not null, "channel" text not null, "status" text not null, "caption" text not null, "media_url" text null, "link_url" text null, "external_id" text null, "external_url" text null, "error" text null, "attempts" integer not null default 0, "actor" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "storefront_social_post_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_storefront_social_post_idempotency_key_unique" ON "storefront_social_post" ("idempotency_key") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_storefront_social_post_deleted_at" ON "storefront_social_post" ("deleted_at") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_storefront_social_post_offer_id_channel" ON "storefront_social_post" ("offer_id", "channel") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "storefront_social_post" cascade;`);
  }

}
