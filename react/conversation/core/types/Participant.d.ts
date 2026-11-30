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
     * Preferred language (`fr`, `en`…), when known.
     */
    lang?: string;
    /**
     * App-defined roles (`owner`, `role:dev`…): strings of the app, no rule of an app in the core.
     */
    roles: Array<string>;
};
