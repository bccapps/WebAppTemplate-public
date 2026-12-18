/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Addressee } from "./Addressee";
import type { AmbiguousCall } from "./AmbiguousCall";
import type { NotAddressedReason } from "./NotAddressedReason";
import type { ResolvedMention } from "./ResolvedMention";
/**
 * What addressing made of a line: the probable addressees (most probable first), the mentions, who is spoken
 * about. The app decides who answers.
 */
export type Addressing = {
    /**
     * Empty = nobody in particular.
     */
    to: Array<Addressee>;
    /**
     * In the order written, each once, at most 50.
     */
    mentions: Array<ResolvedMention>;
    /**
     * Participant ids named but spoken about.
     */
    about: Array<string>;
    /**
     * Present only when `to` is empty although a cue pointed at someone.
     */
    notAddressed?: NotAddressedReason;
    /**
     * Present only when a name called in the line is a short name several participants hold (contract 1.14.0), one
     * entry per name, in the order spoken. A written mention of such a name is reported by
     * `mentions[].candidates` instead. When a participant is named by a stronger cue the line is for it; otherwise
     * `to` is empty and the implicit cues (sticky, focus, invited, direct) did not decide: see docs/addressing.md §3.6.
     */
    ambiguous?: Array<AmbiguousCall>;
};
