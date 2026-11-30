/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Runs only when `CONVERSATION_TEST_PG_URL` names a THROWAWAY Postgres: every test gets its own schema, dropped at the end. Skipped otherwise.
import { describe, it } from '@jest/globals';
import { newSchemaName, POSTGRES_URL } from '../testing/conversationHarness';
import { describeMigration } from '../testing/migration.testkit';

if (POSTGRES_URL) describeMigration('Postgres', () => ({ type: 'postgres', url: POSTGRES_URL, schema: newSchemaName() }));
else describe.skip('Telegram data migration — Postgres (CONVERSATION_TEST_PG_URL not set)', () => it('skipped', () => undefined));
