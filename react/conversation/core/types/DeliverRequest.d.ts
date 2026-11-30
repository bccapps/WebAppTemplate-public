/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { RenderPlan } from "./RenderPlan";
/**
 * `Deliver`: execute a plan for one recipient on one channel.
 */
export type DeliverRequest = {
    requestId: number;
    /**
     * Channel kind.
     */
    channel: string;
    /**
     * Participant id of the recipient (the host knows its address on the channel).
     */
    recipient: string;
    /**
     * Key of the delivery, chosen by the core (`t:<ticketId>`): the same key to the same recipient on the same
     * channel is delivered once, unless `edit`.
     */
    key: string;
    /**
     * Replace the messages earlier delivered under `key` (a card that changed state) instead of sending anew.
     */
    edit: boolean;
    plan: RenderPlan;
};
