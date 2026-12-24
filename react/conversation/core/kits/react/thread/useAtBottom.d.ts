import type { RefObject } from 'react';
import type { FollowOptions } from './useFollow.js';
/**
 * Tells the app when the bottom of the thread comes into view or leaves it (`onAtBottomChange`): once at mount, then only when the
 * answer changes. The scroller and the threshold are those of `follow` (the thread itself, or `follow.container`).
 *
 * The answer follows the reader's own scrolling. With `follow` on it is the thread's own (`isFollowing`, updated first: `useFollow` is
 * called before this hook): content that grows or a box that shrinks under a still reader is not the bottom being left. Without it, the
 * geometry is read again when the items change (a message that arrived below the visible part is not « at the bottom »).
 */
export declare function useAtBottom(onChange: ((atBottom: boolean) => void) | undefined, root: RefObject<HTMLElement | null>, options: FollowOptions | false, itemsSignal: unknown, isFollowing: () => boolean): void;
