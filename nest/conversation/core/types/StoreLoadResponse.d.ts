/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * `Store` load response; `snapshot` absent when none was ever saved.
 */
export type StoreLoadResponse = {
    requestId: number;
    conversationId: string;
    snapshot?: string;
};
