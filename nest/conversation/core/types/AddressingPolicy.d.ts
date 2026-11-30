/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { MentionPrefix } from "./MentionPrefix";
import type { NluThresholds } from "./NluThresholds";
/**
 * The rules of addressing (`CoreConfig.addressing`).
 */
export type AddressingPolicy = {
    /**
     * The last addressee stays the interlocutor while the sender's lines keep coming less than this apart, ms;
     * 0 = no sticky interlocutor (vx-voice-engine `stickyIdleMs`).
     */
    stickyIdleMs: number;
    /**
     * After an agent finishes a reply (`replying` with `active: false`), a line without other cue is for it during
     * this window, ms; 0 = no invited window.
     */
    invitedMs: number;
    /**
     * The keyed mentions the app uses (`role`, `post` in AgentHub): `@<prefix>:<key>` matches the participants
     * whose `roles` hold `<prefix>:<key>`, the key being read with the prefix's grammar. At most 8; an unlisted
     * prefix is not a mention.
     */
    mentionPrefixes: Array<MentionPrefix>;
    /**
     * Absent = the NLU pair is never used, even when an input carries scores.
     */
    nlu?: NluThresholds;
};
