-- Reference DDL of the conversation module (SQLite), generated from the entities by ddl.spec.ts. Every table is new.

CREATE TABLE "conv_card_handle" ("id" varchar(36) PRIMARY KEY NOT NULL, "handle" varchar(16) NOT NULL, "conversation_id" varchar(256) NOT NULL, "kind" varchar(12) NOT NULL, "card_ref" varchar(256) NOT NULL, "part_index" integer, "channel" varchar(32) NOT NULL, "instance" varchar(64) NOT NULL DEFAULT (''), "user_id" integer, "account_ref" varchar(64) NOT NULL, "chat_ref" varchar(64) NOT NULL, "message_refs" text NOT NULL, "expires_at" bigint NOT NULL, "created_at" bigint NOT NULL);

CREATE TABLE "conv_channel_link" ("id" varchar(36) PRIMARY KEY NOT NULL, "channel" varchar(32) NOT NULL, "instance" varchar(64) NOT NULL, "user_id" integer NOT NULL, "sender_ref" varchar(64) NOT NULL, "address" varchar(254) NOT NULL, "label" varchar(320), "source" varchar(12) NOT NULL, "created_at" bigint NOT NULL, "last_inbound_at" bigint);

CREATE TABLE "conv_connector_state" ("channel" varchar(32) NOT NULL, "instance" varchar(64) NOT NULL, "poll_offset" bigint, "poll_token" varchar(512), "lease_owner" varchar(36), "lease_until" bigint NOT NULL DEFAULT (0), "failures" integer NOT NULL DEFAULT (0), "last_code" varchar(48), "last_polled_at" bigint, "last_update_at" bigint, "challenge_at" bigint, "updated_at" bigint NOT NULL, PRIMARY KEY ("channel", "instance"));

CREATE TABLE "conv_conversation" ("conversation_id" varchar(256) PRIMARY KEY NOT NULL, "retain_until" bigint, "created_at" bigint NOT NULL);

CREATE TABLE "conv_conversation_account" ("conversation_id" varchar(256) NOT NULL, "user_id" integer NOT NULL, "created_at" bigint NOT NULL, PRIMARY KEY ("conversation_id", "user_id"));

CREATE TABLE "conv_delivery" ("id" varchar(36) PRIMARY KEY NOT NULL, "channel" varchar(32) NOT NULL, "instance" varchar(64) NOT NULL DEFAULT (''), "recipient" varchar(256) NOT NULL, "delivery_key" varchar(256) NOT NULL, "state" varchar(12) NOT NULL, "owner" varchar(36) NOT NULL, "reserved_until" bigint NOT NULL, "user_id" integer, "sent_refs" text NOT NULL, "created_at" bigint NOT NULL, "updated_at" bigint NOT NULL);

CREATE TABLE "conv_link_code" ("id" varchar(36) PRIMARY KEY NOT NULL, "channel" varchar(32) NOT NULL, "instance" varchar(64) NOT NULL, "user_id" integer NOT NULL, "code_hash" varchar(64) NOT NULL, "created_at" bigint NOT NULL, "expires_at" bigint NOT NULL, "used_at" bigint, "outcome" varchar(16));

CREATE TABLE "conv_message_ref" ("id" varchar(36) PRIMARY KEY NOT NULL, "channel" varchar(32) NOT NULL, "instance" varchar(64) NOT NULL, "ref" varchar(64) NOT NULL, "conversation_id" varchar(256) NOT NULL, "subject" varchar(256) NOT NULL DEFAULT (''), "user_id" integer, "created_at" bigint NOT NULL);

CREATE TABLE "conv_notice" ("id" varchar(36) PRIMARY KEY NOT NULL, "user_id" integer NOT NULL, "notice_type" varchar(128) NOT NULL, "source" varchar(64) NOT NULL, "category" varchar(16) NOT NULL, "priority" varchar(16) NOT NULL, "title" text NOT NULL, "body" text, "url" varchar(512), "data" text, "dedup_key" varchar(128), "external_sent" integer NOT NULL DEFAULT (0), "created_at" bigint NOT NULL, "read_at" bigint);

CREATE TABLE "conv_notify_target" ("user_id" integer NOT NULL, "channel" varchar(32) NOT NULL, "address" varchar(2048) NOT NULL, "secret_ref" varchar(128), "verified" integer NOT NULL DEFAULT (0), "created_at" bigint NOT NULL, "updated_at" bigint NOT NULL, PRIMARY KEY ("user_id", "channel"));

CREATE TABLE "conv_user_channel" ("user_id" integer NOT NULL, "channel" varchar(32) NOT NULL, "enabled" integer NOT NULL DEFAULT (0), "admin_disabled" integer NOT NULL DEFAULT (0), "position" integer NOT NULL DEFAULT (0), "created_at" bigint NOT NULL, "updated_at" bigint NOT NULL, PRIMARY KEY ("user_id", "channel"));

