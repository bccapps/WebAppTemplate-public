import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useKit } from '../context.js';
import { useCore, useEmit, useNow, useTextOf } from '../hooks.js';
import { RECOGNISE_MAX, coreLang, inputOfLine, parseSlash } from '../composerLogic.js';
import { ErrorLine } from '../render/parts.js';
import { ChoiceChips } from './ChoiceChips.js';
const TYPING_IDLE_MS = 3000;
/** `intentOfLine` for a line, at send time (the field's own hint may be a tick behind). */
function useRecogniser(props) {
    const { core } = useKit().ports;
    const { intents, translations, kind } = props;
    return useCallback(async (line) => {
        if (!intents || intents.length === 0 || line.length > RECOGNISE_MAX)
            return undefined;
        try {
            const answer = await core({ fn: 'intentOfLine', line, intents, ...(translations ? { translations } : {}), ...(kind ? { kind } : {}) });
            return answer.fn === 'intentOfLine' ? answer.intent : undefined;
        }
        catch {
            return undefined;
        }
    }, [core, intents, translations, kind]);
}
/** `typing { active }` while the person types: on at the first key, off after a quiet moment (host clock), at the send, or when emptied. */
function useTyping(value, enabled) {
    const emit = useEmit();
    const [active, setActive] = useState(false);
    const lastKey = useRef(0);
    const { clock } = useKit().ports;
    const now = useNow(active, 1000);
    const set = useCallback((next) => {
        setActive(next);
        void emit({ type: 'typing', active: next });
    }, [emit]);
    useEffect(() => {
        if (!enabled)
            return;
        if (value === '') {
            if (active)
                set(false);
            return;
        }
        lastKey.current = clock.now();
        if (!active)
            set(true);
    }, [value]);
    useEffect(() => {
        if (active && now - lastKey.current >= TYPING_IDLE_MS)
            set(false);
    }, [now]);
    return useCallback(() => {
        if (active)
            set(false);
    }, [active, set]);
}
function useHints(value, props) {
    const { i18n } = useKit().ports;
    const { intents, translations, kind, commands, slots } = props;
    const eligible = value.trim() !== '' && value.length <= RECOGNISE_MAX && parseSlash(value) === null;
    const of = useCore(eligible && intents && intents.length > 0
        ? { fn: 'intentOfLine', line: value, intents, ...(translations ? { translations } : {}), ...(kind ? { kind } : {}) }
        : null, 'intentOfLine');
    const match = useCore(eligible && commands && commands.length > 0
        ? { fn: 'matchCommand', text: value, commands, slots: slots ?? {}, lang: coreLang(i18n.lang) }
        : null, 'matchCommand');
    return { intent: intents?.find((entry) => entry.id === of?.intent), command: match?.found?.command };
}
/** The text of the field; a draft the host gives back (after a failure) replaces it when it changes. */
function useDraftValue(draft) {
    const [value, setValue] = useState(draft ?? '');
    const [last, setLast] = useState(draft);
    if (draft !== last) {
        setLast(draft);
        if (draft !== undefined)
            setValue(draft);
    }
    return [value, setValue];
}
/** What sending the field does: a command, or a text with the intent the core recognised; the burst is the core's, so nothing blocks the field. */
function useSend(props, value, setValue, stopTyping) {
    const emit = useEmit();
    const recognise = useRecogniser(props);
    const [pending, setPending] = useState(0);
    const [error, setError] = useState(null);
    const submit = async () => {
        const line = value;
        if (props.lock !== undefined || line.trim() === '')
            return;
        const intent = parseSlash(line) === null ? await recognise(line) : undefined;
        const { replyTo, replyToCard, threadId } = props;
        setValue('');
        stopTyping();
        setPending((n) => n + 1);
        const result = await emit(inputOfLine(line, { intent, replyTo, replyToCard, threadId }));
        setPending((n) => n - 1);
        if (result.ok)
            return;
        setError(result.code);
        setValue((current) => (current === '' ? line : current));
    };
    return { pending, error, submit };
}
function ComposerBar({ props, field }) {
    const { skin, t, ports } = useKit();
    const { Button } = skin.primitives;
    const emit = useEmit();
    const locked = props.lock !== undefined;
    const attachments = ports.attachments;
    const attach = attachments?.pick ? () => attachments.pick?.() ?? Promise.resolve(null) : undefined;
    return (_jsxs("div", { className: "vcc-composer__bar", children: [props.shortcuts?.map((shortcut) => (_jsx(Button, { kind: "plain", disabled: locked, onClick: () => void emit({ type: 'invoke', command: shortcut.command, ...(shortcut.slots ? { slots: shortcut.slots } : {}) }), children: shortcut.label }, shortcut.command))), attach ? (_jsx(Button, { kind: "plain", disabled: locked, onClick: () => void pickFile(attach, emit, field.value, field.setValue), children: t('conv.composer.attach') })) : null, _jsx(Button, { kind: "primary", disabled: locked || field.value.trim() === '', busy: field.pending > 0, onClick: () => void field.submit(), children: t('conv.composer.send') })] }));
}
function chipsOf(props) {
    if (!props.intents || props.intents.length === 0)
        return null;
    return (_jsx(ChoiceChips, { intents: {
            entries: props.intents,
            used: props.usedIntents ?? [],
            ...(props.kind === undefined ? {} : { kind: props.kind }),
            ...(props.threadId === undefined ? {} : { threadId: props.threadId }),
            ...(props.replyTo === undefined ? {} : { replyTo: props.replyTo }),
        } }));
}
/**
 * The field of a conversation. Enter sends, Shift+Enter breaks the line; `/name args` goes out as `command`; a line the core
 * recognises as an intent chip goes out with its `intent` (and « Did you mean: … ? » offers the chip); a phrase the core
 * would run as a command shows a hint (never a decision: the line still goes out as `text`). Lines are never merged and the
 * field is not blocked between two quick lines (the burst is the core's); a locked field says why and sends nothing.
 */
