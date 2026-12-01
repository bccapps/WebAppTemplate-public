import { jsx as _jsx } from "react/jsx-runtime";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { Fragment, useMemo } from 'react';
import { useKit, useThread } from './context.js';
import { useBubble } from './bubbleContext.js';
const SAFE_CLASS = /^[A-Za-z0-9_ -]{1,128}$/;
const SAFE_TONE = /^[a-z][a-z0-9-]{0,31}$/;
const SAFE_REF = /^[\w.:-]{1,128}$/;
const isDecoration = (piece) => {
    if (typeof piece !== 'object' || piece === null)
        return false;
    const { type, text } = piece;
    return (type === 'mark' || type === 'span') && typeof text === 'string';
};
const textOf = (piece) => (typeof piece === 'string' ? piece : piece.text);
function DecorationView({ deco }) {
    const Tag = deco.type;
    const classes = ['vcc-deco', deco.tone !== undefined && SAFE_TONE.test(deco.tone) ? `vcc-deco--${deco.tone}` : '', deco.className !== undefined && SAFE_CLASS.test(deco.className) ? deco.className : '']
        .filter((name) => name !== '')
        .join(' ');
    return (_jsx(Tag, { className: classes, ...(deco.title === undefined ? {} : { title: deco.title }), ...(deco.ref !== undefined && SAFE_REF.test(deco.ref) ? { 'data-vcc-ref': deco.ref } : {}), children: deco.text }));
}
/** A run through the app's decorator, kept only when the pieces read back as the run itself; otherwise the run, untouched. */
export function decorateRun(run, decorator, context) {
    if (run === '')
        return run;
    let pieces;
    try {
        pieces = decorator(run, context);
    }
    catch {
        return run;
    }
    if (!Array.isArray(pieces) || !pieces.every((piece) => typeof piece === 'string' || isDecoration(piece)))
        return run;
    if (pieces.map(textOf).join('') !== run)
        return run;
    if (!pieces.some(isDecoration))
        return run;
    return pieces.map((piece, index) => _jsx(Fragment, { children: typeof piece === 'string' ? piece : _jsx(DecorationView, { deco: piece }) }, index));
}
/** The decoration of a text run for the component that draws it, or `undefined` when the app gave no decorator. */
export function useDecorate() {
    const decorator = useKit().slots.textDecorator;
    const { participants, selfId, conversationId } = useThread();
    const bubble = useBubble();
    return useMemo(() => {
        if (decorator === undefined)
            return undefined;
        const context = {
            mine: bubble?.mine === true,
            participants,
            ...(bubble?.messageId === undefined ? {} : { messageId: bubble.messageId }),
            ...(bubble?.author === undefined ? {} : { author: bubble.author }),
            ...(conversationId === undefined ? {} : { conversationId }),
        };
        return (run) => decorateRun(run, decorator, context);
        // `selfId` is folded into `bubble.mine`.
    }, [decorator, participants, conversationId, bubble?.messageId, bubble?.author, bubble?.mine, selfId]);
}