CREATE TABLE "conv_user_pref" ("user_id" integer PRIMARY KEY NOT NULL, "quiet_start" varchar(5), "quiet_end" varchar(5), "timezone" varchar(64) NOT NULL DEFAULT ('UTC'), "critical_bypass" integer NOT NULL DEFAULT (1), "routing" text, "inapp_display" varchar(16), "created_at" bigint NOT NULL, "updated_at" bigint NOT NULL);

CREATE TABLE "conv_webpush_subscription" ("id" varchar(36) PRIMARY KEY NOT NULL, "user_id" integer NOT NULL, "endpoint" varchar(2048) NOT NULL, "p256dh" varchar(128) NOT NULL, "auth" varchar(64) NOT NULL, "user_agent" varchar(256), "created_at" bigint NOT NULL, "last_used_at" bigint);

CREATE TABLE "vcc_conversation_snapshot" ("conversation_id" varchar(256) PRIMARY KEY NOT NULL, "core_api" integer NOT NULL, "core_version" varchar(64) NOT NULL, "snapshot" text NOT NULL, "last_t" bigint NOT NULL, "wake_at" bigint, "lease_owner" varchar(64), "lease_until" bigint, "revision" integer NOT NULL, "updated_at" bigint NOT NULL);

CREATE TABLE "vcc_ticket" ("conversation_id" varchar(256) NOT NULL, "id" varchar(256) NOT NULL, "source" varchar(256) NOT NULL, "correlation_id" varchar(256) NOT NULL, "status" varchar(16) NOT NULL, "expires_at" bigint NOT NULL, "claim_kind" varchar(16), "claim_until" bigint, "dispatch_state" varchar(16) NOT NULL, "dispatch_attempts" integer NOT NULL, "dispatch_next_at" bigint, "body" text NOT NULL, PRIMARY KEY ("conversation_id", "id"));

CREATE INDEX "IDX_conv_card_handle_expires" ON "conv_card_handle" ("expires_at") ;

CREATE INDEX "IDX_conv_card_handle_user" ON "conv_card_handle" ("user_id") ;

CREATE INDEX "IDX_conv_channel_link_ref" ON "conv_channel_link" ("channel", "sender_ref") ;

CREATE INDEX "IDX_conv_channel_link_user" ON "conv_channel_link" ("user_id", "channel") ;

CREATE INDEX "IDX_conv_conversation_account_user" ON "conv_conversation_account" ("user_id") ;

CREATE INDEX "IDX_conv_conversation_retain" ON "conv_conversation" ("retain_until") ;

CREATE INDEX "IDX_conv_delivery_updated" ON "conv_delivery" ("updated_at") ;

CREATE INDEX "IDX_conv_delivery_user" ON "conv_delivery" ("user_id") ;

CREATE INDEX "IDX_conv_link_code_expires" ON "conv_link_code" ("expires_at") ;

CREATE INDEX "IDX_conv_link_code_user" ON "conv_link_code" ("user_id", "channel", "instance") ;

CREATE INDEX "IDX_conv_message_ref_created" ON "conv_message_ref" ("created_at") ;

CREATE INDEX "IDX_conv_message_ref_user" ON "conv_message_ref" ("user_id") ;

CREATE INDEX "IDX_conv_notice_created" ON "conv_notice" ("created_at") ;

CREATE INDEX "IDX_conv_notice_user_created" ON "conv_notice" ("user_id", "created_at") ;

CREATE INDEX "IDX_conv_webpush_user" ON "conv_webpush_subscription" ("user_id") ;

CREATE INDEX "IDX_vcc_snapshot_wake" ON "vcc_conversation_snapshot" ("wake_at") ;

CREATE UNIQUE INDEX "UQ_conv_card_handle_binding" ON "conv_card_handle" ("handle", "channel", "instance", "account_ref", "chat_ref") ;

CREATE UNIQUE INDEX "UQ_conv_channel_link_sender" ON "conv_channel_link" ("channel", "instance", "sender_ref") ;

CREATE UNIQUE INDEX "UQ_conv_delivery_key" ON "conv_delivery" ("channel", "instance", "recipient", "delivery_key") ;

CREATE UNIQUE INDEX "UQ_conv_link_code_hash" ON "conv_link_code" ("code_hash") ;

CREATE UNIQUE INDEX "UQ_conv_message_ref" ON "conv_message_ref" ("channel", "instance", "ref") ;

CREATE UNIQUE INDEX "UQ_conv_notice_user_dedup" ON "conv_notice" ("user_id", "dedup_key") ;

CREATE UNIQUE INDEX "UQ_conv_webpush_endpoint" ON "conv_webpush_subscription" ("endpoint") ;

CREATE UNIQUE INDEX "UQ_vcc_ticket_correlation" ON "vcc_ticket" ("conversation_id", "source", "correlation_id") ;
