/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * `Mac` sign response: the tag to append to the payload.
 */
export type MacSignResponse = {
    requestId: number;
    mac: string;
};
