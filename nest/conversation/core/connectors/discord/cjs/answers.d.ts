/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { HttpAnswer, IngestRefusal, ParsedUpdate } from '../../core/cjs/index.js';
/** An answer with every part written: what the host's HTTP layer returns as it is. */
export type CompleteAnswer = Required<HttpAnswer>;
/** The two sentences the host words, prepared (`interactionNotices`). */
export interface InteractionNotices {
    readonly received: string;
    readonly refused: string;
}
/** Prepares the host's two ephemeral sentences (a setup error when one is blank: Discord refuses an empty message). */
export declare function interactionNotices(received: string, refused: string): InteractionNotices;
/** The status of a refused request: 401 for anything about the signature (the one Discord asks for), 413, 405, else 400. */
export declare function refusalAnswer(code: IngestRefusal): CompleteAnswer;
/**
 * What one parsed interaction is answered, to put on `ParsedUpdate.answer`: the deferred update for a press, an ephemeral message
 * for a command (`received`) or an ignored interaction (`refused`) when the host gave its `notices`; undefined for the handshake
 * (the framework answers it) and, without notices, for the two that need the host's words.
 */
export declare function answerOf(update: ParsedUpdate, notices: InteractionNotices | undefined): CompleteAnswer | undefined;
/** The answer to an accepted request, from what `ingestWebhook` parsed out of it (the update's own `answer` first, `notices` for what it lacks). */
export declare function interactionAnswer(updates: readonly ParsedUpdate[], notices: InteractionNotices): CompleteAnswer;
