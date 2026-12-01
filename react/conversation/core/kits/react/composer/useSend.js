/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useCallback, useState } from 'react';
import { RECOGNISE_MAX, commandOfLine, inputOfLine } from '../composerLogic.js';
import { useKit } from '../context.js';
import { useEmit } from '../hooks.js';
import { useFileStatus } from './useFileStatus.js';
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
/**
 * What sending does. The burst is the core's, so nothing blocks the field between two lines; after a failure the line (and the
 * files not yet sent) come back to the field with the host's code.
 */
export function useSend(props, field, stopTyping) {
    const emit = useEmit();
    const { files: filesPort } = useKit().ports;
    const recognise = useRecogniser(props);
    const [pending, setPending] = useState(0);
    const [error, setError] = useState(null);
    const { setText, setFiles } = field;
    const files = useFileStatus(field.files);
    const { edit, maxLength } = props;
    const slash = props.commands !== false;
    const hasText = field.text.trim() !== '';
    const over = maxLength !== undefined && field.text.length > maxLength;
    const canSend = props.lock === undefined && !over && (edit ? hasText : !files.uploading && (hasText || files.ready.length > 0));
    const emitFiles = async (list, caption) => {
        if (filesPort?.grouped === true) {
            const [first] = list;
            if (first === undefined)
                return { sent: 0, failure: null };
            const { ref, mime, name, size } = first;
            const result = await emit({ type: 'attachment', ref, mime, name, size, ...(caption === undefined ? {} : { caption }) }, { attachments: list });
            return result.ok ? { sent: list.length, failure: null } : { sent: 0, failure: result.code };
        }
        let sent = 0;
        for (const file of list) {
            const { ref, mime, name, size } = file;
            const result = await emit({ type: 'attachment', ref, mime, name, size, ...(sent === 0 && caption !== undefined ? { caption } : {}) });
            if (!result.ok)
                return { sent, failure: result.code };
            sent += 1;
        }
        return { sent, failure: null };
    };
    const sendFiles = async (line, list) => {
        const caption = line.trim() === '' ? undefined : line;
        const going = new Set(list.map((file) => file.ref));
        setText('');
        setFiles((current) => current.filter((file) => !going.has(file.ref)));
        stopTyping();
        setPending((n) => n + 1);
        const { sent, failure } = await emitFiles(list, caption);
        setPending((n) => n - 1);
        if (failure === null)
            return;
        setError(failure);
        setFiles((current) => [...list.slice(sent), ...current]);
        if (sent === 0 && caption !== undefined)
            setText((current) => (current === '' ? line : current));
    };
    const sendEdit = async (line, target) => {
        setError(null);
        setPending((n) => n + 1);
        const result = await emit({ type: 'edit', target: target.target, text: line });
        setPending((n) => n - 1);
        if (!result.ok)
            return setError(result.code);
        stopTyping();
        target.onDone?.();
    };
    const submit = async () => {
        if (!canSend)
            return;
        const line = field.text;
        if (edit)
            return sendEdit(line, edit);
        if (files.ready.length > 0)
            return sendFiles(line, files.ready);
        if (!hasText)
            return;
        const intent = commandOfLine(line, slash) === null ? await recognise(line) : undefined;
        const { replyTo, replyToCard, threadId } = props;
        setText('');
        stopTyping();
        setPending((n) => n + 1);
        const result = await emit(inputOfLine(line, { slash, intent, replyTo, replyToCard, threadId }));
        setPending((n) => n - 1);
        if (result.ok)
            return;
        setError(result.code);
        setText((current) => (current === '' ? line : current));
    };
    const offer = async (suggestion) => {
        if (props.lock !== undefined)
            return;
        setError(null);
        setPending((n) => n + 1);
        let result;
        if (suggestion.command !== undefined) {
            result = await emit({ type: 'invoke', command: suggestion.command, ...(suggestion.slots ? { slots: suggestion.slots } : {}) });
        }
        else {
            const line = suggestion.text ?? suggestion.label;
            const intent = commandOfLine(line, slash) === null ? await recognise(line) : undefined;
            const { replyTo, replyToCard, threadId } = props;
            result = await emit(inputOfLine(line, { slash, intent, replyTo, replyToCard, threadId }));
        }
        setPending((n) => n - 1);
        if (!result.ok)
            setError(result.code);
    };
    return { files, canSend, pending, error, setError, submit, offer };
}
