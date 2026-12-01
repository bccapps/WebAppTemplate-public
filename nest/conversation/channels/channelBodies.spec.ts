/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import { parseInstanceBody, parseLinkCodeBody, parseLinkId } from './channelBodies';
import { ConversationChannelError } from './channelErrors';

describe('channel route inputs', () => {
  it('reads a link id as a UUID, anything else is the same NOT_FOUND as an unknown one', () => {
    expect(parseLinkId('0F8FAD5B-D9CB-469F-A165-70867728950E')).toBe('0f8fad5b-d9cb-469f-a165-70867728950e');
    for (const bad of ['', 'x', '1; DROP TABLE conv_channel_link', 42, null, undefined, '0f8fad5b-d9cb-469f-a165-70867728950e/']) expect(() => parseLinkId(bad)).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  });

  it('reads the link-code body: nothing, or the public id of a bot', () => {
    expect(parseLinkCodeBody(undefined)).toEqual({});
    expect(parseLinkCodeBody({})).toEqual({});
    expect(parseLinkCodeBody({ instance: null })).toEqual({});
    expect(parseLinkCodeBody({ instance: '424242', ignored: 'x' })).toEqual({ instance: '424242' });
    expect(parseLinkCodeBody([1, 2])).toEqual({});
  });

  it('reads the instance of a code linked channel: a workspace id, a mailbox name, a Matrix account without its @ (the colon is part of it); nothing else', () => {
    expect(parseInstanceBody(undefined)).toEqual({});
    expect(parseInstanceBody({ instance: 'T0WORK' })).toEqual({ instance: 'T0WORK' });
    expect(parseInstanceBody({ instance: 'vxbot:matrix.example.org:8448' })).toEqual({ instance: 'vxbot:matrix.example.org:8448' });
    for (const bad of ['', 'a b', '@vxbot:example.org', 'a/b', 'a;b', 'x'.repeat(65), 42, { $ne: 1 }]) expect(() => parseInstanceBody({ instance: bad })).toThrow(expect.objectContaining({ code: 'INVALID_INPUT', field: 'instance' }));
  });

  it.each([[{ instance: 424242 }], [{ instance: '' }], [{ instance: 'abc' }], [{ instance: '1'.repeat(21) }], [{ instance: '42 42' }], [{ instance: { $ne: 1 } }]])('refuses %j as INVALID_INPUT on `instance`', (body) => {
    expect(() => parseLinkCodeBody(body)).toThrow(ConversationChannelError);
    expect(() => parseLinkCodeBody(body)).toThrow(expect.objectContaining({ code: 'INVALID_INPUT', field: 'instance' }));
  });
});
