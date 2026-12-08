/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { MessageTarget } from "./MessageTarget";
import type { PressedAction } from "./PressedAction";
/**
 * What an input carries. Message ids are the host's (it maps a channel's own message ids to them).
 */
export type InboundInput = {
    "type": "text";
    text: string;
    /**
     * Id of the message it answers.
     */
    replyTo?: string;
    /**
     * Participant id of the author of the message `replyTo` names, as the host resolved it (it keeps the
     * messages, the core keeps none): addressing reads it as the `replyTo` evidence (§3.8). Absent when the line
     * replies to nothing or the host does not know the author.
     */
    replyToAuthor?: string;
    /**
     * The ticket id of the card this line replies to, as the host resolved it (like `press.cardRef`: from the
     * channel's reply-to message, checked against the card it delivered). Absent when the line replies to no
     * card. A fallback reply naming a card binds to that card alone (E3).
     */
    replyToCard?: string;
    threadId?: string;
    /**
     * Id of the intent chip that sent this line (a code of the app's registry, §3.10): such a line is never
     * gathered into a burst, and its `utterance` carries the intent.
     */
    intent?: string;
} | {
    "type": "press";
    cardRef: string;
    actionIndex: number;
    /**
     * For a message card or a chip (never a question's button): the pressed action as the host resolved it,
     * looked up in the command table (`CommandPolicy.bindings`); absent or not bound = `reject { unknownCard }`.
     */
    action?: PressedAction;
} | {
    "type": "command";
    name: string;
    args: Array<string>;
} | {
    "type": "voiceUtterance";
    text: string;
    /**
     * Language the recogniser heard (`fr`, `en`).
     */
    lang: string;
    /**
     * Participant id of the speaker the host recognised (voice print), when it differs from the sender.
     */
    speaker?: string;
    /**
     * Whether the voice core judged the utterance addressed to the system (until addressing moves here, P8).
     */
    addressed?: boolean;
    /**
     * When the speech of the utterance began, host ms on the clock of `InboundEvent.t` (since 1.9.0): at most
     * `t`, and at most one hour before it (`INVALID_EVENT` otherwise). Addressing reads the invited window at this
     * instant instead of `t`, so a sentence begun inside the window whose final arrives after it closed is still
     * invited (vx-voice-engine `activation.invitedFromSpeechStart`); nothing else moves (the sticky interlocutor,
     * the focus, the command guard `engaged` and the message's `at` stay read at `t`). Absent = read at `t`.
     */
    speechStartedAt?: number;
    /**
     * The HOST vouches for this very sentence (since 1.10.0): its own voice pipeline verified, for this line, that
     * the voiceprint of the person the voice context listens for (its owner) matched, or that a push-to-talk key
     * was held while it was said. A host assertion like `sender.assurance` (the core cannot check it): only the
     * host's audio path sets it, never anything said or typed. `true` lets the line pass the `engaged` guard of a
     * command (`CommandGuard.engaged`) as an engaged author would, and does nothing else: not the `roles` nor the
     * `minAssurance` of a guard, not the addressing of a message, not the sticky interlocutor, the invited window
     * or the focus; it engages nobody for a later line and is ignored for a command without `engaged`. Absent or
     * `false` = not vouched (the behaviour before 1.10.0). A host sends it only to a core whose `schemaVersion` is
     * at least 1.10.0: an older core refuses the unknown field.
     */
    vouched?: boolean;
} | {
    "type": "attachment";
    /**
     * An opaque id of the host, never a URL (a Telegram file URL embeds the bot token): E3 refuses a `ref`
     * that contains `://`.
     */
    ref: string;
    mime: string;
    name: string;
    size: number;
    caption?: string;
} | {
    "type": "edit";
    target: MessageTarget;
    text: string;
} | {
    "type": "delete";
    target: MessageTarget;
} | {
    "type": "read";
    messageId: string;
} | {
    "type": "typing";
    active: boolean;
} | {
    "type": "reaction";
    messageId: string;
    reaction: string;
    active: boolean;
} | {
    "type": "invoke";
    command: string;
    /**
     * Slot kind → `SlotEntry.id`; absent = none.
     */
    slots?: {
        [key in string]?: string;
    };
};
