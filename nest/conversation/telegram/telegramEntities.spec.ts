/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The Telegram lot's tables: all NEW, portable column types only, the unique keys the services rely on, the personal-data columns named.
import { describe, expect, it } from '@jest/globals';
import { DataSource } from 'typeorm';
import { CONVERSATION_TELEGRAM_ENTITIES } from './telegramEntities';

describe('Telegram lot entities', () => {
  const dataSource = new DataSource({ type: 'postgres', entities: CONVERSATION_TELEGRAM_ENTITIES });
  (dataSource as unknown as { buildMetadatas(): Promise<void> }).buildMetadatas();
  const meta = (name: string) => CONVERSATION_TELEGRAM_ENTITIES.map((entity) => dataSource.getMetadata(entity)).find((metadata) => metadata.tableName === name)!;
  const uniques = (name: string): string[][] => meta(name).indices.filter((index) => index.isUnique).map((index) => index.columns.map((column) => column.databaseName));

  it('four new tables', () => {
    expect(CONVERSATION_TELEGRAM_ENTITIES.map((entity) => dataSource.getMetadata(entity).tableName).sort()).toEqual(['conv_channel_link', 'conv_connector_state', 'conv_link_code', 'conv_message_ref']);
  });

  it('portable column types only, instants as bigint milliseconds (no timestamp, no jsonb, no enum), no reserved word as a column', () => {
    const reserved = new Set(['offset', 'user', 'order', 'group', 'limit', 'default']);
    for (const entity of CONVERSATION_TELEGRAM_ENTITIES) {
      for (const column of dataSource.getMetadata(entity).columns) {
        expect(['integer', 'varchar', 'text', 'bigint']).toContain(String(column.type));
        expect(reserved.has(column.databaseName)).toBe(false);
      }
    }
  });

  it('the keys the services lean on are unique indexes: the poll state per bot, a sender per bot, a code by its hash, a message reference per bot', () => {
    expect(meta('conv_connector_state').primaryColumns.map((column) => column.databaseName)).toEqual(['channel', 'instance']);
    expect(uniques('conv_channel_link')).toEqual([['channel', 'instance', 'sender_ref']]);
    expect(uniques('conv_link_code')).toEqual([['code_hash']]);
    expect(uniques('conv_message_ref')).toEqual([['channel', 'instance', 'ref']]);
  });

  it('every row of a person carries `user_id` (erased with the account), and the clear personal data is named: only the chat id and the handle of a link', () => {
    for (const table of ['conv_channel_link', 'conv_link_code', 'conv_message_ref']) expect(meta(table).columns.map((column) => column.databaseName)).toContain('user_id');
    expect(meta('conv_connector_state').columns.map((column) => column.databaseName)).not.toContain('user_id');
    const linkColumns = meta('conv_channel_link').columns.map((column) => column.databaseName);
    expect(linkColumns).toEqual(expect.arrayContaining(['sender_ref', 'address', 'label']));
    expect(meta('conv_link_code').columns.map((column) => column.databaseName)).not.toContain('code');
  });
});
