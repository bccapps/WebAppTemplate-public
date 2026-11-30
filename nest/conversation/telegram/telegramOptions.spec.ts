/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import { TELEGRAM_DEFAULTS } from './telegramConstants';
import { resolveTelegramOptions } from './telegramOptions';

describe('resolveTelegramOptions', () => {
  it('gives the defaults, and a lease that outlasts a poll (40 s) and an idle recheck of at most a third of it', () => {
    const options = resolveTelegramOptions();
    expect(options).toMatchObject({ leaseMs: 90_000, idleMs: 30_000, maxPersonalBots: 50, linkCodeTtlMs: 600_000, maxPendingCodes: 5, maxLinks: 5 });
    expect(options.leaseMs).toBeGreaterThan(40_000);
    expect(options.idleMs).toBeLessThanOrEqual(options.leaseMs / 3);
    expect(options.handlerTimeoutMs).toBeLessThanOrEqual(options.leaseMs / 3);
    expect(options).toMatchObject({ offsetStaleMs: 6 * 86_400_000, startRepliesPerBotPerHour: 20 });
    expect(TELEGRAM_DEFAULTS.messageRefRetentionMs).toBe(90 * 86_400_000);
  });

  it.each([
    [{ leaseSeconds: 10 }, 90_000],
    [{ leaseSeconds: 100_000 }, 90_000],
    [{ leaseSeconds: Number.NaN }, 90_000],
    [{ leaseSeconds: 120 }, 120_000],
  ])('takes %j only inside its bounds (lease %d ms)', (input, lease) => {
    expect(resolveTelegramOptions(input).leaseMs).toBe(lease);
  });

  it('bounds the other settings (a code lives from one minute to one hour, the core refuses more)', () => {
    expect(resolveTelegramOptions({ linkCodeTtlSeconds: 7200 }).linkCodeTtlMs).toBe(600_000);
    expect(resolveTelegramOptions({ linkCodeTtlSeconds: 30 }).linkCodeTtlMs).toBe(600_000);
    expect(resolveTelegramOptions({ linkCodeTtlSeconds: 3600 }).linkCodeTtlMs).toBe(3_600_000);
    expect(resolveTelegramOptions({ maxPersonalBots: 61 }).maxPersonalBots).toBe(50);
    expect(resolveTelegramOptions({ maxPersonalBots: 0 }).maxPersonalBots).toBe(0);
    expect(resolveTelegramOptions({ maxLinksPerBot: 0 }).maxLinks).toBe(5);
    expect(resolveTelegramOptions({ startRepliesPerBotPerHour: 0 }).startRepliesPerBotPerHour).toBe(0);
    expect(resolveTelegramOptions({ startRepliesPerBotPerHour: 5000 }).startRepliesPerBotPerHour).toBe(20);
  });
});
