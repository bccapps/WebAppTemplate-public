import type { ReactElement } from 'react';
import type { Message } from '../../../facade/esm/index.js';
import type { MessageActions } from '../types.js';
/** The raw text of a message's own `text` parts: what its author edits (never shown as a plan, never sent unchanged). */
export declare function ownText(message: Message): string;
export interface BubbleActionsProps {
    message: Message;
    actions: MessageActions;
}
/** The gestures on one message: reply (`text { replyTo }`), edit, delete, reaction: each one input, rights decided by the host. */
export declare function BubbleActions({ message, actions }: BubbleActionsProps): ReactElement | null;
