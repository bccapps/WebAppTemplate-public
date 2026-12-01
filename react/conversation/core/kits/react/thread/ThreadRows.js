import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { Fragment } from 'react';
import { MessageBubble } from '../components/MessageBubble.js';
import { NoticeView } from '../components/NoticeView.js';
import { QuestionCard } from '../components/QuestionCard.js';
import { participantName, useKit, useThread } from '../context.js';
import { toneOf } from '../tone.js';
import { DaySeparator } from './DaySeparator.js';
import { isFolded, isMessage } from './layout.js';
function UnreadLine({ label }) {
    const { t } = useKit();
    if (!label)
        return _jsx("hr", { className: "vcc-unread", "aria-label": t('conv.thread.unread') });
    return (_jsx("div", { className: "vcc-unread vcc-unread--label", role: "separator", "aria-label": t('conv.thread.unread'), children: _jsx("span", { "aria-hidden": "true", children: t('conv.thread.unread') }) }));
}
function NoticeRow({ row }) {
    const { slots } = useKit();
    const { item } = row;
    if (item.kind !== 'notice')
        return null;
    const view = _jsx(NoticeView, { notice: item.notice, plan: item.plan });
    const { notice: Slot } = slots;
    return Slot ? _jsx(Slot, { item: item, plan: item.plan, children: view }) : view;
}
/** The avatar column of a group: the app's slot at the start of a run of one author, an empty column of the same width after it. */
function AvatarColumn({ item, grouped }) {
    const { slots } = useKit();
    const { participants, selfId } = useThread();
    const { author } = item.message;
    const tone = toneOf(author, participants, selfId);
    const { avatar: Avatar } = slots;
    if (Avatar === undefined || (tone !== 'theirs' && tone !== 'agent'))
        return null;
    if (grouped)
        return _jsx("div", { className: "vcc-row__avatar", "aria-hidden": "true" });
    const participant = participants.find((p) => p.id === author);
    return (_jsx("div", { className: "vcc-row__avatar", children: _jsx(Avatar, { author: author, participant: participant, name: participantName(participants, author), tone: tone }) }));
}
function MessageRow({ row, env }) {
    const { slots } = useKit();
    const { participants, selfId } = useThread();
    const { item, day, grouped } = row;
    if (!isMessage(item))
        return null;
    const { fold, actions, onRetry, onDiscard, unreadFromMessageId } = env;
    const retry = onRetry ? () => onRetry(item.message.id) : undefined;
    const discard = onDiscard ? () => onDiscard(item.message.id) : undefined;
    const tone = toneOf(item.message.author, participants, selfId);
    const withAvatar = slots.avatar !== undefined;
    return (_jsxs(_Fragment, { children: [day === null ? null : _jsx(DaySeparator, { day: day, at: item.message.at, now: env.now, timeZone: env.days === false ? undefined : env.days.timeZone }), _jsxs("div", { ref: item === env.last ? env.readRef : undefined, className: withAvatar ? 'vcc-row' : undefined, "data-vcc-tone": withAvatar ? tone : undefined, children: [item.message.id === unreadFromMessageId ? _jsx(UnreadLine, { label: env.unreadLabel }) : null, withAvatar ? _jsx(AvatarColumn, { item: item, grouped: grouped }) : null, _jsx(MessageBubble, { item: item, grouped: grouped, fold: fold !== undefined && isFolded(item, fold), ...(actions ? { actions } : {}), ...(retry ? { onRetry: retry } : {}), ...(discard ? { onDiscard: discard } : {}) })] })] }));
}
/** The rows of the thread, in order: messages, notices, questions, and the rows of the app with the rows they hold. */
export function ThreadRows({ rows, env }) {
    return (_jsx(_Fragment, { children: rows.map((row) => {
            const { key, item } = row;
            if (item.kind === 'host') {
                const inner = row.rows !== undefined && row.rows.length > 0 ? _jsx(ThreadRows, { rows: row.rows, env: env }) : undefined;
                return _jsx(Fragment, { children: item.render(inner) }, key);
            }
            if (item.kind === 'notice')
                return _jsx(NoticeRow, { row: row }, key);
            if (item.kind === 'ticket')
                return _jsx(QuestionCard, { ticket: item.ticket, plan: item.plan, ...(item.answerable ? { answerable: item.answerable } : {}) }, key);
            return _jsx(MessageRow, { row: row, env: env }, key);
        }) }));
}
