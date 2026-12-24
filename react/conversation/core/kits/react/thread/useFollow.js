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
export const placeOf = ({ scrollTop, clientHeight }) => ({ scrollTop, clientHeight });
/** Whether the view is within `threshold` px of the bottom. */
export const nearBottom = (box, threshold) => box.scrollHeight - box.scrollTop - box.clientHeight <= threshold;
/**
 * Whether the view still follows the bottom after a scroll event, `known` being its place before it. Away from the bottom, the reader
 * left it when the view moved. A box that changed height (the chips of the composer back on two rows, a keyboard) moves the bottom
 * away by itself, and the browser may then shift the view down: only a move up is the reader's there.
 */
export function followsAfterScroll(following, known, box, threshold) {
    if (nearBottom(box, threshold))
        return true;
    const moved = box.scrollTop - known.scrollTop;
    return following && (box.clientHeight === known.clientHeight ? Math.abs(moved) < 1 : moved > -1);
}
/** Listens to the scroll of `node` and to the size of its box (where the platform tells it); the function returned stops both. */
function watchBox(node, onScroll, onResize) {
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize);
    node.addEventListener('scroll', onScroll, { passive: true });
    sizes?.observe(node);
    return () => {
        node.removeEventListener('scroll', onScroll);
        sizes?.disconnect();
    };
}
/**
 * Sticks the thread to its bottom while the reader is there, and leaves them alone once they scrolled up: new items are then
 * counted (`unseen`) for a « new messages » button. A message the reader wrote always brings the view down; earlier items
 * loaded above (« show earlier ») keep the reader's place; a thread resized under a reader at the bottom stays at the bottom.
 * Without options it does nothing.
 */
export function useFollow(options, root, items, selfId) {
    const enabled = options !== false;
    const threshold = options === false ? DEFAULT_THRESHOLD : (options.threshold ?? DEFAULT_THRESHOLD);
    const resolveContainer = options === false ? undefined : options.container;
    const pinned = useRef(true);
    const known = useRef({ scrollTop: 0, clientHeight: 0 });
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
        known.current = placeOf(node);
        previous.current = { first, last, height: node.scrollHeight };
    }, [items, enabled, scroller, selfId]);
    useEffect(() => {
        const node = enabled ? scroller() : null;
        if (node === null)
            return undefined;
        const stick = () => {
            if (pinned.current)
                node.scrollTop = node.scrollHeight;
            known.current = placeOf(node);
        };
        const onScroll = () => {
            pinned.current = followsAfterScroll(pinned.current, known.current, node, threshold);
            if (pinned.current) {
                seen.current = previous.current.last;
                setUnseen(0);
            }
            // Within the threshold the view stays where the reader put it.
            if (nearBottom(node, threshold))
                known.current = placeOf(node);
            else
                stick();
        };
        return watchBox(node, onScroll, stick);
    }, [enabled, scroller, threshold]);
    const jump = useCallback(() => {
        const node = scroller();
        if (node === null)
            return;
        node.scrollTop = node.scrollHeight;
        known.current = placeOf(node);
        pinned.current = true;
        seen.current = previous.current.last;
        setUnseen(0);
    }, [scroller]);
    const following = useCallback(() => pinned.current, []);
    return { unseen, following, jump };
}
