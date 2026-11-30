/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Addressee } from "./Addressee";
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
};
