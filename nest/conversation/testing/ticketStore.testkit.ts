/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The conformance suite of the vendored kit (`describeTicketStoreConformance`) on the kit's `TypeOrmTicketStore`, running on THIS module's
// DataSource and tables (`vcc_ticket` as the module registers it): a store the core can run on, on each engine.

import { ConversationCore } from '../core/facade/cjs';
import { initFromDirectory } from '../core/facade/cjs/node';
import { TypeOrmTicketStore } from '../core/kits/nest';
import { describeTicketStoreConformance } from '../core/kits/nest/testing';
import { openDatabase, type HarnessDatabase, type OpenDatabase } from './conversationHarness';

export function describeModuleTicketStore(name: string, database: () => HarnessDatabase): void {
  describeTicketStoreConformance({
    name: `TypeOrmTicketStore on the conversation module's tables, ${name}`,
    core: ConversationCore,
    create: async () => {
      await initFromDirectory();
      const primary: OpenDatabase = await openDatabase(database());
      const others: OpenDatabase[] = [];
      return {
        store: new TypeOrmTicketStore(primary.dataSource),
        // Another worker: its own connection to the same data (a second pool on Postgres; SQLite shares the file-less connection).
        another: async () => {
          if (primary.dataSource.options.type === 'better-sqlite3') return new TypeOrmTicketStore(primary.dataSource);
          const extra = await openSecond(primary);
          others.push(extra);
          return new TypeOrmTicketStore(extra.dataSource);
        },
        dispose: async () => {
          for (const extra of others) await extra.dataSource.destroy();
          await primary.close();
        },
      };
    },
  });
}

/** A second DataSource on the same Postgres schema (no synchronize: the tables exist). */
async function openSecond(primary: OpenDatabase): Promise<{ dataSource: OpenDatabase['dataSource']; close(): Promise<void> }> {
  const { DataSource } = await import('typeorm');
  const options = primary.dataSource.options as unknown as { url: string; schema: string; entities: never[] };
  const dataSource = new DataSource({ type: 'postgres', url: options.url, schema: options.schema, entities: options.entities, synchronize: false });
  await dataSource.initialize();
  return { dataSource, close: () => dataSource.destroy() };
}
