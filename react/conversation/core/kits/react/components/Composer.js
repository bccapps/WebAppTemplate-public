import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MentionList } from '../composer/MentionList.js';
import { StagedFiles } from '../composer/StagedFiles.js';
import { SuggestionChips, useSuggestions } from '../composer/SuggestionChips.js';
import { useComposerField } from '../composer/useComposerField.js';
import { useMentions } from '../composer/useMentions.js';
import { useSend } from '../composer/useSend.js';
import { RECOGNISE_MAX, coreLang, parseSlash } from '../composerLogic.js';
import { useKit, useThread } from '../context.js';
import { useCore, useEmit, useNow, useTextOf } from '../hooks.js';
import { ErrorLine } from '../render/parts.js';
import { ChoiceChips } from './ChoiceChips.js';
const TYPING_IDLE_MS = 3000;
/** `typing { active }` while the person types: on at the first key, off after a quiet moment (host clock), at the send, or when emptied. */
function useTyping(value, enabled, edits) {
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
        if (!enabled || edits === 0)
            return;
        if (value === '') {
            if (active)
                set(false);
            return;
        }
        lastKey.current = clock.now();
        if (!active)
            set(true);
    }, [edits]);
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
/** Stages what the app's picker uploaded (the `files` port), up to its `maxFiles`; a failing picker is an error line, never a crash. */
function useStaging(field, send) {
    const files = useKit().ports.files;
    const { setFiles } = field;
    const full = files?.maxFiles !== undefined && field.files.length >= files.maxFiles;
    const pick = files
        ? async () => {
            try {
                const picked = await files.pick();
                const list = picked === null ? [] : Array.isArray(picked) ? picked : [picked];
                if (list.length === 0)
                    return;
                setFiles((current) => {
                    const fresh = list.filter((file) => !current.some((known) => known.ref === file.ref));
                    return [...current, ...fresh].slice(0, files.maxFiles ?? Number.POSITIVE_INFINITY);
                });
            }
            catch {
                send.setError('PICK_FAILED');
            }
        }
        : undefined;
    const remove = (file) => {
        setFiles((current) => current.filter((known) => known.ref !== file.ref));
        try {
            void Promise.resolve(files?.remove?.(file)).catch(() => undefined);
        }
        catch {
            // The app's cleanup failing changes nothing for the person.
        }
    };
    return { pick, remove, full };
}
function ComposerBar({ props, field, send, staging }) {
    const { skin, t, ports } = useKit();
    const { Button } = skin.primitives;
    const emit = useEmit();
    const locked = props.lock !== undefined;
    const attachments = ports.attachments;
    const legacy = attachments?.pick ? () => attachments.pick?.() ?? Promise.resolve(null) : undefined;
    const attach = staging.pick ?? (legacy ? () => pickFile(legacy, emit, field.text, field.setText) : undefined);
    return (_jsxs("div", { className: "vcc-composer__bar", children: [props.shortcuts?.map((shortcut) => (_jsx(Button, { kind: "plain", disabled: locked, onClick: () => void emit({ type: 'invoke', command: shortcut.command, ...(shortcut.slots ? { slots: shortcut.slots } : {}) }), children: shortcut.label }, shortcut.command))), attach ? (_jsx(Button, { kind: "plain", disabled: locked || staging.full, onClick: () => void attach(), children: t('conv.composer.attach') })) : null, _jsx(Button, { kind: "primary", disabled: locked || (field.text.trim() === '' && field.files.length === 0), busy: send.pending > 0, onClick: () => void send.submit(), children: t('conv.composer.send') })] }));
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
 *
 * Optional, through ports (the composer is complete without any): `mentions` (`@` suggestions, keyboard-driven), `drafts` (the field
 * kept per conversation, in memory by default), `files` (files staged and sent with the message), `suggestions` (the app's chips above the field).
 */
export function Composer(props) {
    const { t, ports } = useKit();
    const { conversationId } = useThread();
    const textOf = useTextOf();
    const field = useComposerField(props.draft, props.draftKey ?? conversationId);
    const stopTyping = useTyping(field.text, props.typingEvents !== false, field.edits);
    const send = useSend(props, field, stopTyping);
    const staging = useStaging(field, send);
    const hints = useHints(field.text, props);
    const offers = useSuggestions({ ...(conversationId === undefined ? {} : { conversationId }), ...(props.threadId === undefined ? {} : { threadId: props.threadId }) });
    const input = useRef(null);
    const [caret, setCaret] = useState(0);
    const nextCaret = useRef(null);
    const mentions = useMentions({
        port: ports.mentions,
        text: field.text,
        caret,
        context: { ...(conversationId === undefined ? {} : { conversationId }), ...(props.threadId === undefined ? {} : { threadId: props.threadId }) },
        onPick: (text, at) => {
            nextCaret.current = at;
            field.setText(text);
            setCaret(at);
        },
    });
    useLayoutEffect(() => {
        if (nextCaret.current === null || input.current === null)
            return;
        input.current.setSelectionRange(nextCaret.current, nextCaret.current);
        nextCaret.current = null;
    });
    const locked = props.lock !== undefined;
    const onKeyDown = (event) => {
        if (mentions.onKeyDown(event)) {
            event.preventDefault();
            return;
        }
        if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing)
            return;
        event.preventDefault();
        void send.submit();
    };
    const onOffer = (suggestion) => {
        if (suggestion.mode === 'fill' && suggestion.command === undefined) {
            const line = suggestion.text ?? suggestion.label;
            field.setText((current) => (current === '' ? line : `${current} ${line}`));
            input.current?.focus();
            return;
        }
        void send.offer(suggestion);
    };
    const state = locked ? 'locked' : send.pending > 0 ? 'sending' : hints.command ? 'commandRecognized' : hints.intent ? 'suggesting' : field.text || field.files.length > 0 ? 'typing' : 'idle';
    const withMentions = ports.mentions !== undefined;
    return (_jsxs("form", { className: "vcc-composer", "data-vcc-state": state, onSubmit: (event) => event.preventDefault(), children: [chipsOf(props), _jsx(SuggestionChips, { suggestions: offers, disabled: locked, onPick: onOffer }), locked ? _jsx("p", { className: "vcc-composer__locked", role: "status", children: t(`conv.composer.locked.${props.lock}`) }) : null, _jsx("textarea", { ref: input, className: "vcc-composer__field", value: field.text, rows: 1, disabled: locked, placeholder: t('conv.composer.placeholder'), "aria-label": t('conv.composer.placeholder'), ...(withMentions ? { 'aria-autocomplete': 'list' } : {}), ...(mentions.open ? { 'aria-controls': mentions.listId, 'aria-activedescendant': mentions.optionId(mentions.active) } : {}), onChange: (event) => {
                    field.setText(event.target.value);
                    setCaret(event.target.selectionStart);
                }, onSelect: (event) => setCaret(event.currentTarget.selectionStart), onKeyDown: onKeyDown }), withMentions ? _jsx(MentionList, { mentions: mentions }) : null, _jsx(StagedFiles, { files: field.files, disabled: locked, onRemove: staging.remove }), hints.intent ? _jsx("p", { className: "vcc-composer__hint", children: t('conv.composer.suggest', { label: textOf(hints.intent.label) }) }) : null, hints.command ? _jsx("p", { className: "vcc-composer__hint", children: t('conv.composer.command', { command: hints.command }) }) : null, _jsx(ComposerBar, { props: props, field: field, send: send, staging: staging }), send.error === null ? null : _jsx(ErrorLine, { code: send.error })] }));
}
async function pickFile(pick, emit, caption, setValue) {
    const file = await pick();
    if (file === null)
        return;
    const result = await emit({ type: 'attachment', ...file, ...(caption.trim() === '' ? {} : { caption }) });
    if (result.ok && caption.trim() !== '')
        setValue('');
}
