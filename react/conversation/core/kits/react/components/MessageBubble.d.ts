import type { ReactElement } from 'react';
import type { MessageActions, MessageItem } from '../types.js';
export interface MessageBubbleProps {
    item: MessageItem;
    actions?: MessageActions;
    /** Retry of a `failed` message: the host resends it (the kit emits nothing of its own). */
    onRetry?: () => void;
    /** Discard of a `failed` message: the host drops it (the kit emits nothing of its own). Drawn next to Retry; without it there is no button. */
    onDiscard?: () => void;
    /** Follows a message of the same author: the author's name and the time stay for a screen reader and leave the eye. */
    grouped?: boolean;
    /** Fold the body to a bounded height behind a « Show more » button (see `Foldable`). */
    fold?: boolean;
}
/**
 * One message, drawn from its plan (contract §2.3), never part by part: the text and cards of the plan, its buttons, its files.
 * States: `sending`, `sent`, `failed` (retry), `streaming` (the plan has `edits`: the text is replaced at each new plan, dots
 * follow), `edited`, `deleted`. The author's name is host data drawn as text.
 */
export declare function MessageBubble({ item, actions, onRetry, onDiscard, grouped, fold }: MessageBubbleProps): ReactElement;
