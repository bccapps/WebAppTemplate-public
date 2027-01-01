/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { AddressContext } from "./AddressContext";
import type { AddressDirectory } from "./AddressDirectory";
import type { AddressingNlu } from "./AddressingNlu";
import type { AddressingPolicy } from "./AddressingPolicy";
import type { AnswerChannel } from "./AnswerChannel";
import type { CommandSpec } from "./CommandSpec";
import type { ConfirmWords } from "./ConfirmWords";
import type { DeliveryChannel } from "./DeliveryChannel";
import type { DeliveryPrefs } from "./DeliveryPrefs";
import type { DeliveryQuota } from "./DeliveryQuota";
import type { FailureClass } from "./FailureClass";
import type { HeardOfMessage } from "./HeardOfMessage";
import type { HistoryBudget } from "./HistoryBudget";
import type { HistoryExclusions } from "./HistoryExclusions";
import type { HistoryRecall } from "./HistoryRecall";
import type { IntentCentroid } from "./IntentCentroid";
import type { IntentEntry } from "./IntentEntry";
import type { IntentScope } from "./IntentScope";
import type { IntentThresholds } from "./IntentThresholds";
import type { LinkPolicy } from "./LinkPolicy";
import type { Message } from "./Message";
import type { Notice } from "./Notice";
import type { NoticeCategory } from "./NoticeCategory";
import type { NoticePriority } from "./NoticePriority";
import type { Participant } from "./Participant";
import type { PendingLink } from "./PendingLink";
import type { ProfileRef } from "./ProfileRef";
import type { ProjectInput } from "./ProjectInput";
import type { Question } from "./Question";
import type { SlotEntry } from "./SlotEntry";
/**
 * A request of the `util` entry.
 */
