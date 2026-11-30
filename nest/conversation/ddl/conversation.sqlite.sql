-- Reference DDL of the conversation module (SQLite), generated from the entities by ddl.spec.ts. Every table is new.

CREATE TABLE "conv_card_handle" ("id" varchar(36) PRIMARY KEY NOT NULL, "handle" varchar(16) NOT NULL, "conversation_id" varchar(256) NOT NULL, "kind" varchar(12) NOT NULL, "card_ref" varchar(256) NOT NULL, "part_index" integer, "channel" varchar(32) NOT NULL, "instance" varchar(64) NOT NULL DEFAULT (''), "user_id" integer, "account_ref" varchar(64) NOT NULL, "chat_ref" varchar(64) NOT NULL, "message_refs" text NOT NULL, "expires_at" bigint NOT NULL, "created_at" bigint NOT NULL);

CREATE TABLE "conv_delivery" ("id" varchar(36) PRIMARY KEY NOT NULL, "channel" varchar(32) NOT NULL, "instance" varchar(64) NOT NULL DEFAULT (''), "recipient" varchar(256) NOT NULL, "delivery_key" varchar(256) NOT NULL, "state" varchar(12) NOT NULL, "owner" varchar(36) NOT NULL, "reserved_until" bigint NOT NULL, "user_id" integer, "sent_refs" text NOT NULL, "created_at" bigint NOT NULL, "updated_at" bigint NOT NULL);

CREATE TABLE "vcc_conversation_snapshot" ("conversation_id" varchar(256) PRIMARY KEY NOT NULL, "core_api" integer NOT NULL, "core_version" varchar(64) NOT NULL, "snapshot" text NOT NULL, "last_t" bigint NOT NULL, "wake_at" bigint, "lease_owner" varchar(64), "lease_until" bigint, "revision" integer NOT NULL, "updated_at" bigint NOT NULL);

CREATE TABLE "vcc_ticket" ("conversation_id" varchar(256) NOT NULL, "id" varchar(256) NOT NULL, "source" varchar(256) NOT NULL, "correlation_id" varchar(256) NOT NULL, "status" varchar(16) NOT NULL, "expires_at" bigint NOT NULL, "claim_kind" varchar(16), "claim_until" bigint, "dispatch_state" varchar(16) NOT NULL, "dispatch_attempts" integer NOT NULL, "dispatch_next_at" bigint, "body" text NOT NULL, PRIMARY KEY ("conversation_id", "id"));

CREATE INDEX "IDX_conv_card_handle_expires" ON "conv_card_handle" ("expires_at") ;

CREATE INDEX "IDX_conv_card_handle_user" ON "conv_card_handle" ("user_id") ;

CREATE INDEX "IDX_conv_delivery_updated" ON "conv_delivery" ("updated_at") ;

CREATE INDEX "IDX_conv_delivery_user" ON "conv_delivery" ("user_id") ;

CREATE INDEX "IDX_vcc_snapshot_wake" ON "vcc_conversation_snapshot" ("wake_at") ;

CREATE UNIQUE INDEX "UQ_conv_card_handle_binding" ON "conv_card_handle" ("handle", "channel", "instance", "account_ref", "chat_ref") ;

CREATE UNIQUE INDEX "UQ_conv_delivery_key" ON "conv_delivery" ("channel", "instance", "recipient", "delivery_key") ;

CREATE UNIQUE INDEX "UQ_vcc_ticket_correlation" ON "vcc_ticket" ("conversation_id", "source", "correlation_id") ;
