import { jsx as _jsx } from "react/jsx-runtime";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useEffect, useState } from 'react';
import { useKit } from '../context.js';
import { useDebounced } from '../hooks.js';
const DEFAULT_DEBOUNCE_MS = 250;
/**
 * The app's current offers: asked at mount and whenever the port says they changed; a failing port shows none. A port with `byText`
 * is also asked as the person types, with the text of the field in `context.text`, once typing paused (host clock).
 */
export function useSuggestions(base, text = '') {
    const port = useKit().ports.suggestions;
    const [list, setList] = useState([]);
    const byText = port?.byText;
    const debounceMs = typeof byText === 'object' ? (byText.debounceMs ?? DEFAULT_DEBOUNCE_MS) : DEFAULT_DEBOUNCE_MS;
    const typed = useDebounced(text, debounceMs, Boolean(byText));
    const context = byText ? { ...base, text: typed } : base;
    const contextKey = JSON.stringify(context);
    useEffect(() => {
        if (port === undefined) {
            setList((current) => (current.length === 0 ? current : []));
            return undefined;
        }
        let live = true;
        const refresh = () => {
            Promise.resolve()
                .then(() => port.list(context))
                .then((next) => live && setList(Array.isArray(next) ? next : []), () => live && setList([]));
        };
        refresh();
        const stop = port.subscribe?.(refresh);
        return () => {
            live = false;
            stop?.();
        };
        // `contextKey` stands for `context`: the object is rebuilt at each render.
    }, [port, contextKey]);
    return list;
}
/** Chips above the field (the app's offers): a press sends the chip's line, fills the field, or invokes its command. */
export function SuggestionChips({ suggestions, disabled, onPick }) {
    const { skin, t } = useKit();
    const { Button } = skin.primitives;
    if (suggestions.length === 0)
        return null;
    return (_jsx("div", { className: "vcc-chips vcc-suggestions", role: "group", "aria-label": t('conv.composer.suggestions'), children: suggestions.map((suggestion) => (_jsx(Button, { kind: "chip", disabled: disabled, "data-vcc-suggestion": suggestion.id, onClick: () => onPick(suggestion), children: suggestion.label }, suggestion.id))) }));
}
