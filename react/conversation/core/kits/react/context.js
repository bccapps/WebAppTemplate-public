/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { createContext, useContext } from 'react';
export const KitContext = createContext(null);
export function useKit() {
    const value = useContext(KitContext);
    if (value === null)
        throw new Error('<KitProvider> is missing above this component');
    return value;
}
export const ThreadContext = createContext({ participants: [] });
export function useThread() {
    return useContext(ThreadContext);
}
/** Display name of a participant (host data, rendered as text); `undefined` when unknown. */
export function findName(participants, id) {
    return participants.find((p) => p.id === id)?.names[0];
}
/** Display name, the id when the participant is unknown. */
export function participantName(participants, id) {
    return findName(participants, id) ?? id;
}
