/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { isProofCancelled, registerRecentProof, withRecentProof } from './recentProof';

afterEach(() => registerRecentProof(null));

describe('recentProof', () => {
  it('runs the call as is while nothing is registered', async () => {
    const call = vi.fn(async (proof?: string) => proof ?? 'none');
    expect(await withRecentProof(call)).toBe('none');
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('leaves the replay with a proof to the registered module', async () => {
    registerRecentProof((call) => call('proof-1'));
    expect(await withRecentProof(async (proof?: string) => proof)).toBe('proof-1');
  });

  it('tells a confirmation given up from a failure', () => {
    expect(isProofCancelled({ code: 'STEP_UP_CANCELLED' })).toBe(true);
    expect(isProofCancelled(new Error('down'))).toBe(false);
    expect(isProofCancelled(null)).toBe(false);
  });
});
