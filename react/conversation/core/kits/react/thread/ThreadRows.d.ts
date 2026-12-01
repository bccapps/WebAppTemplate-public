import type { ReactElement } from 'react';
import type { MessageActions, MessageItem } from '../types.js';
import type { DayOptions, FoldOptions, ThreadRow } from './layout.js';
/** What every row of the thread shares: the options and marks the thread was given. */
export interface RowsEnv {
    days: DayOptions | false;
    now: number;
    /** The last message of someone else: the one whose visibility reports `read`. */
    last: MessageItem | undefined;
    readRef: (node: HTMLElement | null) => void;
    unreadFromMessageId: string | undefined;
    unreadLabel: boolean;
    fold: FoldOptions | undefined;
    actions: MessageActions | undefined;
    onRetry: ((messageId: string) => void) | undefined;
    onDiscard: ((messageId: string) => void) | undefined;
}
/** The rows of the thread, in order: messages, notices, questions, and the rows of the app with the rows they hold. */
export declare function ThreadRows({ rows, env }: {
    rows: ThreadRow[];
    env: RowsEnv;
}): ReactElement;
