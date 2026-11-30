/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useEmit } from './hooks.js';
/**
 * The `cardRef` of a press, by the single rule of docs/inbound.md §3: a question button names the ticket, a message-part
 * button names the message (the host resolves the part), never the `ref` of a block. A button without `source` (a plan of
 * a core older than 1.3) uses the id of what the plan belongs to; a source this kit does not know routes nowhere (R7).
 */
export function cardRefOf(button, ids) {
    const type = button.source?.type;
    if (type === undefined)
        return ids.messageId ?? ids.ticketId ?? null;
    if (type === 'question')
        return ids.ticketId ?? null;
    if (type === 'part')
        return ids.messageId ?? null;
    return null;
}
/**
 * The press of a plan button: one answer in flight at a time (R4), the failure kept for display. With `hold`, a success leaves
 * the control busy (a question waits for its closing ticket, then `release`); otherwise it is released at once.
 */
export function usePress(messageId, ticketId, hold) {
    const emit = useEmit();
    const [busyKey, setBusyKey] = useState(null);
    const [error, setError] = useState(null);
    const inFlight = useRef(false);
    const alive = useRef(true);
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
        };
    }, []);
    const release = useCallback(() => {
        inFlight.current = false;
        setBusyKey(null);
    }, []);
    const press = useCallback((button, position) => {
        const cardRef = cardRefOf(button, { messageId, ticketId });
        if (cardRef === null || inFlight.current)
            return;
        const actionIndex = button.index ?? position;
        inFlight.current = true;
        setError(null);
        setBusyKey(`${cardRef}:${actionIndex}`);
        void emit({ type: 'press', cardRef, actionIndex }).then((result) => {
            if (!alive.current)
                return;
            if (!result.ok)
                setError(result.code);
            if (!result.ok || !hold)
                release();
        });
    }, [emit, messageId, ticketId, hold, release]);
    return { busyKey, error, press, release };
}
