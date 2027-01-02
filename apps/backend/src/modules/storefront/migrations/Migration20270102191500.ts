import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20270102191500 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`create table if not exists "storefront_social_connection" ("id" text not null, "status" text not null, "page_id" text null, "page_name" text null, "ig_user_id" text null, "ig_username" text null, "page_token_enc" text null, "user_token_enc" text null, "pending_pages_enc" text null, "token_expires_at" timestamptz null, "actor" text not null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "storefront_social_connection_pkey" primary key ("id"));`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_storefront_social_connection_deleted_at" ON "storefront_social_connection" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "storefront_social_connection" cascade;`);
  }

}
