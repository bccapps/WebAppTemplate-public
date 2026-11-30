/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** The kit's clock, in milliseconds (the unit of the core's `t`). Injected so the tests drive time. */
export interface Clock {
    now(): number;
}
export declare const systemClock: Clock;
/** Waits `ms` (injected in the host so a test does not wait). */
export type Sleep = (ms: number) => Promise<void>;
export declare const realSleep: Sleep;
