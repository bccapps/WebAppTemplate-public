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
 * One recalled memory (contract 1.15.0). Never without sources, but for an `ownerFact` (contract 1.16.0), whose only
 * author is `HistoryRecall.owner`: a memory with no provenance cannot otherwise be attributed.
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
     * The messages it comes from, at least one; EMPTY for an `ownerFact` (it has none: refused otherwise).
     */
    sources: Array<RecallSource>;
    /**
     * `summary`, `fact` and `ownerFact`: the text the host produced (the owner's own words for an `ownerFact`).
     * Absent for an `exchange`.
     */
    text?: string;
};
