import type { ReactElement } from 'react';
import type { Conversation } from '../../../facade/esm/index.js';
import type { DayOptions, FoldOptions, GroupOptions } from '../thread/layout.js';
import type { FollowOptions } from '../thread/useFollow.js';
import type { MessageActions, ThreadItem } from '../types.js';
export interface ConversationThreadProps {
    conversation: Conversation;
    /**
     * In order, each message with the plan projected for this surface (the host projects through the `project` port), the notices, the
     * questions, and the rows of the app (`HostItem`: a line between messages, a run of messages folded behind a toggle).
     */
    items: ThreadItem[];
    status?: 'loading' | 'ready' | 'loadingOlder';
    threadId?: string;
    /** The participant who looks (their bubbles are `mine`, their own messages are never reported read). */
    selfId?: string;
    /** Mark of the host: the first unread message (a separator names it). */
    unreadFromMessageId?: string;
    /** The unread separator carries its words (« New messages ») instead of being a bare rule. Default: off. */
    unreadLabel?: boolean;
    actions?: MessageActions;
    onLoadOlder?: () => void;
    onRetry?: (messageId: string) => void;
    /** Discard of a failed message (a « Discard » button next to Retry): the host drops it. Without it there is no button. */
    onDiscard?: (messageId: string) => void;
    /** A line names each new day (« Today », « Yesterday », the date). Default: off. */
    daySeparators?: boolean | DayOptions;
    /** Consecutive messages of one author collapse their header (name and time stay for screen readers). Default: off. */
    groupAuthors?: boolean | GroupOptions;
    /** Long (or app-chosen) messages are folded behind « Show more ». Default: off. */
    fold?: FoldOptions;
    /**
     * Stick to the bottom unless the reader scrolled up; a « new messages » button then counts what arrived. The thread scrolls
     * itself (give it a height in your layout) unless `container` names the element that scrolls. Default: off.
     */
    follow?: boolean | FollowOptions;
    /**
     * The bottom of the thread came into view (`true`) or left it (`false`): once at mount, then at each change. The app marks the
     * conversation read while it is visible. Reads the scroller and threshold of `follow` (the thread itself by default).
     */
    onAtBottomChange?: (atBottom: boolean) => void;
}
/**
 * The thread of a conversation: its messages, notices and questions in order, the unread separator, « load earlier », and the
 * states `loading`, `empty`, `ready`, `loadingOlder`. Outputs: those of the components it holds, `read { messageId }` when the last
 * message of someone else is seen, and a `focus` when the person enters the thread.
 */
export declare function ConversationThread(props: ConversationThreadProps): ReactElement;
