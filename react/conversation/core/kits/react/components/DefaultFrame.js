import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useKit } from '../context.js';
import { themeStyle } from '../theme.js';
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
/** Keeps Tab inside the dialog: from the last control back to the first, and the reverse. */
function trapTab(event, root) {
    const items = [...root.querySelectorAll(FOCUSABLE)];
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) {
        event.preventDefault();
        return;
    }
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === root)) {
        event.preventDefault();
        last.focus();
    }
    else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
    }
}
/** Focus on the dialog itself when it opens (never on an action: R5), given back to what had it when it closes. */
function useFocusReturn(dialog) {
    useEffect(() => {
        const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        dialog.current?.focus();
        return () => {
            if (trigger?.isConnected)
                trigger.focus();
        };
    }, [dialog]);
}
function FrameHead({ title, titleId, busy, onClose }) {
    const { t } = useKit();
    return (_jsxs("div", { className: "vcc-frame__head", children: [_jsx("h2", { id: titleId, className: "vcc-frame__title", children: title }), _jsx("button", { type: "button", className: "vcc-frame__close", "aria-label": t('conv.frame.close'), disabled: busy, onClick: onClose, children: _jsx("span", { "aria-hidden": "true", children: "\u00D7" }) })] }));
}
/**
 * The kit's own modal frame, used when the app gives no `frame` port (MUI `Dialog`, `PixelDialog`…): a labelled
 * `aria-modal` dialog, focus on the dialog itself (never on an action: R5), Tab trapped, focus returned to the trigger,
 * and while `busy` the cross, Escape and the backdrop do nothing (R4).
 */
export function DefaultFrame({ title, busy, onClose, children }) {
    const { skin, ports } = useKit();
    const titleId = useId();
    const dialog = useRef(null);
    useFocusReturn(dialog);
    const close = () => {
        if (!busy)
            onClose();
    };
    const onKeyDown = (event) => {
        if (event.key === 'Escape') {
            event.stopPropagation();
            close();
        }
        else if (event.key === 'Tab' && dialog.current)
            trapTab(event, dialog.current);
    };
    return createPortal(_jsx("div", { className: "vcc vcc-frame-root", "data-skin": skin.id, style: themeStyle(ports), children: _jsx("div", { className: "vcc-frame-backdrop", onMouseDown: (event) => event.target === event.currentTarget && close(), children: _jsxs("div", { ref: dialog, className: "vcc-frame", role: "dialog", "aria-modal": "true", "aria-labelledby": titleId, "aria-busy": busy, tabIndex: -1, onKeyDown: onKeyDown, children: [_jsx(FrameHead, { title: title, titleId: titleId, busy: busy, onClose: close }), children] }) }) }), document.body);
}
