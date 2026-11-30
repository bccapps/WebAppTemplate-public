/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ProofKind } from "./ProofKind";
/**
 * A channel of the app as `util answerableKinds` sees it (contract 1.3.0): may it reply, how it brings a proof.
 */
export type AnswerChannel = {
    /**
     * Channel kind (`inapp`, `telegram`…).
     */
    kind: string;
    /**
     * The channel can carry an answer (buttons or replies) at all.
     */
    reply: boolean;
    proof: ProofKind;
};
