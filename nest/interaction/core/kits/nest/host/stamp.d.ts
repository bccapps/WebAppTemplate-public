/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { EngineEvent } from '../core/types';
/** The `t` of an event (`inbound` carries it inside the inbound event). */
export declare function eventTime(event: EngineEvent): number;
export interface Stamped {
    events: EngineEvent[];
    /** The greatest `t` after the batch: the new floor. */
    lastT: number;
    /** How many events were raised to the floor. */
    clamped: number;
}
/**
 * S3: the clock of a conversation never goes backwards. Every event's `t` is raised to the greatest `t` already sent (`floor`,
 * the kit's `last_t` column) and to the one of the event before it in the batch; it is never lowered. The core can then never
 * answer `CLOCK_REGRESSION` for an event the kit sent.
 */
export declare function stampEvents(events: readonly EngineEvent[], floor: number): Stamped;
