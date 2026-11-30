/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * An explicit mention as written. Not a mention: an `@` inside a word (an e-mail address) or inside code, a keyed
 * form whose prefix is not listed or whose key is malformed (lot A2, AgentHub grammar).
 */
export type Mention = {
    "type": "name";
    name: string;
    normalized: string;
} | {
    "type": "keyed";
    prefix: string;
    key: string;
};
