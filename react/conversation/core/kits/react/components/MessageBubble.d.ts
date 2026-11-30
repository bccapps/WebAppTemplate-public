/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { ReactElement } from 'react';
import type { MessageActions, MessageItem } from '../types.js';
export interface MessageBubbleProps {
    item: MessageItem;
    actions?: MessageActions;
    /** Retry of a `failed` message: the host resends it (the kit emits nothing of its own). */
    onRetry?: () => void;
}
/**
 * One message, drawn from its plan (contract §2.3), never part by part: the text and cards of the plan, its buttons, its files.
 * States: `sending`, `sent`, `failed` (retry), `streaming` (the plan has `edits`: the text is replaced at each new plan, dots
 * follow), `edited`, `deleted`. The author's name is host data drawn as text.
 */
export declare function MessageBubble({ item, actions, onRetry }: MessageBubbleProps): ReactElement;
