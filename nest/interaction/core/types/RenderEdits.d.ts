/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
/**
 * How the plan is to be kept up to date while an answer is streamed. Absent from a plan that is not a stream.
 * The `chunks` of such a plan hold the text so far; a word still arriving is withheld (so is the start of a
 * private key block), because a secret cut in two would be masked only once whole.
 */
export type RenderEdits = {
    "type": "native";
} | {
    "type": "edit";
    throttleMs: number;
};
