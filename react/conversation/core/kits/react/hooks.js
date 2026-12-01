/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useKit, useThread } from './context.js';
import { sendInput } from './output.js';
/** Sends one input of the kit's surface to the host through `dispatch`; never throws (a failure is a `DispatchResult`). */
export function useEmit() {
    const { ports } = useKit();
    const { conversationId } = useThread();
    return useCallback((input, group) => sendInput(ports, input, conversationId, group), [ports, conversationId]);
}
/** The app's `openLink` for a link of a plan (a gesture opens it), or `undefined` when the app gave none. */
export function useOpenLink() {
    const { ports } = useKit();
    return useMemo(() => (ports.openLink ? (href) => ports.openLink?.(href) : undefined), [ports]);
}
/**
 * The rendering of a contract `Text` (the label of an action or of an intent chip) by the app's `i18n.text`; without it a
 * `raw` text is itself and a key shows as its identifier, so a missing translation is visible (the kit translates nothing).
 */
export function useTextOf() {
    const { i18n } = useKit().ports;
    return useCallback((text) => {
        if (i18n.text)
            return i18n.text(text);
        return 'raw' in text ? text.raw : text.key;
    }, [i18n]);
}
/**
 * The host's time, refreshed through the `clock` port every `intervalMs` while `active` (never the system clock).
 * Inactive: the value is read once and nothing is subscribed.
 */
export function useNow(active, intervalMs) {
    const { clock } = useKit().ports;
    const [now, setNow] = useState(() => clock.now());
    useEffect(() => {
        setNow(clock.now());
        if (!active)
            return undefined;
        return clock.subscribe(() => setNow(clock.now()), intervalMs);
    }, [clock, active, intervalMs]);
    return now;
}
/** Result of a `core` port request (`intentOfLine`, `orderIntents`, `matchCommand`), `null` until it arrives or when it fails. */
export function useCore(request, fn) {
    const { core } = useKit().ports;
    const key = request === null ? null : JSON.stringify(request);
    const [state, setState] = useState(null);
    useEffect(() => {
        if (request === null || key === null)
            return undefined;
        let live = true;
        Promise.resolve()
            .then(() => core(request))
            .then((value) => live && setState({ key, value }), () => live && setState(null));
        return () => {
            live = false;
        };
        // `key` stands for `request`: the request object is rebuilt at each render.
    }, [core, key]);
    return useMemo(() => {
        if (state === null || state.key !== key || state.value.fn !== fn)
            return null;
        return state.value;
    }, [state, key, fn]);
}
/**
 * `value` once it has stayed the same for `ms` on the host's clock (never a system timer: the kit sets none). While `enabled` is off
 * the value passes through at once and nothing is subscribed.
 */
export function useDebounced(value, ms, enabled) {
    const { clock } = useKit().ports;
    const [settled, setSettled] = useState(value);
    useEffect(() => {
        if (!enabled || Object.is(value, settled))
            return undefined;
        const since = clock.now();
        let done = false;
        const stop = clock.subscribe(() => {
            if (done || clock.now() - since < ms)
                return;
            done = true;
            setSettled(value);
        }, Math.max(10, Math.floor(ms / 5)));
        return () => {
            done = true;
            stop();
        };
    }, [clock, value, ms, enabled, settled]);
    return enabled ? settled : value;
}
