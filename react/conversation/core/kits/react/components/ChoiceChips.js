import { jsxs as _jsxs, jsx as _jsx, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useCallback, useRef, useState } from 'react';
import { useKit } from '../context.js';
import { useCore, useEmit, useTextOf } from '../hooks.js';
import { cardRefFor } from '../render/env.js';
import { ButtonRows, ErrorLine } from '../render/parts.js';
/** The press of an intent chip: one in flight, the host's code kept when it fails. */
function useIntentSend(props) {
    const { threadId, replyTo, onSent } = props;
    const textOf = useTextOf();
    const emit = useEmit();
    const [busy, setBusy] = useState(null);
    const [error, setError] = useState(null);
    const inFlight = useRef(false);
    const send = useCallback(async (entry) => {
        if (inFlight.current)
            return;
        inFlight.current = true;
        setBusy(entry.id);
        setError(null);
        const result = await emit({
            type: 'text',
            text: textOf(entry.text),
            intent: entry.id,
            ...(threadId === undefined ? {} : { threadId }),
            ...(replyTo === undefined ? {} : { replyTo }),
        });
        inFlight.current = false;
        setBusy(null);
        if (result.ok)
            onSent?.(entry.id);
        else
            setError(result.code);
    }, [emit, textOf, threadId, replyTo, onSent]);
    return { busy, error, send };
}
/** Chips that offer a typed line: the press sends `text { text, intent }` with the line of the chip, never a guess (R6). */
function IntentChips(props) {
    const { entries, used, kind } = props;
    const { skin, t } = useKit();
    const { Button } = skin.primitives;
    const textOf = useTextOf();
    const { busy, error, send } = useIntentSend(props);
    const ordered = useCore({ fn: 'orderIntents', intents: entries, used, ...(kind === undefined ? {} : { kind }) }, 'orderIntents');
    if (ordered === null || ordered.chips.length === 0)
        return null;
    return (_jsxs("div", { className: "vcc-chips", role: "group", "data-vcc-block": "intent-chips", children: [ordered.chips.map((chip) => {
                const entry = entries.find((candidate) => candidate.id === chip.id);
                if (entry === undefined)
                    return null;
                return (_jsxs(Button, { kind: "chip", used: chip.used, busy: busy === chip.id, disabled: busy !== null, "data-vcc-intent": chip.id, onClick: () => void send(entry), children: [textOf(entry.label), chip.used ? _jsxs("span", { className: "vcc-sr", children: [" ", t('conv.chips.used')] }) : null] }, chip.id));
            }), error === null ? null : _jsx(ErrorLine, { code: error })] }));
}
/**
 * The options of a message (`press { cardRef, actionIndex }`, from the plan's buttons) and the intent chips (`text { text,
 * intent }`). A chip already used is dimmed and says so; a press in flight disables the others.
 */
export function ChoiceChips({ prompt, buttons, env, intents }) {
    return (_jsxs("div", { className: "vcc-choices", "data-vcc-block": "choices", children: [prompt === undefined ? null : _jsx("p", { className: "vcc-prompt", children: prompt }), buttons && env ? (_jsxs(_Fragment, { children: [_jsx(ButtonRows, { all: env.plan.buttons, buttons: buttons, disabled: env.disabled || !env.answerable.here || env.press.busyKey !== null, busyKey: env.press.busyKey, cardRef: cardRefFor(env), onPress: env.press.press }), env.press.error === null ? null : _jsx(ErrorLine, { code: env.press.error })] })) : null, intents ? _jsx(IntentChips, { ...intents }) : null] }));
}
