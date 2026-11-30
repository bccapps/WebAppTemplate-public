/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The channel kinds each category goes to; an absent category goes to every channel.
 */
export type DeliveryRouting = {
    security?: Array<string>;
    approval?: Array<string>;
    info?: Array<string>;
};
