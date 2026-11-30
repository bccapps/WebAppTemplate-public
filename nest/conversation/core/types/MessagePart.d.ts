/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ActionButton } from "./ActionButton";
import type { CardState } from "./CardState";
import type { ChoiceOption } from "./ChoiceOption";
import type { LabeledField } from "./LabeledField";
import type { Scalar } from "./Scalar";
import type { Text } from "./Text";
import type { TextFormat } from "./TextFormat";
/**
 * A part of a message.
 */
export type MessagePart = {
    "type": "text";
    format: TextFormat;
    text: string;
} | {
    "type": "attachment";
    ref: string;
    mime: string;
    name: string;
    size: number;
} | {
    "type": "card";
    /**
     * Card type of the app (`decision`, `deliverable`…).
     */
    cardType: string;
    ref: string;
    state: CardState;
    summary: Text;
    /**
     * Relative path of the app where the card is shown in full (a degraded surface links to it); checked by
     * lot C1 (a path, no query string, so no `?token=`).
     */
    url?: string;
    fields: Array<LabeledField>;
    actions: Array<ActionButton>;
} | {
    "type": "choices";
    prompt?: Text;
    options: Array<ChoiceOption>;
} | {
    "type": "notice";
    noticeType: string;
    /**
     * Non-sensitive ids only, never a content or personal data: the host flattens the nested meta of its
     * own notices into scalars (same rule as [`Notice::data`](super::interaction::Notice)).
     */
    data: {
        [key in string]?: Scalar;
    };
} | {
    "type": "progress";
    label: Text;
    permille?: number;
} | {
    "type": "streamDelta";
    seq: number;
    text: string;
};
