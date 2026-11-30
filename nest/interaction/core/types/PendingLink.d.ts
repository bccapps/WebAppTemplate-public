/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * A link code waiting to be used, as the core sees it: the code itself (and its hash) stay with the host.
 */
export type PendingLink = {
    /**
     * Opaque id of the pending code (the host's row id).
     */
    linkId: string;
    channel: string;
    participantId: string;
    createdAt: number;
    expiresAt: number;
};
