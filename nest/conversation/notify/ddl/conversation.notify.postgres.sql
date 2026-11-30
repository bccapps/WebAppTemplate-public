-- Reference DDL of the notification lot of the conversation module (Postgres), generated from the entities by notifyEntities.spec.ts. Every table is new.

CREATE TABLE "conv_notice" ("id" character varying(36) NOT NULL, "user_id" integer NOT NULL, "notice_type" character varying(128) NOT NULL, "source" character varying(64) NOT NULL, "category" character varying(16) NOT NULL, "priority" character varying(16) NOT NULL, "title" text NOT NULL, "body" text, "url" character varying(512), "data" text, "dedup_key" character varying(128), "external_sent" integer NOT NULL DEFAULT '0', "created_at" bigint NOT NULL, "read_at" bigint, CONSTRAINT "PK_87c1bb64b65c498c8fbf27a8d88" PRIMARY KEY ("id"));

CREATE TABLE "conv_notify_target" ("user_id" integer NOT NULL, "channel" character varying(32) NOT NULL, "address" character varying(2048) NOT NULL, "secret_ref" character varying(128), "verified" integer NOT NULL DEFAULT '0', "created_at" bigint NOT NULL, "updated_at" bigint NOT NULL, CONSTRAINT "PK_a618a3fbc0d6af96ea2c0b72fb6" PRIMARY KEY ("user_id", "channel"));

CREATE TABLE "conv_user_pref" ("user_id" integer NOT NULL, "quiet_start" character varying(5), "quiet_end" character varying(5), "timezone" character varying(64) NOT NULL DEFAULT 'UTC', "critical_bypass" integer NOT NULL DEFAULT '1', "created_at" bigint NOT NULL, "updated_at" bigint NOT NULL, CONSTRAINT "PK_65304d1528fd2ca5af8e36098d0" PRIMARY KEY ("user_id"));

CREATE TABLE "conv_webpush_subscription" ("id" character varying(36) NOT NULL, "user_id" integer NOT NULL, "endpoint" character varying(2048) NOT NULL, "p256dh" character varying(128) NOT NULL, "auth" character varying(64) NOT NULL, "user_agent" character varying(256), "created_at" bigint NOT NULL, "last_used_at" bigint, CONSTRAINT "PK_73ad03b57859522997b58f7b6c6" PRIMARY KEY ("id"));

CREATE INDEX "IDX_conv_notice_created" ON "conv_notice"  ("created_at") ;

CREATE INDEX "IDX_conv_notice_user_created" ON "conv_notice"  ("user_id", "created_at") ;

CREATE INDEX "IDX_conv_webpush_user" ON "conv_webpush_subscription"  ("user_id") ;

CREATE UNIQUE INDEX "UQ_conv_notice_user_dedup" ON "conv_notice"  ("user_id", "dedup_key") ;

CREATE UNIQUE INDEX "UQ_conv_webpush_endpoint" ON "conv_webpush_subscription"  ("endpoint") ;
