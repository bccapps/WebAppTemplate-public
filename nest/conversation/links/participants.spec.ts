/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import { participantOfUser, userOfParticipant } from './participants';

describe('participant ids', () => {
  it('round-trips a user id and holds no personal data', () => {
    expect(participantOfUser(42)).toBe('u:42');
    expect(userOfParticipant(participantOfUser(42))).toBe(42);
    expect(userOfParticipant(participantOfUser(1))).toBe(1);
  });

  it.each(['', 'u:', 'u:0', 'u:-3', 'u:01', 'u:1.5', 'u:abc', 'x:42', 'u:42 ', ' u:42', 'u:1234567890123456', 'msg:abc'])('refuses the shape %j', (shape) => {
    expect(userOfParticipant(shape)).toBeNull();
  });
});
