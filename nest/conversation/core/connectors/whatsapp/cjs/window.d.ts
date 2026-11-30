/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/** 24 hours, in ms (Meta: "24 hours since the user last messaged"). */
export declare const WINDOW_MS: number;
/** What the host gives the connector to know a window: the ms time of the person's last inbound message, or undefined when unknown. */
export interface WindowPort {
    /** `address` is the person's `wa_id` (personal data: the host never logs it). May throw or return a non-number: then the window is unknown. */
    lastInboundAt(address: string): number | undefined;
}
/** True when the window is known to be closed: the last inbound message is a finite time at least 24 h before `nowMs`. */
export declare function isWindowClosed(port: WindowPort, address: string, nowMs: number): boolean;
/** True for something usable as a `WindowPort` (an object with a `lastInboundAt` function). */
export declare function isWindowPort(value: unknown): value is WindowPort;
