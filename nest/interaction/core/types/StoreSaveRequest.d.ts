/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * `Store`: keep the snapshot of a conversation (opaque JSON text to the host, written as is).
 */
export type StoreSaveRequest = {
    requestId: number;
    conversationId: string;
    snapshot: string;
};