export function Composer(props) {
    const { t } = useKit();
    const textOf = useTextOf();
    const [value, setValue] = useDraftValue(props.draft);
    const stopTyping = useTyping(value, props.typingEvents !== false);
    const field = { value, setValue, ...useSend(props, value, setValue, stopTyping) };
    const hints = useHints(field.value, props);
    const locked = props.lock !== undefined;
    const onKeyDown = (event) => {
        if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing)
            return;
        event.preventDefault();
        void field.submit();
    };
    const state = locked ? 'locked' : field.pending > 0 ? 'sending' : hints.command ? 'commandRecognized' : hints.intent ? 'suggesting' : field.value ? 'typing' : 'idle';
    return (_jsxs("form", { className: "vcc-composer", "data-vcc-state": state, onSubmit: (event) => event.preventDefault(), children: [chipsOf(props), locked ? _jsx("p", { className: "vcc-composer__locked", role: "status", children: t(`conv.composer.locked.${props.lock}`) }) : null, _jsx("textarea", { className: "vcc-composer__field", value: field.value, rows: 1, disabled: locked, placeholder: t('conv.composer.placeholder'), "aria-label": t('conv.composer.placeholder'), onChange: (event) => field.setValue(event.target.value), onKeyDown: onKeyDown }), hints.intent ? _jsx("p", { className: "vcc-composer__hint", children: t('conv.composer.suggest', { label: textOf(hints.intent.label) }) }) : null, hints.command ? _jsx("p", { className: "vcc-composer__hint", children: t('conv.composer.command', { command: hints.command }) }) : null, _jsx(ComposerBar, { props: props, field: field }), field.error === null ? null : _jsx(ErrorLine, { code: field.error })] }));
}
async function pickFile(pick, emit, caption, setValue) {
    const file = await pick();
    if (file === null)
        return;
    const result = await emit({ type: 'attachment', ...file, ...(caption.trim() === '' ? {} : { caption }) });
    if (result.ok && caption.trim() !== '')
        setValue('');
}
