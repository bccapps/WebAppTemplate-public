import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { participantName, useKit, useThread } from '../context.js';
import { usePress } from '../press.js';
import { isoTime } from '../render/format.js';
import { PlanView } from '../render/PlanView.js';
import { BubbleActions } from './BubbleActions.js';
const HERE = { here: true, on: [] };
function toneOf(author, participants, selfId) {
    if (author === selfId)
        return 'mine';
    const kind = participants.find((p) => p.id === author)?.kind;
    if (kind === 'agent' || kind === 'character')
        return 'agent';
    return kind === 'system' ? 'system' : 'theirs';
}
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
export function MessageBubble({ item, actions, onRetry }) {
    const { skin, t, ports } = useKit();
    const { participants, selfId } = useThread();
    const { message, plan, send } = item;
    const press = usePress(message.id, undefined, false);
    const name = participantName(participants, message.author);
    const tone = toneOf(message.author, participants, selfId);
    const deleted = message.deletedAt !== undefined;
    const streaming = plan.edits !== undefined && !deleted;
    const env = { plan, message, answerable: item.answerable ?? HERE, press, disabled: send === 'sending', typed: item.typed === true };
    const { Button, Dots } = skin.primitives;
    return (_jsxs("article", { className: `vcc-bubble vcc-bubble--${tone}`, "data-vcc-message": message.id, "data-vcc-tone": tone, "data-vcc-send": send ?? 'sent', "aria-busy": streaming, children: [_jsxs("header", { className: "vcc-bubble__meta", children: [_jsx("strong", { className: "vcc-bubble__author", children: name }), _jsx("time", { dateTime: isoTime(message.at), children: timeLabel(message.at, ports.i18n.lang) }), message.editedAt !== undefined && !deleted ? _jsx("span", { className: "vcc-bubble__edited", children: t('conv.message.edited') }) : null] }), _jsx("div", { className: "vcc-bubble__body", "data-vcc-body": "", children: deleted ? _jsx("p", { className: "vcc-deleted", children: t('conv.message.deleted') }) : _jsx(PlanView, { env: env }) }), streaming ? _jsx(Dots, { label: t('conv.activity.replying', { name }) }) : null, item.interruptedBy === undefined ? null : (_jsx("p", { className: "vcc-bubble__interrupted", role: "note", children: t('conv.activity.interrupted', { name: participantName(participants, item.interruptedBy) }) })), send === 'sending' ? _jsx("p", { className: "vcc-bubble__state", role: "status", children: t('conv.message.sending') }) : null, send === 'failed' ? (_jsxs("p", { className: "vcc-bubble__state vcc-bubble__state--failed", role: "alert", children: [t('conv.message.failed'), onRetry ? _jsx(Button, { kind: "plain", onClick: onRetry, children: t('conv.message.retry') }) : null] })) : null, !deleted && actions ? _jsx(BubbleActions, { message: message, actions: actions }) : null] }));
}
