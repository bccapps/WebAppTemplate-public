/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Mention } from "./Mention";
/**
 * A mention and the participants it names (empty: it names nobody of the conversation; the host may resolve it
 * against its own directory).
 */
export type ResolvedMention = {
    mention: Mention;
    participants: Array<string>;
};
