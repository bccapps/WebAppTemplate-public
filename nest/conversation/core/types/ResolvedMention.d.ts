/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Mention } from "./Mention";
/**
 * A mention and the participants it names (empty: it names nobody of the conversation; the host may resolve it
 * against its own directory).
 */
export type ResolvedMention = {
    mention: Mention;
    participants: Array<string>;
    /**
     * Present only when the mention names nobody because the name is a short name several participants hold
     * (`Participant.shortNames`): the ids of those it could be (never the sender), in participant order, so that an
     * interface can ask which one (contract 1.13.0).
     */
    candidates?: Array<string>;
};
