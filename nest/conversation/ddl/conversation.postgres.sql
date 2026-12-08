-- Reference DDL of the conversation module (Postgres), generated from the entities by ddl.spec.ts. Every table is new.

CREATE TABLE "conv_card_handle" ("id" character varying(36) NOT NULL, "handle" character varying(16) NOT NULL, "conversation_id" character varying(256) NOT NULL, "kind" character varying(12) NOT NULL, "card_ref" character varying(256) NOT NULL, "part_index" integer, "channel" character varying(32) NOT NULL, "instance" character varying(64) NOT NULL DEFAULT '', "user_id" integer, "account_ref" character varying(64) NOT NULL, "chat_ref" character varying(64) NOT NULL, "message_refs" text NOT NULL, "expires_at" bigint NOT NULL, "created_at" bigint NOT NULL, CONSTRAINT "PK_4eac743175522b7b4325e3f4b78" PRIMARY KEY ("id"));

CREATE TABLE "conv_channel_link" ("id" character varying(36) NOT NULL, "channel" character varying(32) NOT NULL, "instance" character varying(64) NOT NULL, "user_id" integer NOT NULL, "sender_ref" character varying(64) NOT NULL, "address" character varying(254) NOT NULL, "label" character varying(320), "source" character varying(12) NOT NULL, "created_at" bigint NOT NULL, "last_inbound_at" bigint, CONSTRAINT "PK_dd813519e5d05cb253dcbfeadeb" PRIMARY KEY ("id"));

CREATE TABLE "conv_connector_state" ("channel" character varying(32) NOT NULL, "instance" character varying(64) NOT NULL, "poll_offset" bigint, "poll_token" character varying(512), "lease_owner" character varying(36), "lease_until" bigint NOT NULL DEFAULT '0', "failures" integer NOT NULL DEFAULT '0', "last_code" character varying(48), "last_polled_at" bigint, "last_update_at" bigint, "challenge_at" bigint, "updated_at" bigint NOT NULL, CONSTRAINT "PK_4cbba08ae6d05130ee576d42fee" PRIMARY KEY ("channel", "instance"));

CREATE TABLE "conv_conversation_account" ("conversation_id" character varying(256) NOT NULL, "user_id" integer NOT NULL, "created_at" bigint NOT NULL, CONSTRAINT "PK_6543f72e000a7fcabb666929172" PRIMARY KEY ("conversation_id", "user_id"));

CREATE TABLE "conv_conversation" ("conversation_id" character varying(256) NOT NULL, "retain_until" bigint, "created_at" bigint NOT NULL, CONSTRAINT "PK_66080224a87a43106caa8f06eac" PRIMARY KEY ("conversation_id"));

CREATE TABLE "conv_delivery" ("id" character varying(36) NOT NULL, "channel" character varying(32) NOT NULL, "instance" character varying(64) NOT NULL DEFAULT '', "recipient" character varying(256) NOT NULL, "delivery_key" character varying(256) NOT NULL, "state" character varying(12) NOT NULL, "owner" character varying(36) NOT NULL, "reserved_until" bigint NOT NULL, "user_id" integer, "sent_refs" text NOT NULL, "created_at" bigint NOT NULL, "updated_at" bigint NOT NULL, CONSTRAINT "PK_d27f0ea299b952e5f4ab2c3b7de" PRIMARY KEY ("id"));

CREATE TABLE "conv_link_code" ("id" character varying(36) NOT NULL, "channel" character varying(32) NOT NULL, "instance" character varying(64) NOT NULL, "user_id" integer NOT NULL, "code_hash" character varying(64) NOT NULL, "created_at" bigint NOT NULL, "expires_at" bigint NOT NULL, "used_at" bigint, "outcome" character varying(16), CONSTRAINT "PK_0ce1080c2576498be07dd761324" PRIMARY KEY ("id"));

CREATE TABLE "conv_message_ref" ("id" character varying(36) NOT NULL, "channel" character varying(32) NOT NULL, "instance" character varying(64) NOT NULL, "ref" character varying(64) NOT NULL, "conversation_id" character varying(256) NOT NULL, "subject" character varying(256) NOT NULL DEFAULT '', "user_id" integer, "created_at" bigint NOT NULL, CONSTRAINT "PK_6c37c68ed42357a28f20d47b1de" PRIMARY KEY ("id"));

CREATE TABLE "conv_notice" ("id" character varying(36) NOT NULL, "user_id" integer NOT NULL, "notice_type" character varying(128) NOT NULL, "source" character varying(64) NOT NULL, "category" character varying(16) NOT NULL, "priority" character varying(16) NOT NULL, "title" text NOT NULL, "body" text, "url" character varying(512), "data" text, "dedup_key" character varying(128), "external_sent" integer NOT NULL DEFAULT '0', "created_at" bigint NOT NULL, "read_at" bigint, CONSTRAINT "PK_87c1bb64b65c498c8fbf27a8d88" PRIMARY KEY ("id"));

CREATE TABLE "conv_notify_target" ("user_id" integer NOT NULL, "channel" character varying(32) NOT NULL, "address" character varying(2048) NOT NULL, "secret_ref" character varying(128), "verified" integer NOT NULL DEFAULT '0', "created_at" bigint NOT NULL, "updated_at" bigint NOT NULL, CONSTRAINT "PK_a618a3fbc0d6af96ea2c0b72fb6" PRIMARY KEY ("user_id", "channel"));

