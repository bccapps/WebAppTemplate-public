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
const isThenable = (value) => typeof value === 'object' && value !== null && typeof value.then === 'function';
const fresh = (key, host) => ({ key, text: host ?? '', files: [], host, edits: 0, hydrated: key === undefined });
/**
 * The text and the staged files of the composer. A `draft` the host gives back (after a failure) replaces the text when it
 * changes. With a `draftKey` (the conversation id by default) the field is saved through the `drafts` port at every change and
 * restored when that key comes back; a person's edit made before the stored draft arrives wins over it.
 */
export function useComposerField(host, draftKey) {
    const { drafts } = useKit();
    const [state, setState] = useState(() => fresh(draftKey, host));
    const latest = useRef(state);
    let current = state;
    if (state.key !== draftKey) {
        current = fresh(draftKey, host);
        setState(current);
    }
    else if (host !== state.host) {
        current = { ...state, host, ...(host === undefined ? {} : { text: host }) };
        setState(current);
    }
    latest.current = current;
    useEffect(() => {
        if (draftKey === undefined)
            return undefined;
        const seen = latest.current.edits;
        let live = true;
        const apply = (saved) => {
            if (!live)
                return;
            setState((s) => {
                if (s.key !== draftKey)
                    return s;
                if (saved === undefined || s.edits !== seen)
                    return { ...s, hydrated: true };
                return { ...s, text: saved.text, files: saved.files ?? [], hydrated: true };
            });
        };
        try {
            const stored = drafts.load(draftKey);
            if (isThenable(stored))
                stored.then(apply, () => apply(undefined));
            else
                apply(stored);
        }
        catch {
            apply(undefined);
        }
        return () => {
            live = false;
        };
    }, [draftKey, drafts]);
    useEffect(() => {
        if (draftKey === undefined || !current.hydrated || current.key !== draftKey)
            return;
        const empty = current.text === '' && current.files.length === 0;
        try {
            drafts.save(draftKey, empty ? null : { text: current.text, ...(current.files.length === 0 ? {} : { files: current.files }) });
        }
        catch {
            // A draft store that fails never changes what the person is doing.
        }
    }, [current.text, current.files, current.hydrated, current.key, draftKey, drafts]);
    const setText = useCallback((action) => {
        setState((s) => ({ ...s, text: typeof action === 'function' ? action(s.text) : action, edits: s.edits + 1 }));
    }, []);
    const setFiles = useCallback((action) => {
        setState((s) => ({ ...s, files: typeof action === 'function' ? action(s.files) : action }));
    }, []);
    return { text: current.text, files: current.files, edits: current.edits, setText, setFiles };
}
