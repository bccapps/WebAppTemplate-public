/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The schema of the module: the reference DDL (`ddl/conversation.sqlite.sql`, for apps in `migrations` / `manual` mode) is what TypeORM creates
// from the entities, the Postgres column types are portable ones, every table is new (`vcc_*` of the kit, `conv_*` of the host).
import { describe, expect, it } from '@jest/globals';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { CONVERSATION_ENTITIES, CONVERSATION_ENTITIES_WITHOUT_TICKETS } from '../conversationEntities';
import { newSchemaName, openDatabase, POSTGRES_URL } from '../testing/conversationHarness';

const file = join(__dirname, 'conversation.sqlite.sql');
const hasDriver = ((): boolean => {
  try {
    require.resolve('better-sqlite3');
    return true;
  } catch {
    return false;
  }
})();

(hasDriver ? describe : describe.skip)('conversation reference DDL — SQLite', () => {
  it('matches the entities (CONVERSATION_WRITE_DDL=1 rewrites it)', async () => {
    const dataSource = new DataSource({ type: 'better-sqlite3', database: ':memory:', entities: CONVERSATION_ENTITIES, synchronize: true });
    await dataSource.initialize();
    const rows: Array<{ sql: string }> = await dataSource.query("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type DESC, name");
    await dataSource.destroy();
    const ddl = `-- Reference DDL of the conversation module (SQLite), generated from the entities by ddl.spec.ts. Every table is new.\n\n${rows.map((row) => `${row.sql};`).join('\n\n')}\n`;
    if (process.env.CONVERSATION_WRITE_DDL === '1') writeFileSync(file, ddl);
    expect(readFileSync(file, 'utf8')).toBe(ddl);
  });
});

describe('conversation reference DDL — Postgres', () => {
  const dataSource = new DataSource({ type: 'postgres', entities: CONVERSATION_ENTITIES });
  (dataSource as unknown as { buildMetadatas(): Promise<void> }).buildMetadatas();
  const names = (entities: Function[]): string[] => entities.map((entity) => dataSource.getMetadata(entity).tableName).sort();

  it('fifteen tables, the kit\'s, the host\'s, Telegram\'s and the notifications\'; without the app ticket store, fourteen', () => {
    const host = ['conv_card_handle', 'conv_channel_link', 'conv_connector_state', 'conv_conversation', 'conv_conversation_account', 'conv_delivery', 'conv_link_code', 'conv_message_ref', 'conv_notice', 'conv_notify_target', 'conv_user_channel', 'conv_user_pref', 'conv_webpush_subscription'];
    expect(names(CONVERSATION_ENTITIES)).toEqual([...host, 'vcc_conversation_snapshot', 'vcc_ticket']);
    expect(names(CONVERSATION_ENTITIES_WITHOUT_TICKETS)).toEqual([...host, 'vcc_conversation_snapshot']);
  });

  it('uses portable column types only, and instants are bigint milliseconds (no timestamp, no jsonb)', () => {
    const allowed = ['integer', 'varchar', 'text', 'bigint'];
    for (const entity of CONVERSATION_ENTITIES) for (const column of dataSource.getMetadata(entity).columns) expect(allowed).toContain(String(column.type));
  });

  it('the reservation of a delivery and the binding of a card are unique indexes', () => {
    const unique = (entity: Function): string[][] => dataSource.getMetadata(entity).indices.filter((index) => index.isUnique).map((index) => index.columns.map((column) => column.databaseName));
    expect(unique(CONVERSATION_ENTITIES[2])).toEqual([['channel', 'instance', 'recipient', 'delivery_key']]);
    expect(unique(CONVERSATION_ENTITIES[3])).toEqual([['handle', 'channel', 'instance', 'account_ref', 'chat_ref']]);
  });
});

// With a THROWAWAY Postgres (`CONVERSATION_TEST_PG_URL`): the statements TypeORM runs on an empty schema are the reference DDL
// (`ddl/conversation.postgres.sql`); the schema name is removed so the file applies to any schema.
(POSTGRES_URL ? describe : describe.skip)('conversation reference DDL — Postgres, against a real server', () => {
  it('matches the entities (CONVERSATION_WRITE_DDL=1 rewrites it)', async () => {
    const schema = newSchemaName();
    const { DataSource: Source } = await import('typeorm');
    const admin = await openDatabase({ type: 'postgres', url: POSTGRES_URL as string, schema }, []);
    const fresh = new Source({ type: 'postgres', url: POSTGRES_URL, schema, entities: CONVERSATION_ENTITIES, synchronize: false });
    await fresh.initialize();
    const queries = (await fresh.driver.createSchemaBuilder().log()).upQueries.map((query) => query.query.split(`"${schema}".`).join(''));
    // Tables first (an index needs its table), then by statement: a file that applies in order, whatever the order TypeORM logged.
    queries.sort((a, b) => Number(!a.startsWith('CREATE TABLE')) - Number(!b.startsWith('CREATE TABLE')) || a.localeCompare(b));
    await fresh.destroy();
    await admin.close();
    const ddl = `-- Reference DDL of the conversation module (Postgres), generated from the entities by ddl.spec.ts. Every table is new.\n\n${queries.map((query) => `${query};`).join('\n\n')}\n`;
    const postgresFile = join(__dirname, 'conversation.postgres.sql');
    if (process.env.CONVERSATION_WRITE_DDL === '1') writeFileSync(postgresFile, ddl);
    expect(readFileSync(postgresFile, 'utf8')).toBe(ddl);
  });
});
