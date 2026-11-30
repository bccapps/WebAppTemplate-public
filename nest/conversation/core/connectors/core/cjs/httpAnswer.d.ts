/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { HttpAnswer, ParsedUpdate } from './connector.js';
/** Largest answer body accepted, UTF-16 units: an interaction response is a few hundred bytes. */
export declare const MAX_ANSWER_BODY: number;
/** True for a well-formed answer: an integer status 200-599, a string body within the bound, a media type from the allowlist (`application/json`, `text/plain`, optionally `; charset=utf-8`). */
export declare function isHttpAnswer(value: unknown): value is HttpAnswer;
/**
 * The answer the host gives the webhook call that produced `updates`: the `answer` of the FIRST update that has one, else a
 * `handshake`'s `response` as a `200` of its own content type, else undefined (the host answers its default, `200` empty). One
 * answer per call: a connector whose call yields several updates puts it on the one that decides.
 */
export declare function httpAnswerOf(updates: readonly ParsedUpdate[]): HttpAnswer | undefined;
