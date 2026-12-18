/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ParticipantKind } from "./ParticipantKind";
/**
 * A participant of a conversation, as addressing sees it.
 */
export type Participant = {
    /**
     * Opaque id chosen by the host.
     */
    id: string;
    kind: ParticipantKind;
    /**
     * The names it answers to (a vocative or a mention matches them). For a human, the display name the host
     * chooses to expose, never an account identifier.
     */
    names: Array<string>;
    aliases: Array<string>;
    /**
     * Short names (a first name, a family name) it answers to **only when no other participant of the conversation
     * answers to the same name** (in its names, aliases or short names, compared like mentions: without case, accents,
     * spaces, dots, dashes, apostrophes or underscores). A short name two participants share designates neither: a
     * mention of it lists them as `candidates`. Mentions, vocatives and `util suggestMentions` read the same rule.
     * Absent = none (contract 1.13.0).
     */
    shortNames?: Array<string>;
    /**
     * Preferred language (`fr`, `en`…), when known.
     */
    lang?: string;
    /**
     * App-defined roles (`owner`, `role:dev`…): strings of the app, no rule of an app in the core.
     */
    roles: Array<string>;
};
