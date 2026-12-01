/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { insertMention, mentionAt } from '../composerLogic.js';
/** Most suggestions shown at once. */
export const MENTION_MAX = 8;
/**
 * The `@` suggestions of the composer: asks the `mentions` port for the text typed after the `@` at the caret, keeps the answer in
 * order, and handles ArrowDown / ArrowUp (wrapping), Enter or Tab (choose), Escape (close until the token changes).
 */
export function useMentions({ port, text, caret, context, onPick }) {
    const token = port === undefined ? null : mentionAt(text, caret);
    const query = token?.query;
    const tokenKey = token === null ? null : `${token.start}:${token.query}`;
    const contextKey = JSON.stringify(context);
    const [items, setItems] = useState([]);
    const [active, setActive] = useState(0);
    const [closed, setClosed] = useState(null);
    const listId = useId();
    useEffect(() => {
        if (port === undefined || query === undefined) {
            setItems((current) => (current.length === 0 ? current : []));
            return undefined;
        }
        let live = true;
        Promise.resolve()
            .then(() => port.suggest(query, context))
            .then((list) => {
            if (!live)
                return;
            setItems(Array.isArray(list) ? list.slice(0, MENTION_MAX) : []);
            setActive(0);
        }, () => live && setItems([]));
        return () => {
            live = false;
        };
        // `contextKey` stands for `context`: the object is rebuilt at each render.
    }, [port, query, contextKey]);
    const open = token !== null && items.length > 0 && closed !== tokenKey;
    const choose = useCallback((index) => {
        const item = items[index];
        if (item === undefined || token === null)
            return;
        const next = insertMention(text, caret, token, item.insert ?? `@${item.label}`);
        setItems([]);
        setClosed(null);
        onPick(next.text, next.caret);
    }, [items, token, text, caret, onPick]);
    const onKeyDown = (event) => {
        if (!open || event.nativeEvent.isComposing)
            return false;
        switch (event.key) {
            case 'ArrowDown':
                setActive((index) => (index + 1) % items.length);
                return true;
            case 'ArrowUp':
                setActive((index) => (index - 1 + items.length) % items.length);
                return true;
            case 'Enter':
            case 'Tab':
                if (event.shiftKey)
                    return false;
                choose(active);
                return true;
            case 'Escape':
                setClosed(tokenKey);
                return true;
            default:
                return false;
        }
    };
    return { open, items, active, listId, optionId: (index) => `${listId}-${index}`, choose, onKeyDown };
}
