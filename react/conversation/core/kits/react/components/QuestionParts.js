import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useEffect, useState } from 'react';
import { useKit } from '../context.js';
import { formatDuration } from '../render/format.js';
/**
 * The time left, drawn each tick but never announced each second (R10): the polite status below is filled once, when the
 * card enters `urgent`.
 */
export function Countdown({ phase, left }) {
    const { t } = useKit();
    const [announced, setAnnounced] = useState('');
    const urgent = phase === 'urgent';
    const text = t('conv.question.expiresIn', { duration: formatDuration(left) });
    // Only the entry into `urgent` announces: `text` changes every second and must not re-announce.
    useEffect(() => {
        setAnnounced(urgent ? text : '');
    }, [urgent]);
    return (_jsxs(_Fragment, { children: [_jsx("p", { className: "vcc-countdown", "data-vcc-urgent": urgent ? 'true' : undefined, children: text }), _jsx("div", { className: "vcc-sr", role: "status", "aria-live": "polite", children: announced })] }));
}
/** The free-text answer of a question (`allowFreeText`): sent as `text { replyToCard }`, by a gesture on the form only. */
export function FreeText({ disabled, onSubmit }) {
    const { skin, t } = useKit();
    const { Button } = skin.primitives;
    const [value, setValue] = useState('');
    const empty = value.trim() === '';
    const send = () => {
        if (disabled || empty)
            return;
        void onSubmit(value).then((taken) => taken && setValue(''));
    };
    return (_jsxs("form", { className: "vcc-freetext", onSubmit: (event) => {
            event.preventDefault();
            send();
        }, children: [_jsxs("label", { children: [_jsx("span", { className: "vcc-freetext__label", children: t('conv.question.freeText') }), _jsx("input", { type: "text", value: value, disabled: disabled, onChange: (event) => setValue(event.target.value) })] }), _jsx(Button, { kind: "neutral", disabled: disabled || empty, onClick: send, children: t('conv.composer.send') })] }));
}
