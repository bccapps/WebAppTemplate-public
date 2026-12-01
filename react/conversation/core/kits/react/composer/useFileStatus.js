/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useEffect, useReducer } from 'react';
import { useKit } from '../context.js';
const READY = { state: 'ready' };
function readStatus(status, ref) {
    try {
        const value = status?.(ref);
        if (value?.state === 'uploading')
            return { state: 'uploading' };
        if (value?.state === 'refused')
            return { state: 'refused', reason: typeof value.reason === 'string' ? value.reason : '' };
    }
    catch {
        // A port that fails says nothing: the file counts as ready.
    }
    return READY;
}
/**
 * The per-file state the app reports through `files.status` / `files.subscribe` for the staged files. Without them every file is
 * ready, which is the behaviour of an app that uploads before `pick` returns.
 */
export function useFileStatus(files) {
    const port = useKit().ports.files;
    const [, refresh] = useReducer((n) => n + 1, 0);
    useEffect(() => {
        try {
            return port?.subscribe?.(refresh);
        }
        catch {
            return undefined;
        }
    }, [port]);
    const statusOf = (file) => readStatus(port?.status?.bind(port), file.ref);
    const states = files.map((file) => ({ file, status: statusOf(file) }));
    return {
        statusOf,
        ready: states.filter(({ status }) => status.state === 'ready').map(({ file }) => file),
        uploading: states.some(({ status }) => status.state === 'uploading'),
    };
}
