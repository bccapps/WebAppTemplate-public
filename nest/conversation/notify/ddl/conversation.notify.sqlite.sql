-- Reference DDL of the notification lot of the conversation module (SQLite), generated from the entities by notifyEntities.spec.ts. Every table is new.

CREATE TABLE "conv_notice" ("id" varchar(36) PRIMARY KEY NOT NULL, "user_id" integer NOT NULL, "notice_type" varchar(128) NOT NULL, "source" varchar(64) NOT NULL, "category" varchar(16) NOT NULL, "priority" varchar(16) NOT NULL, "title" text NOT NULL, "body" text, "url" varchar(512), "data" text, "dedup_key" varchar(128), "external_sent" integer NOT NULL DEFAULT (0), "created_at" bigint NOT NULL, "read_at" bigint);

CREATE TABLE "conv_notify_target" ("user_id" integer NOT NULL, "channel" varchar(32) NOT NULL, "address" varchar(2048) NOT NULL, "secret_ref" varchar(128), "verified" integer NOT NULL DEFAULT (0), "created_at" bigint NOT NULL, "updated_at" bigint NOT NULL, PRIMARY KEY ("user_id", "channel"));

CREATE TABLE "conv_user_pref" ("user_id" integer PRIMARY KEY NOT NULL, "quiet_start" varchar(5), "quiet_end" varchar(5), "timezone" varchar(64) NOT NULL DEFAULT ('UTC'), "critical_bypass" integer NOT NULL DEFAULT (1), "created_at" bigint NOT NULL, "updated_at" bigint NOT NULL);

CREATE TABLE "conv_webpush_subscription" ("id" varchar(36) PRIMARY KEY NOT NULL, "user_id" integer NOT NULL, "endpoint" varchar(2048) NOT NULL, "p256dh" varchar(128) NOT NULL, "auth" varchar(64) NOT NULL, "user_agent" varchar(256), "created_at" bigint NOT NULL, "last_used_at" bigint);

CREATE INDEX "IDX_conv_notice_created" ON "conv_notice" ("created_at") ;

CREATE INDEX "IDX_conv_notice_user_created" ON "conv_notice" ("user_id", "created_at") ;

CREATE INDEX "IDX_conv_webpush_user" ON "conv_webpush_subscription" ("user_id") ;

CREATE UNIQUE INDEX "UQ_conv_notice_user_dedup" ON "conv_notice" ("user_id", "dedup_key") ;

CREATE UNIQUE INDEX "UQ_conv_webpush_endpoint" ON "conv_webpush_subscription" ("endpoint") ;
