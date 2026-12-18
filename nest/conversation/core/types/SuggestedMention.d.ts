/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { MentionForm } from "./MentionForm";
/**
 * A mention offered for what was typed after an `@` (`util suggestMentions`, contract 1.13.0). `insert`, written
 * in a line, resolves to `participantId` (and to any other participant that answers to the same name).
 */
export type SuggestedMention = {
    participantId: string;
    /**
     * What replaces the typed `@query`, the `@` included (`@WilliamRiker`, `@William`, `@post:concierge`).
     */
    insert: string;
    /**
     * The name as the participant holds it (`William Riker`), or the role of a keyed form (`post:concierge`).
     */
    label: string;
    form: MentionForm;
    /**
     * The key of a keyed form (`concierge`); absent for the other forms.
     */
    key?: string;
};
