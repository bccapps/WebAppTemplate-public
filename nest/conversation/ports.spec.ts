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
import { DEFAULT_PARTICIPANT_RULE, conversationUserOfParticipant } from './tickets/ticketPorts';

describe('ports and options', () => {
  it('binds a step-up proof to the ticket by BOTH parts of its key: the purpose names the conversation and the id, unambiguously', () => {
    expect(stepUpPurposeOf('q:a:1', 'abc')).toBe('conversation.ticket:5:q:a:1:abc');
    expect(stepUpPurposeOf('q:a:1', 'abc')).not.toBe(stepUpPurposeOf('q:a:1', 'abd'));
    // The same ticket id in two conversations is two purposes.
    expect(stepUpPurposeOf('q:a:1', 'abc')).not.toBe(stepUpPurposeOf('q:a:2', 'abc'));
    // Both ids may contain ':': `q:a` + `b:c` and `q:a:b` + `c` must never share a purpose.
    expect(stepUpPurposeOf('q:a', 'b:c')).not.toBe(stepUpPurposeOf('q:a:b', 'c'));
  });

  it('names an account in the core and back by one rule (u:<id> by default), and refuses at setup a rule whose inverse is wrong', () => {
    expect(DEFAULT_PARTICIPANT_RULE.idOf(7)).toBe('u:7');
    expect(DEFAULT_PARTICIPANT_RULE.userOf('u:7')).toBe(7);
    for (const other of ['u:0', 'u:07', 'u:-1', 'agent:7', 'u:7x', '']) expect(conversationUserOfParticipant(other)).toBeNull();
    class Directory { async isActive(): Promise<boolean> { return true; } async isAdmin(): Promise<boolean> { return false; } }
    const own = { idOf: (id: number) => `member-${id}`, userOf: (participant: string) => (participant.startsWith('member-') ? Number(participant.slice(7)) : null) };
    expect(resolveConversationOptions({ directory: Directory, participants: own }).participants).toBe(own);
    expect(() => resolveConversationOptions({ directory: Directory, participants: { idOf: own.idOf, userOf: () => 1 } })).toThrow(/participants\.userOf/);
    expect(() => resolveConversationOptions({ directory: Directory, participants: { idOf: own.idOf, userOf: () => { throw new Error('boom'); } } })).toThrow(/participants\.userOf/);
  });

  it('applies the defaults: background on, the kit\'s tickets unless the app has a store of its own', () => {
    class Directory { async isActive(): Promise<boolean> { return true; } async isAdmin(): Promise<boolean> { return false; } }
    class Store { async write(): Promise<never> { throw new Error('unused'); } async read(): Promise<null> { return null; } }
    expect(resolveConversationOptions({ directory: Directory })).toEqual({ background: true, kitTickets: true, tickets: null, participants: DEFAULT_PARTICIPANT_RULE });
    expect(resolveConversationOptions({ directory: Directory, background: false, ticketStore: Store })).toEqual({ background: false, kitTickets: false, tickets: null, participants: DEFAULT_PARTICIPANT_RULE });
  });
});
