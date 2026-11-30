-- Reference DDL of the conversation module (Postgres), generated from the entities by ddl.spec.ts. Every table is new.

CREATE TABLE "conv_card_handle" ("id" character varying(36) NOT NULL, "handle" character varying(16) NOT NULL, "conversation_id" character varying(256) NOT NULL, "kind" character varying(12) NOT NULL, "card_ref" character varying(256) NOT NULL, "part_index" integer, "channel" character varying(32) NOT NULL, "instance" character varying(64) NOT NULL DEFAULT '', "user_id" integer, "account_ref" character varying(64) NOT NULL, "chat_ref" character varying(64) NOT NULL, "message_refs" text NOT NULL, "expires_at" bigint NOT NULL, "created_at" bigint NOT NULL, CONSTRAINT "PK_4eac743175522b7b4325e3f4b78" PRIMARY KEY ("id"));

CREATE TABLE "conv_delivery" ("id" character varying(36) NOT NULL, "channel" character varying(32) NOT NULL, "instance" character varying(64) NOT NULL DEFAULT '', "recipient" character varying(256) NOT NULL, "delivery_key" character varying(256) NOT NULL, "state" character varying(12) NOT NULL, "owner" character varying(36) NOT NULL, "reserved_until" bigint NOT NULL, "user_id" integer, "sent_refs" text NOT NULL, "created_at" bigint NOT NULL, "updated_at" bigint NOT NULL, CONSTRAINT "PK_d27f0ea299b952e5f4ab2c3b7de" PRIMARY KEY ("id"));

CREATE TABLE "vcc_conversation_snapshot" ("conversation_id" character varying(256) NOT NULL, "core_api" integer NOT NULL, "core_version" character varying(64) NOT NULL, "snapshot" text NOT NULL, "last_t" bigint NOT NULL, "wake_at" bigint, "lease_owner" character varying(64), "lease_until" bigint, "revision" integer NOT NULL, "updated_at" bigint NOT NULL, CONSTRAINT "PK_70deef002ffd5b64e5b1ba11146" PRIMARY KEY ("conversation_id"));

CREATE TABLE "vcc_ticket" ("conversation_id" character varying(256) NOT NULL, "id" character varying(256) NOT NULL, "source" character varying(256) NOT NULL, "correlation_id" character varying(256) NOT NULL, "status" character varying(16) NOT NULL, "expires_at" bigint NOT NULL, "claim_kind" character varying(16), "claim_until" bigint, "dispatch_state" character varying(16) NOT NULL, "dispatch_attempts" integer NOT NULL, "dispatch_next_at" bigint, "body" text NOT NULL, CONSTRAINT "PK_eb3980db05b666f67fa5616c46d" PRIMARY KEY ("conversation_id", "id"));

CREATE INDEX "IDX_conv_card_handle_expires" ON "conv_card_handle"  ("expires_at") ;

CREATE INDEX "IDX_conv_card_handle_user" ON "conv_card_handle"  ("user_id") ;

CREATE INDEX "IDX_conv_delivery_updated" ON "conv_delivery"  ("updated_at") ;

CREATE INDEX "IDX_conv_delivery_user" ON "conv_delivery"  ("user_id") ;

CREATE INDEX "IDX_vcc_snapshot_wake" ON "vcc_conversation_snapshot"  ("wake_at") ;

CREATE UNIQUE INDEX "UQ_conv_card_handle_binding" ON "conv_card_handle"  ("handle", "channel", "instance", "account_ref", "chat_ref") ;

CREATE UNIQUE INDEX "UQ_conv_delivery_key" ON "conv_delivery"  ("channel", "instance", "recipient", "delivery_key") ;

CREATE UNIQUE INDEX "UQ_vcc_ticket_correlation" ON "vcc_ticket"  ("conversation_id", "source", "correlation_id") ;
