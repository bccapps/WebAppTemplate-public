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

  it('names itself `conversation` and deletes (never nulls) the user_id of every host table on a purge', () => {
    const erasure = new ConversationAccountErasure(null as never, null as never, null as never, null as never);
    expect([erasure.erasureKey, erasure.purgeKey]).toEqual(['conversation', 'conversation']);
    expect(CONVERSATION_PURGE_COLUMN_RULES.every((rule) => rule.action === 'delete' && rule.column === 'user_id')).toBe(true);
    expect(CONVERSATION_PURGE_COLUMN_RULES.map((rule) => rule.table).sort()).toEqual(['conv_card_handle', 'conv_conversation_account', 'conv_delivery', 'conv_user_channel']);
  });

  // The blocker of the kit tables is closed (C3a): the README no longer carries it, and it says how the erasure and the retention work. The behaviour
  // itself is proven on both engines by `testing/erasure.testkit.ts`; this guard fails if the blocker note comes back without the rules changing.
  it('the README no longer carries the erasure blocker and documents the erasure and the retention of the kit tables', () => {
    const readme = readFileSync(join(__dirname, '..', 'README.md'), 'utf8');
    expect(readme).not.toMatch(/BLOQUANT avant les vraies conversations/);
    expect(readme).toContain('conv_conversation_account');
    expect(readme).toContain('ConversationRegistry');
    expect(CONVERSATION_PURGE_COLUMN_RULES.some((rule) => rule.table === 'conv_conversation_account')).toBe(true);
  });
});
