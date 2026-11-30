/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

/**
 * The opt-in table of the core, `vcc_conversation_snapshot`: portable column types (Postgres and SQLite), additive (never part of
 * `INTERACTION_ENTITIES`), and the reference DDL files of the module are the snapshot part of the vendored kit's DDL and give the
 * same SQLite schema as the entity.
 */
import { restoreEngineEnv } from '../testing/sqliteEngineEnv';
import { afterAll, describe, expect, it } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { INTERACTION_ENTITIES } from '../interactionEntities';
import { INTERACTION_CORE_ENTITIES } from './interactionCoreEntities';

afterAll(restoreEngineEnv);

const read = (...parts: string[]): string => readFileSync(join(__dirname, '..', ...parts), 'utf8');
/** Statements of a DDL file that concern the snapshot table. */
const snapshotStatements = (sql: string): string[] => sql.split('\n\n').map((part) => part.trim()).filter((part) => part.length > 0 && !part.startsWith('--') && part.includes('vcc_conversation_snapshot'));
const hasDriver = ((): boolean => {
  try {
    require.resolve('better-sqlite3');
    return true;
  } catch {
    return false;
  }
})();

describe('INTERACTION_CORE_ENTITIES', () => {
  it('is the snapshot table alone, apart from INTERACTION_ENTITIES', () => {
    expect(INTERACTION_CORE_ENTITIES.map((entity) => entity.name)).toEqual(['VccConversationSnapshotEntity']);
    for (const entity of INTERACTION_CORE_ENTITIES) expect(INTERACTION_ENTITIES).not.toContain(entity);
  });

  it('uses portable types only on Postgres and on SQLite, and names the table vcc_conversation_snapshot', async () => {
    const allowed = ['varchar', 'character varying', 'text', 'integer', 'bigint'];
    const sources = [
      new DataSource({ type: 'postgres', entities: INTERACTION_CORE_ENTITIES }),
      new DataSource({ type: 'better-sqlite3', database: ':memory:', entities: INTERACTION_CORE_ENTITIES }),
    ];
    for (const dataSource of sources) {
      await (dataSource as unknown as { buildMetadatas(): Promise<void> }).buildMetadatas();
      const metadata = dataSource.getMetadata(INTERACTION_CORE_ENTITIES[0]);
      expect(metadata.tableName).toBe('vcc_conversation_snapshot');
      for (const column of metadata.columns) expect(allowed).toContain(String(column.type));
      expect(metadata.primaryColumns.map((column) => column.databaseName)).toEqual(['conversation_id']);
    }
  });
});

describe('reference DDL of the snapshot table', () => {
  it('is the snapshot part of the vendored kit DDL (Postgres and SQLite): same statements, nothing about vcc_ticket', () => {
    for (const engine of ['postgres', 'sqlite']) {
      const own = snapshotStatements(read('ddl', `vcc.snapshot.${engine}.sql`));
      expect(own).toHaveLength(2);
      expect(own).toEqual(snapshotStatements(read('core', 'kits', 'nest', 'ddl', `vcc.${engine}.sql`)));
      expect(read('ddl', `vcc.snapshot.${engine}.sql`)).not.toContain('vcc_ticket');
    }
  });

  (hasDriver ? it : it.skip)('executed on SQLite gives the schema TypeORM synchronizes from the entity', async () => {
    const catalog = async (database: DataSource): Promise<Array<{ type: string; name: string; sql: string }>> =>
      (await database.query("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type DESC, name")) as Array<{ type: string; name: string; sql: string }>;
    const normalize = (sql: string): string => sql.replace(/\s+/g, ' ').replace(/ \)/g, ')').replace(/"IDX_[0-9a-f]{40}"/g, '"IDX"').trim();
    const synced = new DataSource({ type: 'better-sqlite3', database: ':memory:', entities: INTERACTION_CORE_ENTITIES, synchronize: true });
    await synced.initialize();
    const fromEntity = (await catalog(synced)).map((row) => normalize(row.sql));
    await synced.destroy();
    const manual = new DataSource({ type: 'better-sqlite3', database: ':memory:', entities: [], synchronize: false });
    await manual.initialize();
    for (const statement of snapshotStatements(read('ddl', 'vcc.snapshot.sqlite.sql'))) await manual.query(statement.replace(/;$/, ''));
    const fromFile = (await catalog(manual)).map((row) => normalize(row.sql));
    await manual.destroy();
    expect(fromFile).toEqual(fromEntity);
  });
});
