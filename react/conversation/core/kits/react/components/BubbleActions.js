import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useCallback, useState } from 'react';
import { useKit } from '../context.js';
import { useEmit } from '../hooks.js';
import { ErrorLine } from '../render/parts.js';
/** The raw text of a message's own `text` parts: what its author edits (never shown as a plan, never sent unchanged). */
export function ownText(message) {
    return message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
}
/** A small field to write an edit or a reply under a bubble: Save sends it, Cancel closes it. */
function InlineEditor({ initial, submit, onDone }) {
    const { skin, t } = useKit();
    const { Button } = skin.primitives;
    const [value, setValue] = useState(initial);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const save = async () => {
        if (busy || value.trim() === '')
            return;
        setBusy(true);
        const code = await submit(value);
        setBusy(false);
        if (code === null)
            onDone();
        else
            setError(code);
    };
    return (_jsxs("div", { className: "vcc-editor", children: [_jsx("textarea", { value: value, disabled: busy, "aria-label": t('conv.composer.placeholder'), onChange: (event) => setValue(event.target.value) }), _jsx(Button, { kind: "primary", disabled: busy || value.trim() === '', busy: busy, onClick: () => void save(), children: t('conv.message.save') }), _jsx(Button, { kind: "neutral", disabled: busy, onClick: onDone, children: t('conv.message.cancel') }), error === null ? null : _jsx(ErrorLine, { code: error })] }));
}
/** Sends one input, resolving the host's error code or `null` when it was taken. */
function useRun() {
    const emit = useEmit();
    return useCallback(async (input) => {
        const result = await emit(input);
        return result.ok ? null : result.code;
    }, [emit]);
}
/** The reactions of the host's palette: each press toggles one (`reaction { active }`). */
function ReactionButtons({ message, reactions, run }) {
    const { skin, t } = useKit();
    const { Button } = skin.primitives;
    const [reacted, setReacted] = useState(new Set());
    const react = async (reaction) => {
        const active = !reacted.has(reaction);
        if ((await run({ type: 'reaction', messageId: message.id, reaction, active })) !== null)
            return;
        setReacted((prev) => new Set(active ? [...prev, reaction] : [...prev].filter((r) => r !== reaction)));
    };
    return (_jsx(_Fragment, { children: reactions.map((reaction) => (_jsx(Button, { kind: "plain", "aria-pressed": reacted.has(reaction), "aria-label": t('conv.message.react', { reaction }), onClick: () => void react(reaction), children: reaction }, reaction))) }));
}
const NO_ACTIONS = {};
const GESTURES = ['reply', 'edit', 'delete'];
/** Whether the app's `canAct` lets this gesture through for this message (a predicate that throws refuses). */
function allowed(actions, item, gesture) {
    if (!actions.canAct)
        return true;
    try {
        return actions.canAct(item, gesture) !== false;
    }
    catch {
        return false;
    }
}
/** The gestures offered on one message: the thread's flags narrowed by the app's per-message rights (`canAct`). */
export function actionsFor(item, actions) {
    if (!actions.canAct)
        return actions;
    const narrowed = { ...actions };
    for (const gesture of GESTURES)
        if (actions[gesture] && !allowed(actions, item, gesture))
            narrowed[gesture] = false;
    return narrowed;
}
/**
 * The gestures on one message: reply (`text { replyTo }`), edit, delete, reaction: each one input, rights decided by the host. An app
 * that owns reply, edit or delete (`onReply`, `onEdit`, `onDelete`) is called instead of the inline field or of the `delete` output;
 * its own menu closes the row.
 */
export function BubbleActions({ item, actions = NO_ACTIONS, menu }) {
    const { message } = item;
    const { skin, t } = useKit();
    const { Button } = skin.primitives;
    const run = useRun();
    const [mode, setMode] = useState(null);
    const target = { messageId: message.id, author: message.author, at: message.at };
    const reactions = actions.reactions ?? [];
    if (!actions.reply && !actions.edit && !actions.delete && reactions.length === 0 && !menu)
        return null;
    const remove = () => {
        if (actions.onDelete)
            actions.onDelete(item);
        else
            void run({ type: 'delete', target });
    };
    const threaded = message.threadId === undefined ? {} : { threadId: message.threadId };
    return (_jsxs("div", { className: "vcc-bubble__actions", children: [actions.reply ? _jsx(Button, { kind: "plain", onClick: () => (actions.onReply ? actions.onReply(message) : setMode('reply')), children: t('conv.message.reply') }) : null, actions.edit ? _jsx(Button, { kind: "plain", onClick: () => (actions.onEdit ? actions.onEdit(message) : setMode('edit')), children: t('conv.message.edit') }) : null, actions.delete ? _jsx(Button, { kind: "plain", onClick: remove, children: t('conv.message.delete') }) : null, _jsx(ReactionButtons, { message: message, reactions: reactions, run: run }), menu, mode === 'edit' ? _jsx(InlineEditor, { initial: ownText(message), onDone: () => setMode(null), submit: (text) => run({ type: 'edit', target, text }) }) : null, mode === 'reply' ? _jsx(InlineEditor, { initial: "", onDone: () => setMode(null), submit: (text) => run({ type: 'text', text, replyTo: message.id, ...threaded }) }) : null] }));
}
