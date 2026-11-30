/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { CommandGuard } from "./CommandGuard";
/**
 * One command of the app's catalogue.
 */
export type CommandSpec = {
    /**
     * A code of the app (`^[A-Za-z0-9_.:-]{1,64}$`); also its `/name` form.
     */
    id: string;
    /**
     * Sentences by language (a key `^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$`, enforced with the other bounds; `fr` and `en`
     * are the languages of the core's table), syntax of vx-voice-engine `ui.rs`: anchored on
     * the whole line (politeness fillers aside), `(a|b c)` one of several, `?` after a word or a group = optional,
     * `{kind}` / `{kind?}` = a slot, last in the pattern.
     */
    patterns: {
        [key in string]?: Array<string>;
    };
    /**
     * Other `/name` forms (codes), beside the id.
     */
    names?: Array<string>;
    /**
     * The slot kinds its patterns use (codes); a `{kind}` of a pattern must be one of them.
     */
    slots?: Array<string>;
    guard?: CommandGuard;
};
