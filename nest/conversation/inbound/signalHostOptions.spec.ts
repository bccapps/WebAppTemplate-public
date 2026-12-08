/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The two server settings that say how the signal-cli daemon was started (lot C9.6): exact words only, a default for « not written », anything else refused by the caller.
import { describe, expect, it } from '@jest/globals';
import { BAD_ACCOUNT_MODE, BAD_RECEIVE_MODE, signalAccountModeOf, signalLineOptionsOf, signalReceiveModeOf } from './signalHostOptions';

describe('signalHostOptions', () => {
  it('the receive mode: `on-connection` when not written (backward compatible), `manual` and `on-connection` exactly; any other word (case, spaces, near misses) is undefined', () => {
    for (const unset of [undefined, null, '']) expect(signalReceiveModeOf(unset)).toBe('on-connection');
    expect(signalReceiveModeOf('manual')).toBe('manual');
    expect(signalReceiveModeOf('on-connection')).toBe('on-connection');
    for (const bad of ['Manual', 'MANUAL', ' manual', 'manual ', 'on-start', 'on_connection', 'auto', '1', 0, true, {}]) expect(signalReceiveModeOf(bad)).toBeUndefined();
  });

  it('the account mode: `multi` when not written, `multi` and `single` exactly; any other word is undefined', () => {
    for (const unset of [undefined, null, '']) expect(signalAccountModeOf(unset)).toBe('multi');
    expect(signalAccountModeOf('multi')).toBe('multi');
    expect(signalAccountModeOf('single')).toBe('single');
    for (const bad of ['Multi', 'SINGLE', ' single', 'both', 'one', '1', 0, false, []]) expect(signalAccountModeOf(bad)).toBeUndefined();
  });

  it('manual: only the POLL line receives (and subscribes); every SEND line is `receives: false`. on-connection: every line receives, nothing is asked of the transport but the mode', () => {
    expect(signalLineOptionsOf('manual', 'poll')).toEqual({ receiveMode: 'manual', receives: true });
    expect(signalLineOptionsOf('manual', 'send')).toEqual({ receiveMode: 'manual', receives: false });
    expect(signalLineOptionsOf('on-connection', 'poll')).toEqual({ receiveMode: 'on-connection' });
    expect(signalLineOptionsOf('on-connection', 'send')).toEqual({ receiveMode: 'on-connection' });
  });

  it('the fixed codes of a refused setting never carry a value', () => {
    expect([BAD_RECEIVE_MODE, BAD_ACCOUNT_MODE]).toEqual(['BAD_RECEIVE_MODE', 'BAD_ACCOUNT_MODE']);
  });
});
