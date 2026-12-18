/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { RecallKind } from "./RecallKind";
import type { RecallSource } from "./RecallSource";
/**
 * One recalled memory (contract 1.15.0). Never without sources: a memory with no provenance cannot be attributed.
 */
export type RecallItem = {
    /**
     * Id of the memory, echoed in `RecallAnswer.used`.
     */
    id: string;
    kind: RecallKind;
    /**
     * The date of the memory, host ms (shown as a UTC day).
     */
    at: number;
    /**
     * The messages it comes from, at least one.
     */
    sources: Array<RecallSource>;
    /**
     * `summary` and `fact` only: the text the host produced. Absent for an `exchange`.
     */
    text?: string;
};
