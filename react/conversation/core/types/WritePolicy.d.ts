/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Who may write in a conversation. The variants without field are written `{}` (not unit variants): serde
 * ignores a foreign field next to the tag of a unit variant, which `deny_unknown_fields` must refuse.
 */
export type WritePolicy = {
    "type": "participants";
} | {
    "type": "humans";
} | {
    "type": "roles";
    roles: Array<string>;
} | {
    "type": "nobody";
};
