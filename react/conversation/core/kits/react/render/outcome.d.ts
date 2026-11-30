/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Participant, TicketClosure } from '../../../facade/esm/index.js';
import type { Translate } from '../i18n.js';
export interface OutcomeData {
    closure: TicketClosure;
    /** The core's masked label of the chosen action, or its masked free text. */
    label?: string;
    text?: string;
    /** The label of the action read back from the ticket's question (when the plan has no outcome block). */
    actionLabel?: string;
    via?: string;
    answeredBy?: string;
}
/**
 * The outcome that replaces the actions of a closed ticket (contract §2): « Answered: Approve, by Ana, on Telegram ». The who
 * comes from the host's participants and the channel from the catalogue; the action text is the core's (masked) one.
 */
export declare function outcomeText(data: OutcomeData, participants: Participant[], t: Translate): string;
