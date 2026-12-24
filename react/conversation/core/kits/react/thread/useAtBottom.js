/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { nearBottom } from './useFollow.js';
const DEFAULT_THRESHOLD = 48;
/**
 * Tells the app when the bottom of the thread comes into view or leaves it (`onAtBottomChange`): once at mount, then only when the
 * answer changes. The scroller and the threshold are those of `follow` (the thread itself, or `follow.container`).
 *
 * The answer follows the reader's own scrolling. With `follow` on it is the thread's own (`isFollowing`, updated first: `useFollow` is
 * called before this hook): content that grows or a box that shrinks under a still reader is not the bottom being left. Without it, the
 * geometry is read again when the items change (a message that arrived below the visible part is not « at the bottom »).
 */
export function useAtBottom(onChange, root, options, itemsSignal, isFollowing) {
    const callback = useRef(onChange);
    callback.current = onChange;
    const reported = useRef(null);
    const threshold = options === false ? DEFAULT_THRESHOLD : (options.threshold ?? DEFAULT_THRESHOLD);
    const container = options === false ? undefined : options.container;
    const scroller = useCallback(() => container?.() ?? root.current, [container, root]);
    const enabled = onChange !== undefined;
    const following = options !== false;
    const report = useCallback(() => {
        const node = scroller();
        if (node === null)
            return;
        const atBottom = following ? isFollowing() : nearBottom(node, threshold);
        if (reported.current === atBottom)
            return;
        reported.current = atBottom;
        callback.current?.(atBottom);
    }, [scroller, threshold, following, isFollowing]);
    useLayoutEffect(() => {
        if (!enabled)
            return;
        if (reported.current === null || !following)
            report();
    }, [enabled, itemsSignal, report, following]);
    useEffect(() => {
        const node = enabled ? scroller() : null;
        if (node === null)
            return undefined;
        node.addEventListener('scroll', report, { passive: true });
        return () => node.removeEventListener('scroll', report);
    }, [enabled, scroller, report]);
}
