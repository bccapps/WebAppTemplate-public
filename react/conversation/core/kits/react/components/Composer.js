import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MentionList } from '../composer/MentionList.js';
import { StagedFiles } from '../composer/StagedFiles.js';
import { SuggestionChips, useSuggestions } from '../composer/SuggestionChips.js';
import { useComposerField } from '../composer/useComposerField.js';
import { useMentions } from '../composer/useMentions.js';
import { useSend } from '../composer/useSend.js';
import { RECOGNISE_MAX, commandOfLine, coreLang, countedFiles } from '../composerLogic.js';
import { useKit, useThread } from '../context.js';
import { useCore, useEmit, useNow, useTextOf } from '../hooks.js';
import { ErrorLine } from '../render/parts.js';
import { ChoiceChips } from './ChoiceChips.js';
const TYPING_IDLE_MS = 3000;
/** The counter shows from this share of `maxLength`. */
const COUNTER_FROM = 0.9;
/** `repeatMs` when it is a usable interval (a positive, finite number of milliseconds), else `undefined`: sent once. */
const repeatOf = (repeatMs) => (repeatMs !== undefined && Number.isFinite(repeatMs) && repeatMs > 0 ? repeatMs : undefined);
/**
 * `typing { active }` while the person types: on at the first key, off after a quiet moment (host clock), at the send, or when emptied;
 * with `repeatMs`, `true` again at that interval while the typing lasts (the same host clock, no timer of the kit's own).
 */
function useTyping(value, enabled, edits, repeatMs) {
    const emit = useEmit();
    const [active, setActive] = useState(false);
    const lastKey = useRef(0);
    const lastSent = useRef(0);
    const { clock } = useKit().ports;
    const every = repeatOf(repeatMs);
    const now = useNow(active, every === undefined ? 1000 : Math.min(1000, every));
    const set = useCallback((next) => {
        lastSent.current = clock.now();
        setActive(next);
        void emit({ type: 'typing', active: next });
    }, [emit, clock]);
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
        if (!active)
            return;
        if (now - lastKey.current >= TYPING_IDLE_MS)
            return set(false);
        if (every === undefined || now - lastSent.current < every)
            return;
        lastSent.current = now;
        void emit({ type: 'typing', active: true });
    }, [now]);
    return useCallback(() => {
        if (active)
            set(false);
    }, [active, set]);
}
function useHints(value, props) {
    const { i18n } = useKit().ports;
    const { intents, translations, kind, commands, slots } = props;
    const eligible = props.edit === undefined && value.trim() !== '' && value.length <= RECOGNISE_MAX && commandOfLine(value, commands !== false) === null;
    const of = useCore(eligible && intents && intents.length > 0
        ? { fn: 'intentOfLine', line: value, intents, ...(translations ? { translations } : {}), ...(kind ? { kind } : {}) }
        : null, 'intentOfLine');
    const match = useCore(eligible && commands && commands.length > 0
        ? { fn: 'matchCommand', text: value, commands, slots: slots ?? {}, lang: coreLang(i18n.lang) }
        : null, 'matchCommand');
    return { intent: intents?.find((entry) => entry.id === of?.intent), command: match?.found?.command };
}
/**
 * Stages what the app's picker uploaded (the `files` port), up to its `maxFiles`: only the files that will be sent count, a refused one
 * (still listed, never sent) takes no place. A failing picker is an error line, never a crash.
 */
