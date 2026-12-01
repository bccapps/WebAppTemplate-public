/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isMessage, itemKey } from './layout.js';
const DEFAULT_THRESHOLD = 48;
/**
 * Sticks the thread to its bottom while the reader is there, and leaves them alone once they scrolled up: new items are then
 * counted (`unseen`) for a « new messages » button. A message the reader wrote always brings the view down; earlier items
 * loaded above (« show earlier ») keep the reader's place. Without options it does nothing.
 */
export function useFollow(options, root, items, selfId) {
    const enabled = options !== false;
    const threshold = options === false ? DEFAULT_THRESHOLD : (options.threshold ?? DEFAULT_THRESHOLD);
    const resolveContainer = options === false ? undefined : options.container;
    const pinned = useRef(true);
    const seen = useRef(null);
    const previous = useRef({ first: null, last: null, height: 0 });
    const [unseen, setUnseen] = useState(0);
    const scroller = useCallback(() => resolveContainer?.() ?? root.current, [resolveContainer, root]);
    useLayoutEffect(() => {
        const node = enabled ? scroller() : null;
        if (node === null)
            return;
        const keys = items.map(itemKey);
        const first = keys[0] ?? null;
        const last = keys.at(-1) ?? null;
        const before = previous.current;
        const lastItem = items.at(-1);
        const own = last !== before.last && lastItem !== undefined && isMessage(lastItem) && selfId !== undefined && lastItem.message.author === selfId;
        const prepended = before.first !== null && first !== before.first && keys.includes(before.first);
        if (prepended && !pinned.current)
            node.scrollTop += node.scrollHeight - before.height;
        if (pinned.current || own) {
            node.scrollTop = node.scrollHeight;
            pinned.current = true;
            seen.current = last;
            setUnseen(0);
        }
        else {
            const at = seen.current === null ? -1 : keys.lastIndexOf(seen.current);
            setUnseen(at < 0 ? 0 : keys.length - 1 - at);
        }
        previous.current = { first, last, height: node.scrollHeight };
    }, [items, enabled, scroller, selfId]);
    useEffect(() => {
        const node = enabled ? scroller() : null;
        if (node === null)
            return undefined;
        const onScroll = () => {
            pinned.current = node.scrollHeight - node.scrollTop - node.clientHeight <= threshold;
            if (pinned.current) {
                seen.current = previous.current.last;
                setUnseen(0);
            }
        };
        node.addEventListener('scroll', onScroll, { passive: true });
        return () => node.removeEventListener('scroll', onScroll);
    }, [enabled, scroller, threshold]);
    const jump = useCallback(() => {
        const node = scroller();
        if (node === null)
            return;
        node.scrollTop = node.scrollHeight;
        pinned.current = true;
        seen.current = previous.current.last;
        setUnseen(0);
    }, [scroller]);
    return { unseen, jump };
}
