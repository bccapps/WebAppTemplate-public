/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { KeyStart } from "./KeyStart";
/**
 * The grammar of a mention key, a bounded descriptor instead of a pattern: the key is lowercased (case is not
 * significant), then its first character is `first`, every other one a lowercase letter or a digit, or `_` when
 * `allowUnderscore`, or `-` when `allowHyphen`; at most `maxLen` characters in all (the first included). Trailing
 * `_`, `-` and `.` of a written key are not part of it (`@role:dev.` is `dev`).
 * AgentHub's role `[a-z0-9][a-z0-9_-]{0,63}` is `{ first: alnum, allowUnderscore: true, allowHyphen: true,
 * maxLen: 64 }`; its post `[a-z][a-z0-9-]{0,62}` is `{ first: alpha, allowUnderscore: false, allowHyphen: true,
 * maxLen: 63 }`.
 */
export type KeyGrammar = {
    first: KeyStart;
    allowUnderscore: boolean;
    allowHyphen: boolean;
    /**
     * 1 to 128.
     */
    maxLen: number;
};
