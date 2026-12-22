/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * Where a name stands in a line, without any `@` (`util nameSpans`, contract 1.17.0): the name alone, neither the
 * punctuation around it nor a greeting, in **UTF-16 code units** (`end` exclusive).
 */
export type NameSpan = {
    start: number;
    end: number;
    /**
     * The participant named; several when the name does not tell them apart (`ambiguous`).
     */
    participantIds: Array<string>;
    /**
     * `true` when several participants could be meant: a short name they share, a name they both hold, or a misheard
     * one equally near theirs; absent otherwise, never `false`.
     */
    ambiguous?: boolean;
    /**
     * `true` when the name is called (« Léa, … », « tell Léa … »), `false` when it is only spoken about (« Léa m'a
     * dit … »): the rules of the vocative of `util address`.
     */
    called: boolean;
    /**
     * `true` when it opens the line: only greetings, conjunctions and other names come before it. A called name that
     * does not is a relay (« dis à Léa … »), a call further on or at the end.
     */
    leading: boolean;
};
