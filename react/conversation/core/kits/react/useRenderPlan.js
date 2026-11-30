/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useEffect, useState } from 'react';
import { schemaAccepted } from './contractMeta.js';
import { useKit } from './context.js';
/**
 * The plan of a message, a notice, a question or a ticket for this skin's surface: the `project` port is called with the
 * skin's profile (`web` or `quest`), the schema version it returns is checked against the accepted range, and the plan is
 * handed back unchanged (the kit never edits a plan: R2). The `project` port is synchronous or remote, the app's choice.
 */
export function useRenderPlan(input) {
    const { ports, skin } = useKit();
    const key = input === null ? null : `${skin.profile}:${JSON.stringify(input)}`;
    const [state, setState] = useState(null);
    useEffect(() => {
        if (input === null || key === null)
            return undefined;
        let live = true;
        const settle = (value) => {
            if (live)
                setState({ key, value });
        };
        Promise.resolve()
            .then(() => ports.project(input, { type: 'shipped', id: skin.profile }))
            .then((result) => settle(schemaAccepted(result.schemaVersion) ? { status: 'ready', plan: result.plan } : { status: 'refused', found: result.schemaVersion }), () => settle({ status: 'error' }));
        return () => {
            live = false;
        };
    }, [ports, skin.profile, key]);
    if (key === null || state === null || state.key !== key)
        return { status: 'loading' };
    return state.value;
}
