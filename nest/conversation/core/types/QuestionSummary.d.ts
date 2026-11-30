/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { LabeledField } from "./LabeledField";
import type { Text } from "./Text";
/**
 * What a question shows: the app's summary, never a raw tool argument. Shape of vx-public `InteractionSummary`,
 * except that `fields` is required here: the host/kit adapter turns an absent vx-public `fields` into an empty list.
 */
export type QuestionSummary = {
    title: Text;
    body?: Text;
    fields: Array<LabeledField>;
    /**
     * Relative path of the app where the question is shown in context; checked by lot C1 (a path, no query
     * string, so no `?token=`).
     */
    url?: string;
};
