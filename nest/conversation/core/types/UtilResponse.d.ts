/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { Addressing } from "./Addressing";
import type { ChannelIdentity } from "./ChannelIdentity";
import type { CommandMatch } from "./CommandMatch";
import type { ConfirmAnswer } from "./ConfirmAnswer";
import type { DeliveryPlanEntry } from "./DeliveryPlanEntry";
import type { HistoryTurn } from "./HistoryTurn";
import type { IntentChip } from "./IntentChip";
import type { IntentHit } from "./IntentHit";
import type { LinkOutcome } from "./LinkOutcome";
import type { MentionSpan } from "./MentionSpan";
import type { NameSpan } from "./NameSpan";
import type { Notice } from "./Notice";
import type { PendingLink } from "./PendingLink";
import type { Question } from "./Question";
import type { RecallAnswer } from "./RecallAnswer";
import type { RenderPlan } from "./RenderPlan";
import type { RetryDecision } from "./RetryDecision";
import type { SuggestedMention } from "./SuggestedMention";
/**
 * The response of the `util` entry (a failure is `{ "fn": "error", "error": … }`, not a variant).
 */
export type UtilResponse = {
    "fn": "project";
    plan: RenderPlan;
} | {
    "fn": "planDelivery";
    entries: Array<DeliveryPlanEntry>;
} | {
    "fn": "planRetry";
    decision: RetryDecision;
} | {
    "fn": "linkIssue";
    link: PendingLink;
    dropped: Array<string>;
} | {
    "fn": "linkRedeem";
    outcome: LinkOutcome;
    identity?: ChannelIdentity;
} | {
    "fn": "validateNotice";
    notice: Notice;
} | {
    "fn": "validateQuestion";
    question: Question;
} | {
    "fn": "maskSecrets";
    text: string;
} | {
    "fn": "answerableKinds";
    kinds: Array<string>;
} | {
    "fn": "address";
    addressing: Addressing;
} | {
    "fn": "suggestMentions";
    suggestions: Array<SuggestedMention>;
} | {
    "fn": "mentionSpans";
    spans: Array<MentionSpan>;
} | {
    "fn": "nameSpans";
    spans: Array<NameSpan>;
} | {
    "fn": "intentOfLine";
    intent?: string;
} | {
    "fn": "orderIntents";
    chips: Array<IntentChip>;
} | {
    "fn": "classifyIntent";
    hit?: IntentHit;
} | {
    "fn": "matchCommand";
    found?: CommandMatch;
} | {
    "fn": "readConfirmation";
    answer?: ConfirmAnswer;
} | {
    "fn": "history";
    turns: Array<HistoryTurn>;
    /**
     * Messages that passed the exclusions but were cut by the budget (the oldest).
     */
    omitted: number;
    /**
     * The memory block, present only when the request had `recall` (contract 1.15.0).
     */
    recall?: RecallAnswer;
};
