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
    /** Whether the thread follows its bottom: the reader is there, whatever the content or the box did under them. */
    following: () => boolean;
    /** Scrolls to the last item and resumes following. */
    jump: () => void;
}
type ScrollBox = Pick<HTMLElement, 'scrollHeight' | 'scrollTop' | 'clientHeight'>;
/** Where the view stood, in a box of which height. */
export type ScrollPlace = Pick<HTMLElement, 'scrollTop' | 'clientHeight'>;
export declare const placeOf: ({ scrollTop, clientHeight }: ScrollPlace) => ScrollPlace;
/** Whether the view is within `threshold` px of the bottom. */
export declare const nearBottom: (box: ScrollBox, threshold: number) => boolean;
/**
 * Whether the view still follows the bottom after a scroll event, `known` being its place before it. Away from the bottom, the reader
 * left it when the view moved. A box that changed height (the chips of the composer back on two rows, a keyboard) moves the bottom
 * away by itself, and the browser may then shift the view down: only a move up is the reader's there.
 */
export declare function followsAfterScroll(following: boolean, known: ScrollPlace, box: ScrollBox, threshold: number): boolean;
/**
 * Sticks the thread to its bottom while the reader is there, and leaves them alone once they scrolled up: new items are then
 * counted (`unseen`) for a « new messages » button. A message the reader wrote always brings the view down; earlier items
 * loaded above (« show earlier ») keep the reader's place; a thread resized under a reader at the bottom stays at the bottom.
 * Without options it does nothing.
 */
export declare function useFollow(options: FollowOptions | false, root: RefObject<HTMLElement | null>, items: ThreadItem[], selfId: string | undefined): Follow;
export {};
