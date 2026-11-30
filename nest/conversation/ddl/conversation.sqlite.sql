-- Reference DDL of the conversation module (SQLite), generated from the entities by ddl.spec.ts. Every table is new.

CREATE TABLE "conv_card_handle" ("id" varchar(36) PRIMARY KEY NOT NULL, "handle" varchar(16) NOT NULL, "conversation_id" varchar(256) NOT NULL, "kind" varchar(12) NOT NULL, "card_ref" varchar(256) NOT NULL, "part_index" integer, "channel" varchar(32) NOT NULL, "instance" varchar(64) NOT NULL DEFAULT (''), "user_id" integer, "account_ref" varchar(64) NOT NULL, "chat_ref" varchar(64) NOT NULL, "message_refs" text NOT NULL, "expires_at" bigint NOT NULL, "created_at" bigint NOT NULL);

CREATE TABLE "conv_channel_link" ("id" varchar(36) PRIMARY KEY NOT NULL, "channel" varchar(32) NOT NULL, "instance" varchar(64) NOT NULL, "user_id" integer NOT NULL, "sender_ref" varchar(64) NOT NULL, "address" varchar(64) NOT NULL, "label" varchar(64), "source" varchar(12) NOT NULL, "created_at" bigint NOT NULL);

CREATE TABLE "conv_connector_state" ("channel" varchar(32) NOT NULL, "instance" varchar(64) NOT NULL, "poll_offset" bigint, "lease_owner" varchar(36), "lease_until" bigint NOT NULL DEFAULT (0), "failures" integer NOT NULL DEFAULT (0), "last_code" varchar(48), "last_polled_at" bigint, "last_update_at" bigint, "updated_at" bigint NOT NULL, PRIMARY KEY ("channel", "instance"));

CREATE TABLE "conv_conversation" ("conversation_id" varchar(256) PRIMARY KEY NOT NULL, "retain_until" bigint, "created_at" bigint NOT NULL);

CREATE TABLE "conv_conversation_account" ("conversation_id" varchar(256) NOT NULL, "user_id" integer NOT NULL, "created_at" bigint NOT NULL, PRIMARY KEY ("conversation_id", "user_id"));

CREATE TABLE "conv_delivery" ("id" varchar(36) PRIMARY KEY NOT NULL, "channel" varchar(32) NOT NULL, "instance" varchar(64) NOT NULL DEFAULT (''), "recipient" varchar(256) NOT NULL, "delivery_key" varchar(256) NOT NULL, "state" varchar(12) NOT NULL, "owner" varchar(36) NOT NULL, "reserved_until" bigint NOT NULL, "user_id" integer, "sent_refs" text NOT NULL, "created_at" bigint NOT NULL, "updated_at" bigint NOT NULL);

CREATE TABLE "conv_link_code" ("id" varchar(36) PRIMARY KEY NOT NULL, "channel" varchar(32) NOT NULL, "instance" varchar(64) NOT NULL, "user_id" integer NOT NULL, "code_hash" varchar(64) NOT NULL, "created_at" bigint NOT NULL, "expires_at" bigint NOT NULL, "used_at" bigint, "outcome" varchar(16));

CREATE TABLE "conv_message_ref" ("id" varchar(36) PRIMARY KEY NOT NULL, "channel" varchar(32) NOT NULL, "instance" varchar(64) NOT NULL, "ref" varchar(64) NOT NULL, "conversation_id" varchar(256) NOT NULL, "subject" varchar(256) NOT NULL DEFAULT (''), "user_id" integer, "created_at" bigint NOT NULL);

CREATE TABLE "conv_user_channel" ("user_id" integer NOT NULL, "channel" varchar(32) NOT NULL, "enabled" integer NOT NULL DEFAULT (0), "admin_disabled" integer NOT NULL DEFAULT (0), "position" integer NOT NULL DEFAULT (0), "created_at" bigint NOT NULL, "updated_at" bigint NOT NULL, PRIMARY KEY ("user_id", "channel"));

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

CREATE INDEX "IDX_vcc_snapshot_wake" ON "vcc_conversation_snapshot" ("wake_at") ;

CREATE UNIQUE INDEX "UQ_conv_card_handle_binding" ON "conv_card_handle" ("handle", "channel", "instance", "account_ref", "chat_ref") ;

CREATE UNIQUE INDEX "UQ_conv_channel_link_sender" ON "conv_channel_link" ("channel", "instance", "sender_ref") ;

CREATE UNIQUE INDEX "UQ_conv_delivery_key" ON "conv_delivery" ("channel", "instance", "recipient", "delivery_key") ;

CREATE UNIQUE INDEX "UQ_conv_link_code_hash" ON "conv_link_code" ("code_hash") ;

CREATE UNIQUE INDEX "UQ_conv_message_ref" ON "conv_message_ref" ("channel", "instance", "ref") ;

CREATE UNIQUE INDEX "UQ_vcc_ticket_correlation" ON "vcc_ticket" ("conversation_id", "source", "correlation_id") ;
