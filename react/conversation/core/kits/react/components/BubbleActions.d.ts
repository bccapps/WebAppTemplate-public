import type { ReactElement, ReactNode } from 'react';
import type { Message } from '../../../facade/esm/index.js';
import type { MessageActions, MessageItem } from '../types.js';
/** The raw text of a message's own `text` parts: what its author edits (never shown as a plan, never sent unchanged). */
export declare function ownText(message: Message): string;
export interface BubbleActionsProps {
    message: Message;
    actions?: MessageActions;
    /** The app's own gestures (`slots.bubble.menu`), at the end of the row. */
    menu?: ReactNode;
}
/** The gestures offered on one message: the thread's flags narrowed by the app's per-message rights (`canAct`). */
export declare function actionsFor(item: MessageItem, actions: MessageActions): MessageActions;
/**
 * The gestures on one message: reply (`text { replyTo }`), edit, delete, reaction: each one input, rights decided by the host. An app
 * that owns reply or edit (`onReply`, `onEdit`) is called instead of the inline field; its own menu closes the row.
 */
export declare function BubbleActions({ message, actions, menu }: BubbleActionsProps): ReactElement | null;
