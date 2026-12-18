/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * A name called (a vocative: « Crusher, tu valides ? », not spoken about) that is a short name several participants
 * hold (`Participant.shortNames`), so it designates none of them (contract 1.14.0). It is the spoken counterpart of
 * `ResolvedMention.candidates`: the line is for one of the `candidates`, an interface can ask which.
 */
export type AmbiguousCall = {
    /**
     * Participant ids that hold the name (never the sender), in participant order.
     */
    candidates: Array<string>;
};
