import type { ReactElement } from 'react';
import type { Conversation } from '../../../facade/esm/index.js';
import type { MessageActions, ThreadItem } from '../types.js';
export interface ConversationThreadProps {
    conversation: Conversation;
    /** In order, each message with the plan projected for this surface (the host projects through the `project` port). */
    items: ThreadItem[];
    status?: 'loading' | 'ready' | 'loadingOlder';
    threadId?: string;
    /** The participant who looks (their bubbles are `mine`, their own messages are never reported read). */
    selfId?: string;
    /** Mark of the host: the first unread message (a separator names it). */
    unreadFromMessageId?: string;
    actions?: MessageActions;
    onLoadOlder?: () => void;
    onRetry?: (messageId: string) => void;
}
/**
 * The thread of a conversation: its messages, notices and questions in order, the unread separator, « load earlier », and the
 * states `loading`, `empty`, `ready`, `loadingOlder`. Outputs: those of the components it holds, `read { messageId }` when the last
 * message of someone else is seen, and a `focus` when the person enters the thread.
 */
export declare function ConversationThread(props: ConversationThreadProps): ReactElement;
