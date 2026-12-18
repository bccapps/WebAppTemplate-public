/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Where a mention that designates someone stands in a text (`util mentionSpans`, contract 1.13.0): from its `@` to
 * the end of its name or key, in **UTF-16 code units** (the indexes of a JavaScript string; `end` exclusive).
 */
export type MentionSpan = {
    start: number;
    end: number;
    /**
     * The participants it designates; for an ambiguous one, its candidates.
     */
    participantIds: Array<string>;
    /**
     * `true` when it designates nobody because several participants share the short name (`participantIds` are
     * then the candidates); absent otherwise, never `false`.
     */
    ambiguous?: boolean;
};
