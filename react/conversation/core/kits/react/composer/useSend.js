/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useCallback, useState } from 'react';
import { RECOGNISE_MAX, inputOfLine, parseSlash } from '../composerLogic.js';
import { useKit } from '../context.js';
import { useEmit } from '../hooks.js';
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
    const recognise = useRecogniser(props);
    const [pending, setPending] = useState(0);
    const [error, setError] = useState(null);
    const { setText, setFiles } = field;
    const sendFiles = async (line, files) => {
        const caption = line.trim() === '' ? undefined : line;
        setText('');
        setFiles([]);
        stopTyping();
        setPending((n) => n + 1);
        let sent = 0;
        let failure = null;
        for (const file of files) {
            const { ref, mime, name, size } = file;
            const result = await emit({ type: 'attachment', ref, mime, name, size, ...(sent === 0 && caption !== undefined ? { caption } : {}) });
            if (!result.ok) {
                failure = result.code;
                break;
            }
            sent += 1;
        }
        setPending((n) => n - 1);
        if (failure === null)
            return;
        setError(failure);
        setFiles((current) => [...files.slice(sent), ...current]);
        if (sent === 0 && caption !== undefined)
            setText((current) => (current === '' ? line : current));
    };
    const submit = async () => {
        const line = field.text;
        if (props.lock !== undefined)
            return;
        if (field.files.length > 0)
            return sendFiles(line, field.files);
        if (line.trim() === '')
            return;
        const intent = parseSlash(line) === null ? await recognise(line) : undefined;
        const { replyTo, replyToCard, threadId } = props;
        setText('');
        stopTyping();
        setPending((n) => n + 1);
        const result = await emit(inputOfLine(line, { intent, replyTo, replyToCard, threadId }));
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
            const intent = parseSlash(line) === null ? await recognise(line) : undefined;
            const { replyTo, replyToCard, threadId } = props;
            result = await emit(inputOfLine(line, { intent, replyTo, replyToCard, threadId }));
        }
        setPending((n) => n - 1);
        if (!result.ok)
            setError(result.code);
    };
    return { pending, error, setError, submit, offer };
}
