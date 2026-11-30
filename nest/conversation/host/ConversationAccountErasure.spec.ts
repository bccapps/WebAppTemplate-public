/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACCOUNT_ERASURE_PARTICIPANT, ACCOUNT_PURGE_PARTICIPANT } from '../../common/types/ExtensionPoints';
import { ConversationAccountErasure, CONVERSATION_PURGE_COLUMN_RULES } from './ConversationAccountErasure';

describe('ConversationAccountErasure (discovery by `user`)', () => {
  it('is marked as an erasure participant and an account purge participant, so `user` finds it without importing the module', () => {
    expect(Reflect.getMetadata(ACCOUNT_ERASURE_PARTICIPANT, ConversationAccountErasure)).toBe(true);
    expect(Reflect.getMetadata(ACCOUNT_PURGE_PARTICIPANT, ConversationAccountErasure)).toBe(true);
  });

  it('names itself `conversation` and deletes (never nulls) the user_id of both host tables on a purge', () => {
    const erasure = new ConversationAccountErasure(null as never, null as never);
    expect([erasure.erasureKey, erasure.purgeKey]).toEqual(['conversation', 'conversation']);
    expect(CONVERSATION_PURGE_COLUMN_RULES.every((rule) => rule.action === 'delete' && rule.column === 'user_id')).toBe(true);
    expect(CONVERSATION_PURGE_COLUMN_RULES.map((rule) => rule.table).sort()).toEqual(['conv_card_handle', 'conv_delivery']);
  });

  // The erasure does not reach the kit's tables yet (no `user_id` on `vcc_conversation_snapshot` / `vcc_ticket`; the retention purge skips a
  // conversation with no ticket). It is a BLOCKER for C3/C6, kept visible in the README. This test fails the day the gap is closed (the rules or
  // the README must then change together), and fails if the README stops saying it while the gap stands.
  it('keeps the known erasure gap of the kit tables visible: the README names the blocker while the rules do not reach vcc_* tables', () => {
    const readme = readFileSync(join(__dirname, '..', 'README.md'), 'utf8');
    expect(readme).toMatch(/BLOQUANT avant les vraies conversations de message \(C3 \/ C6\)/);
    expect(readme).toContain('vcc_conversation_snapshot');
    expect(CONVERSATION_PURGE_COLUMN_RULES.some((rule) => rule.table.startsWith('vcc_'))).toBe(false);
  });
});
