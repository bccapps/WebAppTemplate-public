/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Runs only when `CONVERSATION_TEST_PG_URL` names a THROWAWAY Postgres (`postgres://user@127.0.0.1:55432/db`): every test gets its own
// schema, dropped at the end. Skipped otherwise.
import { describe, it } from '@jest/globals';
import { describeDeliveryHost } from '../testing/deliveryHost.testkit';
import { newSchemaName, POSTGRES_URL } from '../testing/conversationHarness';

if (POSTGRES_URL) describeDeliveryHost('Postgres', () => ({ type: 'postgres', url: POSTGRES_URL, schema: newSchemaName() }));
else describe.skip('ConversationDeliveryHost — Postgres (CONVERSATION_TEST_PG_URL not set)', () => it('skipped', () => undefined));
