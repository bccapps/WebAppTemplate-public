import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useState } from 'react';
import { useKit } from './context.js';
import { useNow } from './hooks.js';
/*
 * The skin tables (contract §10.1): the ONLY place that knows which skin is which. A component reads `useKit().skin`; it
 * never compares a skin id. Differences of substance between the web and Quest (markup, 12 or 6 buttons, 4 or 1 per row)
 * come from the core's profiles, so the two skins agree by construction.
 */
const TYPING_TICK_MS = 30;
const CHARS_PER_TICK = 1;
function classes(...names) {
    return names.filter(Boolean).join(' ');
}
function makeButton(extraClass) {
    return function SkinButton({ kind, used, busy, onClick, children, ...rest }) {
        return (_jsx("button", { ...rest, type: "button", className: classes('vcc-btn', `vcc-btn--${kind}`, used && 'vcc-btn--used', extraClass), "data-vcc-used": used ? 'true' : undefined, "aria-busy": busy ? true : undefined, onClick: onClick, children: children }));
    };
}
function reducedMotion() {
    try {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
    catch {
        return false;
    }
}
function Dots({ label }) {
    return (_jsxs("span", { className: "vcc-dots", role: "status", children: [_jsxs("span", { "aria-hidden": "true", className: "vcc-dots__glyphs", children: [_jsx("span", { className: "vcc-dots__dot" }), _jsx("span", { className: "vcc-dots__dot" }), _jsx("span", { className: "vcc-dots__dot" })] }), _jsx("span", { className: "vcc-sr", children: label })] }));
}
function PlainLine({ text, decorate }) {
    return _jsx("span", { children: decorate ? decorate(text) : text });
}
/** A line written letter by letter on the host's clock: a click shows all of it, « reduced motion » shows it at once, a screen reader gets the whole line once. */
function TypedLine({ text, decorate }) {
    const { clock } = useKit().ports;
    const [start] = useState(() => clock.now());
    const [still] = useState(reducedMotion);
    const [skipped, setSkipped] = useState(false);
    const now = useNow(!still && !skipped, TYPING_TICK_MS);
    const shown = still || skipped ? text.length : Math.floor((now - start) / TYPING_TICK_MS) * CHARS_PER_TICK;
    const done = shown >= text.length;
    if (done)
        return _jsx("span", { children: decorate ? decorate(text) : text });
    return (_jsxs(_Fragment, { children: [_jsx("span", { "aria-hidden": "true", className: "vcc-typed", onClick: () => setSkipped(true), children: decorate ? decorate(text.slice(0, Math.max(0, shown))) : text.slice(0, Math.max(0, shown)) }), _jsx("span", { className: "vcc-sr", role: "status", children: text })] }));
}
function sceneLine(props) {
    return props.typed ? _jsx(TypedLine, { ...props }) : _jsx(PlainLine, { ...props });
}
/** The skin `web`: profile `web` (md, 12 buttons, 4 per row), plain buttons, still lines. */
export const webSkin = {
    id: 'web',
    profile: 'web',
    primitives: { Button: makeButton(undefined), Dots, Line: PlainLine },
};
/** The skin `scene`: profile `quest` (plain, 6 buttons, 1 per row), the app's pixel button, typed agent lines. */
export function createSceneSkin(options = {}) {
    return {
        id: 'scene',
        profile: 'quest',
        primitives: { Button: makeButton(options.buttonClassName ?? 'vcc-btn--scene'), Dots, Line: sceneLine },
    };
}
export const sceneSkin = createSceneSkin();
/** Picks the skin table for an id (the only switch on a skin id in the kit). */
export function resolveSkin(skin) {
    if (typeof skin !== 'string')
        return skin;
    return skin === 'scene' ? sceneSkin : webSkin;
}
