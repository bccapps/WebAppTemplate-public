/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import { resolveConversationOptions } from './conversationOptions';
import { stepUpPurposeOf } from './ports';

describe('ports and options', () => {
  it('binds a step-up proof to the ticket: the purpose is conversation.ticket:<id>', () => {
    expect(stepUpPurposeOf('abc')).toBe('conversation.ticket:abc');
    expect(stepUpPurposeOf('abc')).not.toBe(stepUpPurposeOf('abd'));
  });

  it('applies the defaults: background on, the kit\'s tickets unless the app has a store of its own', () => {
    class Directory { async isActive(): Promise<boolean> { return true; } async isAdmin(): Promise<boolean> { return false; } }
    class Store { async write(): Promise<never> { throw new Error('unused'); } async read(): Promise<null> { return null; } }
    expect(resolveConversationOptions({ directory: Directory })).toEqual({ background: true, kitTickets: true });
    expect(resolveConversationOptions({ directory: Directory, background: false, ticketStore: Store })).toEqual({ background: false, kitTickets: false });
  });
});
