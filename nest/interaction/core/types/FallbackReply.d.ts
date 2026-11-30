/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * The typed answers that stand for one choice: what a person may type instead of pressing.
 *
 * A recognised answer is a hint to the input resolution (lot E3), never an authorisation: it only means something
 * while the question it was projected for is open, and whether it may answer (assurance, `freshProof`) is decided
 * there. An answer that would stand for two different choices is never listed.
 */
export type FallbackReply = {
    /**
     * Id of the action or option answered.
     */
    id: string;
    /**
     * The accepted texts, as written to the person: the number in a numbered list (`"2"`), the label (full, and as
     * shown when cut), and `yes` / `no` words of the language for the two sides of an approval. The matching trims
     * and lowercases only (`fold_reply`, the same function in the projection, in `ask`'s validation and in the
     * input resolution): no accent, punctuation or substring folding, so `oui.` is not `oui`.
     */
    accepted: Array<string>;
};
