/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * What the user HEARD of one spoken reply that was cut short (contract 1.12.0): a fact the host measured (the voice
 * side accounts for what was really played), never something the core infers. It replaces the text of that message in
 * the history, so the brain is not shown sentences the speech never reached. See `docs/history.md` §2ter.
 */
export type HeardOfMessage = {
    /**
     * The text that was heard: the sentences whose playback started, joined by the host. Empty (or blank once
     * cleaned) = nothing was heard: the reply makes no turn at all. Cleaned and masked like every text of the core.
     */
    text: string;
};
