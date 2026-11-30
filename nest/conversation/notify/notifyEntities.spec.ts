/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The schema of the notification lot: four new tables, portable column types only (Postgres AND SQLite), instants in bigint milliseconds, the unique keys the code relies on,
// and the reference DDL fragments (`ddl/*.notify.*.sql`) that an app in `migrations` / `manual` mode applies (CONVERSATION_WRITE_NOTIFY_DDL=1 rewrites them).

import { describe, expect, it } from '@jest/globals';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { newSchemaName, openDatabase, POSTGRES_URL } from '../testing/conversationHarness';
import { CONVERSATION_NOTIFY_ENTITIES } from './notifyEntities';

describe('notification entities', () => {
  const dataSource = new DataSource({ type: 'postgres', entities: CONVERSATION_NOTIFY_ENTITIES });
  (dataSource as unknown as { buildMetadatas(): Promise<void> }).buildMetadatas();
  const meta = (name: string) => dataSource.getMetadata(CONVERSATION_NOTIFY_ENTITIES.find((entity) => dataSource.getMetadata(entity).tableName === name) as Function);

  it('four new tables, all of the account (user_id)', () => {
    expect(CONVERSATION_NOTIFY_ENTITIES.map((entity) => dataSource.getMetadata(entity).tableName).sort()).toEqual(['conv_notice', 'conv_notify_target', 'conv_user_pref', 'conv_webpush_subscription']);
    for (const entity of CONVERSATION_NOTIFY_ENTITIES) expect(dataSource.getMetadata(entity).columns.some((column) => column.databaseName === 'user_id')).toBe(true);
  });

  it('uses portable column types only, and instants are bigint milliseconds (no timestamp, no jsonb, no boolean)', () => {
    for (const entity of CONVERSATION_NOTIFY_ENTITIES) {
      for (const column of dataSource.getMetadata(entity).columns) {
        expect(['integer', 'varchar', 'text', 'bigint']).toContain(String(column.type));
        if (/_at$/.test(column.databaseName)) expect(String(column.type)).toBe('bigint');
      }
    }
  });

  it('the keys the code relies on are unique: one endpoint per browser, one preference row and one target per (person, channel), one box entry per (person, dedupKey)', () => {
    const unique = (table: string): string[][] => meta(table).indices.filter((index) => index.isUnique).map((index) => index.columns.map((column) => column.databaseName));
    expect(unique('conv_webpush_subscription')).toEqual([['endpoint']]);
    expect(unique('conv_notice')).toEqual([['user_id', 'dedup_key']]);
    expect(meta('conv_user_pref').primaryColumns.map((column) => column.databaseName)).toEqual(['user_id']);
    expect(meta('conv_notify_target').primaryColumns.map((column) => column.databaseName)).toEqual(['user_id', 'channel']);
  });

  it('holds no secret column: the VAPID private key and a webhook\'s key are references (or absent), never values', () => {
    const columns = CONVERSATION_NOTIFY_ENTITIES.flatMap((entity) => dataSource.getMetadata(entity).columns.map((column) => column.databaseName));
    expect(columns.filter((name) => /secret|private|token|password|signing/.test(name))).toEqual(['secret_ref']);
  });
});

const hasDriver = ((): boolean => {
  try {
    require.resolve('better-sqlite3');
    return true;
  } catch {
    return false;
  }
})();

const sqliteFile = join(__dirname, 'ddl', 'conversation.notify.sqlite.sql');
const postgresFile = join(__dirname, 'ddl', 'conversation.notify.postgres.sql');

(hasDriver ? describe : describe.skip)('notification reference DDL — SQLite', () => {
  it('matches the entities (CONVERSATION_WRITE_NOTIFY_DDL=1 rewrites it)', async () => {
    const dataSource = new DataSource({ type: 'better-sqlite3', database: ':memory:', entities: CONVERSATION_NOTIFY_ENTITIES, synchronize: true });
    await dataSource.initialize();
    const rows: Array<{ sql: string }> = await dataSource.query("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type DESC, name");
    await dataSource.destroy();
    const ddl = `-- Reference DDL of the notification lot of the conversation module (SQLite), generated from the entities by notifyEntities.spec.ts. Every table is new.\n\n${rows.map((row) => `${row.sql};`).join('\n\n')}\n`;
    if (process.env.CONVERSATION_WRITE_NOTIFY_DDL === '1') writeFileSync(sqliteFile, ddl);
    expect(readFileSync(sqliteFile, 'utf8')).toBe(ddl);
  });
});

// With a THROWAWAY Postgres (`CONVERSATION_TEST_PG_URL`): the statements TypeORM runs on an empty schema are the reference DDL; the schema name is removed.
(POSTGRES_URL ? describe : describe.skip)('notification reference DDL — Postgres, against a real server', () => {
  it('matches the entities (CONVERSATION_WRITE_NOTIFY_DDL=1 rewrites it)', async () => {
    const schema = newSchemaName();
    const admin = await openDatabase({ type: 'postgres', url: POSTGRES_URL as string, schema }, []);
    const fresh = new DataSource({ type: 'postgres', url: POSTGRES_URL, schema, entities: CONVERSATION_NOTIFY_ENTITIES, synchronize: false });
    await fresh.initialize();
    const queries = (await fresh.driver.createSchemaBuilder().log()).upQueries.map((query) => query.query.split(`"${schema}".`).join(''));
    queries.sort((a, b) => Number(!a.startsWith('CREATE TABLE')) - Number(!b.startsWith('CREATE TABLE')) || a.localeCompare(b));
    await fresh.destroy();
    await admin.close();
    const ddl = `-- Reference DDL of the notification lot of the conversation module (Postgres), generated from the entities by notifyEntities.spec.ts. Every table is new.\n\n${queries.map((query) => `${query};`).join('\n\n')}\n`;
    if (process.env.CONVERSATION_WRITE_NOTIFY_DDL === '1') writeFileSync(postgresFile, ddl);
    expect(readFileSync(postgresFile, 'utf8')).toBe(ddl);
  });
});
