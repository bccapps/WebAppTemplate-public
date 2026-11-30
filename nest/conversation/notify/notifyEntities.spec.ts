/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The schema of the notification lot: four new tables, portable column types only (Postgres AND SQLite), instants in bigint milliseconds, the unique keys the code relies on
// (the reference DDL of these tables is part of the module's own `ddl/conversation.{sqlite,postgres}.sql`, compared by `ddl/ddl.spec.ts`).

import { describe, expect, it } from '@jest/globals';
import { DataSource } from 'typeorm';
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
