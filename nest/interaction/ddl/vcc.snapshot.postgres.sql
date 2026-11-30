-- Reference DDL of the conversation core's table `vcc_conversation_snapshot` (Postgres), the part of the vendored kit's DDL
-- (core/kits/nest/ddl/vcc.postgres.sql) the module uses: for apps whose schema mode is « migrations » or « manual » that opt in
-- (`core` option). Checked against that file and against the entity by conversation/interactionCoreEntities.spec.ts.

CREATE TABLE "vcc_conversation_snapshot" ("conversation_id" character varying(256) NOT NULL, "core_api" integer NOT NULL, "core_version" character varying(64) NOT NULL, "snapshot" text NOT NULL, "last_t" bigint NOT NULL, "wake_at" bigint, "lease_owner" character varying(64), "lease_until" bigint, "revision" integer NOT NULL, "updated_at" bigint NOT NULL, CONSTRAINT "PK_70deef002ffd5b64e5b1ba11146" PRIMARY KEY ("conversation_id"));

CREATE INDEX "IDX_vcc_snapshot_wake" ON "vcc_conversation_snapshot"  ("wake_at") ;