CREATE TABLE "conv_user_channel" ("user_id" integer NOT NULL, "channel" character varying(32) NOT NULL, "enabled" integer NOT NULL DEFAULT '0', "admin_disabled" integer NOT NULL DEFAULT '0', "position" integer NOT NULL DEFAULT '0', "created_at" bigint NOT NULL, "updated_at" bigint NOT NULL, CONSTRAINT "PK_5b31786db9bfc87e8a48dcb4ed2" PRIMARY KEY ("user_id", "channel"));

CREATE TABLE "conv_user_pref" ("user_id" integer NOT NULL, "quiet_start" character varying(5), "quiet_end" character varying(5), "timezone" character varying(64) NOT NULL DEFAULT 'UTC', "critical_bypass" integer NOT NULL DEFAULT '1', "routing" text, "inapp_display" character varying(16), "created_at" bigint NOT NULL, "updated_at" bigint NOT NULL, CONSTRAINT "PK_65304d1528fd2ca5af8e36098d0" PRIMARY KEY ("user_id"));

CREATE TABLE "conv_webpush_subscription" ("id" character varying(36) NOT NULL, "user_id" integer NOT NULL, "endpoint" character varying(2048) NOT NULL, "p256dh" character varying(128) NOT NULL, "auth" character varying(64) NOT NULL, "user_agent" character varying(256), "created_at" bigint NOT NULL, "last_used_at" bigint, CONSTRAINT "PK_73ad03b57859522997b58f7b6c6" PRIMARY KEY ("id"));

CREATE TABLE "vcc_conversation_snapshot" ("conversation_id" character varying(256) NOT NULL, "core_api" integer NOT NULL, "core_version" character varying(64) NOT NULL, "snapshot" text NOT NULL, "last_t" bigint NOT NULL, "wake_at" bigint, "lease_owner" character varying(64), "lease_until" bigint, "revision" integer NOT NULL, "updated_at" bigint NOT NULL, CONSTRAINT "PK_70deef002ffd5b64e5b1ba11146" PRIMARY KEY ("conversation_id"));

CREATE TABLE "vcc_ticket" ("conversation_id" character varying(256) NOT NULL, "id" character varying(256) NOT NULL, "source" character varying(256) NOT NULL, "correlation_id" character varying(256) NOT NULL, "status" character varying(16) NOT NULL, "expires_at" bigint NOT NULL, "claim_kind" character varying(16), "claim_until" bigint, "dispatch_state" character varying(16) NOT NULL, "dispatch_attempts" integer NOT NULL, "dispatch_next_at" bigint, "body" text NOT NULL, CONSTRAINT "PK_eb3980db05b666f67fa5616c46d" PRIMARY KEY ("conversation_id", "id"));

CREATE INDEX "IDX_conv_card_handle_expires" ON "conv_card_handle"  ("expires_at") ;

CREATE INDEX "IDX_conv_card_handle_user" ON "conv_card_handle"  ("user_id") ;

CREATE INDEX "IDX_conv_channel_link_ref" ON "conv_channel_link"  ("channel", "sender_ref") ;

CREATE INDEX "IDX_conv_channel_link_user" ON "conv_channel_link"  ("user_id", "channel") ;

CREATE INDEX "IDX_conv_conversation_account_user" ON "conv_conversation_account"  ("user_id") ;

CREATE INDEX "IDX_conv_conversation_retain" ON "conv_conversation"  ("retain_until") ;

CREATE INDEX "IDX_conv_delivery_updated" ON "conv_delivery"  ("updated_at") ;

CREATE INDEX "IDX_conv_delivery_user" ON "conv_delivery"  ("user_id") ;

CREATE INDEX "IDX_conv_link_code_expires" ON "conv_link_code"  ("expires_at") ;

CREATE INDEX "IDX_conv_link_code_user" ON "conv_link_code"  ("user_id", "channel", "instance") ;

CREATE INDEX "IDX_conv_message_ref_created" ON "conv_message_ref"  ("created_at") ;

CREATE INDEX "IDX_conv_message_ref_user" ON "conv_message_ref"  ("user_id") ;

CREATE INDEX "IDX_conv_notice_created" ON "conv_notice"  ("created_at") ;

CREATE INDEX "IDX_conv_notice_user_created" ON "conv_notice"  ("user_id", "created_at") ;

CREATE INDEX "IDX_conv_webpush_user" ON "conv_webpush_subscription"  ("user_id") ;

CREATE INDEX "IDX_vcc_snapshot_wake" ON "vcc_conversation_snapshot"  ("wake_at") ;

CREATE UNIQUE INDEX "UQ_conv_card_handle_binding" ON "conv_card_handle"  ("handle", "channel", "instance", "account_ref", "chat_ref") ;

CREATE UNIQUE INDEX "UQ_conv_channel_link_sender" ON "conv_channel_link"  ("channel", "instance", "sender_ref") ;

CREATE UNIQUE INDEX "UQ_conv_delivery_key" ON "conv_delivery"  ("channel", "instance", "recipient", "delivery_key") ;

CREATE UNIQUE INDEX "UQ_conv_link_code_hash" ON "conv_link_code"  ("code_hash") ;

CREATE UNIQUE INDEX "UQ_conv_message_ref" ON "conv_message_ref"  ("channel", "instance", "ref") ;

CREATE UNIQUE INDEX "UQ_conv_notice_user_dedup" ON "conv_notice"  ("user_id", "dedup_key") ;

CREATE UNIQUE INDEX "UQ_conv_webpush_endpoint" ON "conv_webpush_subscription"  ("endpoint") ;

CREATE UNIQUE INDEX "UQ_vcc_ticket_correlation" ON "vcc_ticket"  ("conversation_id", "source", "correlation_id") ;
