import type { RefObject } from 'react';
import type { ThreadItem } from '../types.js';
/** Options of the scroll-follow (`follow`). */
export interface FollowOptions {
    /** Distance from the bottom (px) under which the reader counts as « at the bottom » (default 48). */
    threshold?: number;
    /** The element that scrolls, when it is not the thread itself (a page, a panel of the app). */
    container?: () => HTMLElement | null;
}
export interface Follow {
    /** Items added after the last one the reader saw while scrolled up. */
    unseen: number;
    /** Scrolls to the last item and resumes following. */
    jump: () => void;
}
/**
 * Sticks the thread to its bottom while the reader is there, and leaves them alone once they scrolled up: new items are then
 * counted (`unseen`) for a « new messages » button. A message the reader wrote always brings the view down; earlier items
 * loaded above (« show earlier ») keep the reader's place. Without options it does nothing.
 */
export declare function useFollow(options: FollowOptions | false, root: RefObject<HTMLElement | null>, items: ThreadItem[], selfId: string | undefined): Follow;
