/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * `Mac`: verify a payload and its tag (in constant time, by the host).
 */
export type MacVerifyRequest = {
    requestId: number;
    payload: string;
    mac: string;
};
