/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Assurance } from "./Assurance";
/**
 * Conditions before a command is taken. A guard that refuses never makes a command run; what the refusal looks like
 * depends on how the command was invoked: a typed phrase, a spoken line or an embedding match (a line, which may
 * well be ordinary speech) stays an `utterance`, never a `reject`; `/name`, `invoke` and `press` (explicit
 * invocations) are `reject { assurance }` (`minAssurance` failing) or `reject { notAllowed }` (`roles` failing).
 */
export type CommandGuard = {
    /**
     * Its sentences are plausible ordinary speech (« ferme la fenêtre »): said, typed as a phrase or matched by
     * embedding, it is a command only while the sender is engaged (a sticky, focused or invited interlocutor, an
     * open confirmation); otherwise the line stays a message (vx-voice-engine `UiCommandSpec.guard`). Only lines
     * are subject to it: an explicit invocation (`/name`, `invoke`, `press`) is engagement enough, so `engaged` is
     * not evaluated for it and no reject code exists for it. Absent = false.
     */
    engaged?: boolean;
    /**
     * Lowest assurance of the sender (§3.2); absent = any. Failing: `reject { assurance }` for an explicit
     * invocation, the line stays a message otherwise.
     */
    minAssurance?: Assurance;
    /**
     * The sender must hold one of these roles; absent = any. Failing: `reject { notAllowed }` for an explicit
     * invocation, the line stays a message otherwise.
     */
    roles?: Array<string>;
};