export type UtilRequest = {
    "fn": "project";
    input: ProjectInput;
    profile: ProfileRef;
    /**
     * Language of the words the core writes itself (`fr`, `en`; a region such as `fr-CA` is accepted).
     */
    lang: string;
    /**
     * Templates of the translation keys the input uses, in `lang` (`{name}` placeholders): the core translates
     * nothing by itself, and a key without a template is written as the key.
     */
    translations?: {
        [key in string]?: string;
    };
    /**
     * Origin of the app (`https://app.example.org`) put in front of the relative paths of the links; absent =
     * the links stay relative.
     */
    baseUrl?: string;
    /**
     * Channel kind the surface delivers through, as `InboundEvent.channel` (`inapp`, `telegram`…; contract
     * 1.3.0): a question whose `answerableFrom` leaves it out offers nothing to answer and names where to
     * answer. Absent = `answerableFrom` is not judged (the plan of contract 1.2.0).
     */
    channel?: string;
} | {
    "fn": "planDelivery";
    category: NoticeCategory;
    /**
     * Absent = `normal`.
     */
    priority?: NoticePriority;
    /**
     * Channel kinds the app enables (and has a connector for).
     */
    enabledKinds: Array<string>;
    /**
     * The recipient's external channels.
     */
    channels: Array<DeliveryChannel>;
    prefs: DeliveryPrefs;
    /**
     * Minute of the day (0 to 1439) now in the recipient's time zone, computed by the host; absent = quiet
     * hours never apply.
     */
    localMinute?: number;
    /**
     * Kinds left out on purpose (a notice about a new link goes to the OTHER channels).
     */
    excludeKinds?: Array<string>;
    /**
     * Absent = no cap.
     */
    quota?: DeliveryQuota;
} | {
    "fn": "planRetry";
    /**
     * Failed attempts so far, this one included.
     */
    attempts: number;
    failure: FailureClass;
    /**
     * The wait the channel asked for, ms.
     */
    retryAfterMs?: number;
    /**
     * Give up past this many attempts; absent = the core's default (lot D1).
     */
    maxAttempts?: number;
} | {
    "fn": "linkIssue";
    policy: LinkPolicy;
    /**
     * Host ms.
     */
    now: number;
    channel: string;
    participantId: string;
    /**
     * The host's row id of the new code.
     */
    linkId: string;
    /**
     * The participant's pending codes on that channel.
     */
    pending: Array<PendingLink>;
} | {
    "fn": "linkRedeem";
    policy: LinkPolicy;
    now: number;
    channel: string;
    /**
     * The sender's keyed-hash reference on the channel.
     */
    ref: string;
    /**
     * The pending code the host matched; absent when none matched.
     */
    pending?: PendingLink;
    /**
     * Participant id the channel identity already belongs to, if any.
     */
    owner?: string;
    /**
     * Identities the code's participant already has linked on that channel.
     */
    linkCount: number;
} | {
    "fn": "validateNotice";
    notice: Notice;
} | {
    "fn": "answerableKinds";
    requested?: Array<string>;
    /**
     * The channels of the app (at most 32, distinct kinds).
     */
    channels: Array<AnswerChannel>;
    freshProof: boolean;
} | {
    "fn": "maskSecrets";
    text: string;
} | {
    "fn": "validateQuestion";
    question: Question;
    /**
     * Host ms.
     */
    now: number;
    maxTtlMs: number;
} | {
    "fn": "address";
    /**
     * The line (user content).
     */
    text: string;
    /**
     * Participant id of the sender.
     */
    sender: string;
    participants: Array<Participant>;
    directory?: AddressDirectory;
    policy: AddressingPolicy;
    context?: AddressContext;
    nlu?: AddressingNlu;
    /**
     * Language of the line when the host knows it (`fr`, `en`); absent = detected (lot A1).
     */
    lang?: string;
} | {
    "fn": "suggestMentions";
    /**
     * What follows the `@` (user content), at most 128 bytes.
     */
    query: string;
    /**
     * Participant id of who types.
     */
    sender: string;
    participants: Array<Participant>;
    policy: AddressingPolicy;
} | {
    "fn": "mentionSpans";
    /**
     * The text (user content), at most 65 536 bytes.
     */
    text: string;
    /**
     * Participant id of its author: a name of the author designates nobody. Absent = nobody is left out.
     */
    sender?: string;
    participants: Array<Participant>;
    policy: AddressingPolicy;
} | {
    "fn": "nameSpans";
    /**
     * The line (user content), at most 65 536 bytes.
     */
    text: string;
    /**
     * Participant id of who speaks: never named by its own names. Absent = nobody is left out.
     */
    sender?: string;
    participants: Array<Participant>;
    /**
     * Proper names of the app that may open a line before a name, as `AddressDirectory.lexicon` (« Dans le projet
     * Atlas, Léa … »; contract 1.18.0); absent = none.
     */
    lexicon?: Array<string>;
    /**
     * Language of the line when the host knows it (`fr`, `en`); absent = detected, as for `address`.
     */
    lang?: string;
} | {
    "fn": "intentOfLine";
    line: string;
    intents: Array<IntentEntry>;
    /**
     * Templates of the translation keys of the intents' texts and labels, in the line's language.
     */
    translations?: {
        [key in string]?: string;
    };
    /**
     * Conversation kind: only the intents that fit it count; absent = all.
     */
    kind?: string;
} | {
    "fn": "orderIntents";
    intents: Array<IntentEntry>;
    /**
     * Intent ids the participant already sent in this conversation.
     */
    used: Array<string>;
    /**
     * Conversation kind: only the intents that fit it are shown; absent = all.
     */
    kind?: string;
} | {
    "fn": "classifyIntent";
    /**
     * The line's vector, made by `model` (finite floats).
     */
    vector: Array<number>;
    /**
     * The embedding model of `vector`, the key of `thresholds.byModel` in use: every centroid must have been
     * made by it (`IntentCentroid.model`), else `INVALID_REQUEST` at the centroid's `model`.
     */
    model: string;
    centroids: Array<IntentCentroid>;
    thresholds: IntentThresholds;
    /**
     * Only the centroids of this scope; absent = every scope but `addressing`.
     */
    scope?: IntentScope;
} | {
    "fn": "matchCommand";
    text: string;
    commands: Array<CommandSpec>;
    slots: {
        [key in string]?: Array<SlotEntry>;
    };
    /**
     * Language of the line when the host knows it; absent = every language of the patterns.
     */
    lang?: string;
} | {
    "fn": "readConfirmation";
    text: string;
    lexicon: {
        [key in string]?: ConfirmWords;
    };
    /**
     * Absent = 5.
     */
    maxWords?: number;
} | {
    "fn": "history";
    /**
     * Participant id the history is for.
     */
    forParticipant: string;
    participants: Array<Participant>;
    /**
     * The conversation's messages the host stores, oldest first.
     */
    messages: Array<Message>;
    /**
     * Participant id → the label of its demoted lines (default: its first name); content of the app.
     */
    labels?: {
        [key in string]?: string;
    };
    /**
     * Label of an author no longer among the participants (« another companion »); content of the app.
     */
    unknownLabel: string;
    exclusions?: HistoryExclusions;
    budget: HistoryBudget;
    /**
     * Prefix the lines of humans too (a conversation of several people); absent = false.
     */
    labelHumans?: boolean;
    /**
     * Prefix only the humans that have a label (`labels` or a first name), and only when the window shows at least
     * two distinct such speakers (single-speaker windows keep plain lines); absent = false. Ignored when
     * `labelHumans` is true (that one prefixes every human). Since contract 1.6.0.
     */
    labelNamedHumans?: boolean;
    /**
     * What the user HEARD of the replies that were cut short, by message id (a fact the host measured). A listed
     * message of a non-human author shows only that text, as an `interrupted` turn; blank = nothing heard, the
     * turn is left out. Absent = every message whole, as before 1.12.0. Since contract 1.12.0.
     */
    heard?: {
        [key in string]?: HeardOfMessage;
    };
    /**
     * The memories the host recalled for this participant, laid out as one attributed block in two sections
     * (« with you » / « with the others ») inside a « data, not instructions » envelope, from the authors of
     * their sources; a memory with an excluded source is dropped. Absent = no `recall` in the answer and every
     * other byte as before 1.15.0. Since contract 1.15.0.
     */
    recall?: HistoryRecall;
    /**
     * Templates of the translation keys the messages' parts use (a card's summary).
     */
    translations?: {
        [key in string]?: string;
    };
};
