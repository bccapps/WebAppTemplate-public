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
/** The files of a loaded draft as the app's `drafts.files.restore` answers; any failure or malformed answer leaves none (the text still comes back). */
async function restoredFiles(port, files, key) {
    try {
        const answer = await port.restore(files, key);
        return Array.isArray(answer) ? answer : [];
    }
    catch {
        return [];
    }
}
/** The state after the edit prop changed: opened (the field is stashed), moved to another message or text, or closed (the stash comes back). */
function withEdit(state, edit) {
    const open = state.editing;
    if (edit === undefined) {
        if (open === undefined)
            return state;
        const { editing: _closed, ...rest } = state;
        return { ...rest, text: open.stash.text, files: open.stash.files ?? [] };
    }
    if (open !== undefined && open.key === edit.key && open.text === edit.text)
        return state;
    const stash = open?.stash ?? { text: state.text, files: state.files };
    return { ...state, text: edit.text, files: [], editing: { stash, key: edit.key, text: edit.text } };
}
/**
 * The text and the staged files of the composer. A `draft` the host gives back (after a failure) replaces the text when it
 * changes. With a `draftKey` (the conversation id by default) the field is saved through the `drafts` port at every change and
 * restored when that key comes back; a person's edit made before the stored draft arrives wins over it.
 */
export function useComposerField(host, draftKey, edit) {
    const { drafts } = useKit();
    const [state, setState] = useState(() => fresh(draftKey, host));
    const latest = useRef(state);
    let current = state;
    if (state.key !== draftKey)
        current = fresh(draftKey, host);
    else if (host !== state.host)
        current = { ...state, host, ...(host === undefined ? {} : { text: host }) };
    current = withEdit(current, edit);
    if (current !== state)
        setState(current);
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
                if (saved === undefined)
                    return { ...s, hydrated: true };
                if (s.editing !== undefined) {
                    const { stash } = s.editing;
                    return stash.text === '' && stash.files === undefined ? { ...s, hydrated: true, editing: { ...s.editing, stash: saved } } : { ...s, hydrated: true };
                }
                if (s.edits !== seen)
                    return { ...s, hydrated: true };
                return { ...s, text: saved.text, files: saved.files ?? [], hydrated: true };
            });
        };
        const settled = (saved) => {
            if (saved?.files === undefined || saved.files.length === 0 || drafts.files === undefined)
                return apply(saved);
            void restoredFiles(drafts.files, saved.files, draftKey).then((files) => apply({ ...saved, files }));
        };
        try {
            const stored = drafts.load(draftKey);
            if (isThenable(stored))
                stored.then(settled, () => apply(undefined));
            else
                settled(stored);
        }
        catch {
            apply(undefined);
        }
        return () => {
            live = false;
        };
    }, [draftKey, drafts]);
    useEffect(() => {
        if (draftKey === undefined || !current.hydrated || current.key !== draftKey || current.editing !== undefined)
            return;
        const empty = current.text === '' && current.files.length === 0;
        try {
            drafts.save(draftKey, empty ? null : { text: current.text, ...(current.files.length === 0 ? {} : { files: current.files }) });
        }
        catch {
            // A draft store that fails never changes what the person is doing.
        }
    }, [current.text, current.files, current.hydrated, current.key, current.editing, draftKey, drafts]);
    const setText = useCallback((action) => {
        setState((s) => ({ ...s, text: typeof action === 'function' ? action(s.text) : action, edits: s.edits + 1 }));
    }, []);
    const replaceText = useCallback((text) => {
        setState((s) => ({ ...s, text }));
    }, []);
    const setFiles = useCallback((action) => {
        setState((s) => ({ ...s, files: typeof action === 'function' ? action(s.files) : action }));
    }, []);
    return { text: current.text, files: current.files, edits: current.edits, setText, replaceText, setFiles };
}
