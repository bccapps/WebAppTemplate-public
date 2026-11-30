/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, it } from '@jest/globals';
import { describeConversationApiConformance } from '../testing/conversationApi.testkit';
import { newSchemaName, POSTGRES_URL } from '../testing/conversationHarness';

if (POSTGRES_URL) describeConversationApiConformance('Postgres', () => ({ type: 'postgres', url: POSTGRES_URL, schema: newSchemaName() }));
else describe.skip('ConversationApi — Postgres (CONVERSATION_TEST_PG_URL not set)', () => it('skipped', () => undefined));