function useStaging(field, send) {
    const files = useKit().ports.files;
    const { setFiles } = field;
    const refused = (file) => send.files.statusOf(file).state === 'refused';
    const max = files?.maxFiles ?? Number.POSITIVE_INFINITY;
    const full = countedFiles(field.files, refused) >= max;
    const pick = files
        ? async () => {
            try {
                const picked = await files.pick();
                const list = picked === null ? [] : Array.isArray(picked) ? picked : [picked];
                if (list.length === 0)
                    return;
                setFiles((current) => {
                    const fresh = list.filter((file) => !current.some((known) => known.ref === file.ref));
                    return [...current, ...fresh.slice(0, Math.max(0, max - countedFiles(current, refused)))];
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
    const editing = props.edit !== undefined;
    const attachments = ports.attachments;
    const legacy = attachments?.pick ? () => attachments.pick?.() ?? Promise.resolve(null) : undefined;
    const attach = editing ? undefined : (staging.pick ?? (legacy ? () => pickFile(legacy, emit, field.text, field.setText) : undefined));
    return (_jsxs("div", { className: "vcc-composer__bar", children: [editing
                ? null
                : props.shortcuts?.map((shortcut) => (_jsx(Button, { kind: "plain", disabled: locked, onClick: () => void emit({ type: 'invoke', command: shortcut.command, ...(shortcut.slots ? { slots: shortcut.slots } : {}) }), children: shortcut.label }, shortcut.command))), attach ? (_jsx(Button, { kind: "plain", disabled: locked || staging.full, onClick: () => void attach(), children: t('conv.composer.attach') })) : null, _jsx(Button, { kind: "primary", disabled: !send.canSend, busy: send.pending > 0, onClick: () => void send.submit(), children: t(editing ? 'conv.message.save' : 'conv.composer.send') })] }));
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
/** The `@` port in effect: none while an edit is open when the port asked for that (`inEdit: false`). */
const mentionsFor = (port, editing) => (editing && port?.inEdit === false ? undefined : port);
/** What the app can do with the field: focus, read, replace, clear (the `ref` of the composer, and what a suggestion's `run` receives). */
function useComposerHandle(field, input, moveCaret, ref) {
    const text = useRef(field.text);
    text.current = field.text;
    const { replaceText, setText } = field;
    const handle = useMemo(() => ({
        focus: () => input.current?.focus(),
        setText: (next) => {
            replaceText(next);
            moveCaret(next.length);
            input.current?.focus();
        },
        clear: () => setText(''),
        getText: () => text.current,
    }), [input, moveCaret, replaceText, setText]);
    useImperativeHandle(ref, () => handle, [handle]);
    return handle;
}
/** Edit mode opens with the focus in the field. */
function useEditFocus(edit, input) {
    const key = edit?.target.messageId;
    useEffect(() => {
        if (key !== undefined)
            input.current?.focus();
    }, [key, input]);
}
function EditBanner({ edit }) {
    const { skin, t } = useKit();
    const { Button } = skin.primitives;
    return (_jsxs("div", { className: "vcc-composer__editing", role: "status", children: [_jsx("span", { children: t('conv.composer.editing') }), edit.onCancel ? _jsx(Button, { kind: "plain", onClick: edit.onCancel, children: t('conv.message.cancel') }) : null] }));
}
function Counter({ id, length, max }) {
    const { t } = useKit();
    if (length < Math.floor(max * COUNTER_FROM))
        return null;
    return (_jsx("p", { id: id, className: "vcc-composer__counter", role: "status", "data-vcc-limit": length >= max ? 'reached' : 'near', children: t('conv.composer.counter', { count: length, max }) }));
}
/**
 * The keys the composer takes before the browser does (after an open mention list): Escape leaves the edit, else calls `onEscape`;
 * ArrowUp in an empty field calls `onArrowUpEmpty`; Enter sends, Shift+Enter breaks the line.
 */
function useComposerKeys(props, text, send, mentionKeys) {
    const { edit, onEscape, onArrowUpEmpty } = props;
    return (event) => {
        if (mentionKeys(event)) {
            event.preventDefault();
            return;
        }
        if (event.nativeEvent.isComposing)
            return;
        const leave = edit ? edit.onCancel : onEscape;
        if (event.key === 'Escape' && leave) {
            event.preventDefault();
            event.stopPropagation();
            leave();
            return;
        }
        if (event.key === 'ArrowUp' && text === '' && !edit && onArrowUpEmpty && !event.shiftKey && !event.altKey) {
            event.preventDefault();
            onArrowUpEmpty();
            return;
        }
        if (event.key !== 'Enter' || event.shiftKey)
            return;
        event.preventDefault();
        void send.submit();
    };
}
/** The caret of the field, and a way for the kit or the app to move it after a text it wrote (applied once the field has the new text). */
function useCaret(input) {
    const [caret, setCaret] = useState(0);
    const next = useRef(null);
    const moveCaret = useCallback((at) => {
        next.current = at;
        setCaret(at);
    }, []);
    useLayoutEffect(() => {
        if (next.current === null || input.current === null)
            return;
        input.current.setSelectionRange(next.current, next.current);
        next.current = null;
    });
    return { caret, setCaret, moveCaret };
}
/** What pressing an offer chip does: the app's `run` (with the field handle), a fill of the field, or a send through the kit. */
function useOfferPress(field, send, handle, input) {
    return (suggestion) => {
        if (suggestion.run) {
            void Promise.resolve()
                .then(() => suggestion.run?.(handle))
                .catch(() => send.setError('ACTION_FAILED'));
            return;
        }
        if (suggestion.mode === 'fill' && suggestion.command === undefined) {
            const line = suggestion.text ?? suggestion.label;
            field.setText((current) => (current === '' ? line : `${current} ${line}`));
            input.current?.focus();
            return;
        }
        void send.offer(suggestion);
    };
}
/**
 * The field of a conversation. Enter sends, Shift+Enter breaks the line; `/name args` goes out as `command`; a line the core
 * recognises as an intent chip goes out with its `intent` (and « Did you mean: … ? » offers the chip); a phrase the core
 * would run as a command shows a hint (never a decision: the line still goes out as `text`). Lines are never merged and the
 * field is not blocked between two quick lines (the burst is the core's); a locked field says why and sends nothing.
 *
 * Optional, through ports (the composer is complete without any): `mentions` (`@` suggestions, keyboard-driven), `drafts` (the field
 * kept per conversation, in memory by default), `files` (files staged and sent with the message: per-file state, one grouped send),
 * `suggestions` (the app's chips above the field, fed by the typed text). Optional, through props: `edit` (edit mode), `maxLength`,
 * `onEscape`, `onArrowUpEmpty`, `commands: false` (no `/` command), `typing.repeatMs`, `quote` and `note` (lines of the app above and
 * under the field), and a `ref` that focuses, reads and replaces the field.
 */
export function Composer(props) {
    const { t, ports } = useKit();
    const { conversationId } = useThread();
    const textOf = useTextOf();
    const { edit, maxLength } = props;
    const field = useComposerField(props.draft, props.draftKey ?? conversationId, edit ? { key: edit.target.messageId, text: edit.text } : undefined);
    const stopTyping = useTyping(field.text, props.typingEvents !== false && edit === undefined, field.edits, props.typing?.repeatMs);
    const send = useSend(props, field, stopTyping);
    const staging = useStaging(field, send);
    const hints = useHints(field.text, props);
    const context = { ...(conversationId === undefined ? {} : { conversationId }), ...(props.threadId === undefined ? {} : { threadId: props.threadId }) };
    const offers = useSuggestions(context, field.text);
    const input = useRef(null);
    const { caret, setCaret, moveCaret } = useCaret(input);
    const handle = useComposerHandle(field, input, moveCaret, props.ref);
    useEditFocus(edit, input);
    const mentionsPort = mentionsFor(ports.mentions, edit !== undefined);
    const mentions = useMentions({
        port: mentionsPort,
        text: field.text,
        caret,
        context,
        onPick: (text, at) => {
            field.setText(text);
            moveCaret(at);
        },
    });
    const locked = props.lock !== undefined;
    const counterId = useId();
    const onKeyDown = useComposerKeys(props, field.text, send, mentions.onKeyDown);
    const onOffer = useOfferPress(field, send, handle, input);
    const state = locked ? 'locked' : send.pending > 0 ? 'sending' : hints.command ? 'commandRecognized' : hints.intent ? 'suggesting' : field.text || field.files.length > 0 ? 'typing' : 'idle';
    const counting = maxLength !== undefined && field.text.length >= Math.floor(maxLength * COUNTER_FROM);
    return (_jsxs("form", { className: "vcc-composer", "data-vcc-state": state, "data-vcc-edit": edit ? 'true' : undefined, onSubmit: (event) => event.preventDefault(), children: [edit ? _jsx(EditBanner, { edit: edit }) : chipsOf(props), edit ? null : _jsx(SuggestionChips, { suggestions: offers, disabled: locked, onPick: onOffer }), locked ? _jsx("p", { className: "vcc-composer__locked", role: "status", children: t(`conv.composer.locked.${props.lock}`) }) : null, props.quote === undefined || props.quote === null ? null : _jsx("div", { className: "vcc-composer__quote", children: props.quote }), _jsx("textarea", { ref: input, className: "vcc-composer__field", value: field.text, rows: 1, disabled: locked, ...(maxLength === undefined ? {} : { maxLength }), placeholder: t('conv.composer.placeholder'), "aria-label": t('conv.composer.placeholder'), ...(counting ? { 'aria-describedby': counterId } : {}), ...(mentionsPort !== undefined ? { 'aria-autocomplete': 'list' } : {}), ...(mentions.open ? { 'aria-controls': mentions.listId, 'aria-activedescendant': mentions.optionId(mentions.active) } : {}), onChange: (event) => {
                    field.setText(event.target.value);
                    setCaret(event.target.selectionStart);
                }, onSelect: (event) => setCaret(event.currentTarget.selectionStart), onKeyDown: onKeyDown }), maxLength === undefined ? null : _jsx(Counter, { id: counterId, length: field.text.length, max: maxLength }), mentionsPort !== undefined ? _jsx(MentionList, { mentions: mentions }) : null, _jsx(StagedFiles, { files: field.files, disabled: locked, onRemove: staging.remove, statusOf: send.files.statusOf }), props.note === undefined || props.note === null ? null : _jsx("div", { className: "vcc-composer__note", children: props.note }), hints.intent ? _jsx("p", { className: "vcc-composer__hint", children: t('conv.composer.suggest', { label: textOf(hints.intent.label) }) }) : null, hints.command ? _jsx("p", { className: "vcc-composer__hint", children: t('conv.composer.command', { command: hints.command }) }) : null, _jsx(ComposerBar, { props: props, field: field, send: send, staging: staging }), send.error === null ? null : _jsx(ErrorLine, { code: send.error })] }));
}
async function pickFile(pick, emit, caption, setValue) {
    const file = await pick();
    if (file === null)
        return;
    const result = await emit({ type: 'attachment', ...file, ...(caption.trim() === '' ? {} : { caption }) });
    if (result.ok && caption.trim() !== '')
        setValue('');
}
