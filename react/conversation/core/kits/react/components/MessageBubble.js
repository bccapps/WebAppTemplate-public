import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useMemo } from 'react';
import { BubbleContext } from '../bubbleContext.js';
import { participantName, useKit, useThread } from '../context.js';
import { usePress } from '../press.js';
import { isoTime } from '../render/format.js';
import { PlanView } from '../render/PlanView.js';
import { toneOf } from '../tone.js';
import { BubbleActions, actionsFor } from './BubbleActions.js';
import { Foldable } from './Foldable.js';
const HERE = { here: true, on: [] };
function timeLabel(at, lang) {
    try {
        return new Intl.DateTimeFormat(lang, { timeStyle: 'short' }).format(at);
    }
    catch {
        return '';
    }
}
/**
 * One message, drawn from its plan (contract §2.3), never part by part: the text and cards of the plan, its buttons, its files.
 * States: `sending`, `sent`, `failed` (retry), `streaming` (the plan has `edits`: the text is replaced at each new plan, dots
 * follow), `edited`, `deleted`. The author's name is host data drawn as text.
 */
export function MessageBubble({ item, actions, onRetry, onDiscard, grouped = false, fold = false }) {
    const { skin, t, ports, slots } = useKit();
    const { participants, selfId } = useThread();
    const { message, plan, send } = item;
    const press = usePress(message.id, undefined, false);
    const name = participantName(participants, message.author);
    const tone = toneOf(message.author, participants, selfId);
    const deleted = message.deletedAt !== undefined;
    const streaming = plan.edits !== undefined && !deleted;
    const env = { plan, message, answerable: item.answerable ?? HERE, press, disabled: send === 'sending', typed: item.typed === true };
    const { Button, Dots } = skin.primitives;
    const mine = tone === 'mine';
    const bubble = useMemo(() => ({ messageId: message.id, author: message.author, tone, mine }), [message.id, message.author, tone, mine]);
    const slotProps = { item, message, plan, tone, mine, deleted };
    const { header: Header, aside: Aside, footer: Footer, menu: Menu } = slots.bubble ?? {};
    const body = fold && !streaming ? _jsx(Foldable, { children: _jsx(PlanView, { env: env }) }) : _jsx(PlanView, { env: env });
    return (_jsx(BubbleContext.Provider, { value: bubble, children: _jsxs("article", { className: `vcc-bubble vcc-bubble--${tone}`, "data-vcc-message": message.id, "data-vcc-tone": tone, "data-vcc-send": send ?? 'sent', "data-vcc-grouped": grouped ? 'true' : undefined, "aria-busy": streaming, children: [_jsxs("header", { className: "vcc-bubble__meta", children: [_jsx("strong", { className: grouped ? 'vcc-bubble__author vcc-sr' : 'vcc-bubble__author', children: name }), _jsx("time", { className: grouped ? 'vcc-sr' : undefined, dateTime: isoTime(message.at), children: timeLabel(message.at, ports.i18n.lang) }), message.editedAt !== undefined && !deleted ? _jsx("span", { className: "vcc-bubble__edited", children: t('conv.message.edited') }) : null] }), Header ? _jsx(Header, { ...slotProps }) : null, _jsx("div", { className: "vcc-bubble__body", "data-vcc-body": "", children: deleted ? _jsx("p", { className: "vcc-deleted", children: t('conv.message.deleted') }) : body }), Aside ? _jsx("aside", { className: "vcc-bubble__aside", children: _jsx(Aside, { ...slotProps }) }) : null, streaming ? _jsx(Dots, { label: t('conv.activity.replying', { name }) }) : null, item.interruptedBy === undefined ? null : (_jsx("p", { className: "vcc-bubble__interrupted", role: "note", children: t('conv.activity.interrupted', { name: participantName(participants, item.interruptedBy) }) })), send === 'sending' ? _jsx("p", { className: "vcc-bubble__state", role: "status", children: t('conv.message.sending') }) : null, send === 'failed' ? (_jsxs("p", { className: "vcc-bubble__state vcc-bubble__state--failed", role: "alert", children: [t('conv.message.failed'), onRetry ? _jsx(Button, { kind: "plain", onClick: onRetry, children: t('conv.message.retry') }) : null, onDiscard ? _jsx(Button, { kind: "plain", onClick: onDiscard, children: t('conv.message.discard') }) : null] })) : null, !deleted && (actions || Menu) ? _jsx(BubbleActions, { message: message, ...(actions ? { actions: actionsFor(item, actions) } : {}), ...(Menu ? { menu: _jsx(Menu, { ...slotProps }) } : {}) }) : null, Footer ? _jsx(Footer, { ...slotProps }) : null] }) }));
}
