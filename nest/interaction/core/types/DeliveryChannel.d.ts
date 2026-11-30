/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * One external channel of a recipient, as the host's configuration and linking state see it (vx-public
 * `PlanChannel`).
 */
export type DeliveryChannel = {
    /**
     * Channel kind (`telegram`, `email`…).
     */
    kind: string;
    /**
     * The recipient turned it on.
     */
    enabled: boolean;
    /**
     * An administrator turned it off.
     */
    adminDisabled: boolean;
    /**
     * The recipient's order (smaller first).
     */
    position: number;
    /**
     * Configured and linked, able to send.
     */
    ready: boolean;
    /**
     * Why it is not ready (`NOT_CONFIGURED`, `NOT_LINKED`…), a code of the host matching `^[A-Za-z0-9_.:-]{1,64}$`
     * (refused by D1 otherwise).
     */
    notReadyCode?: string;
};
