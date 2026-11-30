/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import { TICKET_HANDLE_MAX, encodeTicketHandle, parseTicketHandle } from './ticketHandle';

const b64 = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');
const handleOf = (conversationId: string, ticketId: string): string => `${b64(conversationId)}.${b64(ticketId)}`;

describe('ticket handle', () => {
  it('is <base64url(conversationId)>.<base64url(ticketId)> and round-trips', () => {
    const ref = { conversationId: 'q:agenthub:3f2c', ticketId: '3f2c1a9e-0000-4000-8000-000000000001' };
    expect(encodeTicketHandle(ref)).toBe(`${b64(ref.conversationId)}.${b64(ref.ticketId)}`);
    expect(parseTicketHandle(encodeTicketHandle(ref))).toEqual(ref);
    expect(parseTicketHandle(encodeTicketHandle({ conversationId: 'conversation-é-日本', ticketId: 'a:b.c_d-e' }))).toEqual({ conversationId: 'conversation-é-日本', ticketId: 'a:b.c_d-e' });
  });

  it('the same ticket id in two conversations is two different handles, and the two parts are never confused', () => {
    expect(encodeTicketHandle({ conversationId: 'q:a', ticketId: 'b:c' })).not.toBe(encodeTicketHandle({ conversationId: 'q:a:b', ticketId: 'c' }));
    expect(encodeTicketHandle({ conversationId: 'q:1', ticketId: 't' })).not.toBe(encodeTicketHandle({ conversationId: 'q:2', ticketId: 't' }));
    expect(parseTicketHandle(encodeTicketHandle({ conversationId: 'q:a', ticketId: 'b:c' }))).toEqual({ conversationId: 'q:a', ticketId: 'b:c' });
  });

  it('refuses everything that is not exactly a handle: shape, alphabet, non-canonical encodings, padding, bad UTF-8', () => {
    const good = handleOf('q:1', 't1');
    expect(parseTicketHandle(good)).not.toBeNull();
    for (const bad of [undefined, null, 12, {}, [], '', '.', 'a', `${good}.x`, `.${b64('t1')}`, `${b64('q:1')}.`, `${b64('q:1')}=.${b64('t1')}`, `${b64('q:1')}.${b64('t1')}=`, 'cTox+.dDE/', 'cTox dDE', '../..', '..', '...']) {
      expect(parseTicketHandle(bad)).toBeNull();
    }
    // `cTox` is 'q:1'; `cTo` + a stray trailing bit pattern decodes to the same bytes but is not canonical.
    expect(parseTicketHandle(`${b64('q:')}.${b64('t1')}`)).not.toBeNull();
    expect(parseTicketHandle(`cTp.${b64('t1')}`)).toBeNull();
    expect(parseTicketHandle(`${Buffer.from([0xff, 0xfe, 0xfd]).toString('base64url')}.${b64('t1')}`)).toBeNull();
  });

  it('refuses ids made only of dots, control characters, an empty part, a ticket id outside the id alphabet, and anything over the bounds', () => {
    expect(parseTicketHandle(handleOf('..', 't1'))).toBeNull();
    expect(parseTicketHandle(handleOf('q:1', '..'))).toBeNull();
    expect(parseTicketHandle(handleOf('.', '.'))).toBeNull();
    expect(parseTicketHandle(handleOf('q:1', '.t'))).not.toBeNull();
    expect(parseTicketHandle(handleOf('q\n1', 't1'))).toBeNull();
    expect(parseTicketHandle(handleOf('q\u00001', 't1'))).toBeNull();
    expect(parseTicketHandle(handleOf('', 't1'))).toBeNull();
    expect(parseTicketHandle(handleOf('q:1', ''))).toBeNull();
    expect(parseTicketHandle(handleOf('q:1', 'a b'))).toBeNull();
    expect(parseTicketHandle(handleOf('q:1', 'a/b'))).toBeNull();
    expect(parseTicketHandle(handleOf('x'.repeat(256), 't'.repeat(128)))).not.toBeNull();
    expect(parseTicketHandle(handleOf('x'.repeat(257), 't1'))).toBeNull();
    expect(parseTicketHandle(handleOf('q:1', 't'.repeat(129)))).toBeNull();
    expect(parseTicketHandle('a'.repeat(TICKET_HANDLE_MAX + 1))).toBeNull();
    // The longest legitimate handle (256 four-byte-ish characters would be refused by the registry's own length rule, but the parser must accept 256 chars).
    expect(handleOf('日'.repeat(256), 't'.repeat(128)).length).toBeLessThanOrEqual(TICKET_HANDLE_MAX);
    expect(parseTicketHandle(handleOf('日'.repeat(256), 't'.repeat(128)))).not.toBeNull();
  });
});
