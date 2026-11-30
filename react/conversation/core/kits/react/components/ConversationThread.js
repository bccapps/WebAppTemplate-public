import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { ThreadContext, useKit } from '../context.js';
import { useEmit } from '../hooks.js';
import { sendFocus } from '../output.js';
import { MessageBubble } from './MessageBubble.js';
import { NoticeView } from './NoticeView.js';
import { QuestionCard } from './QuestionCard.js';
const lastMessage = (items) => [...items].reverse().find((item) => item.kind === undefined || item.kind === 'message');
/** Reports `read { messageId }` once, when the last message of someone else becomes visible. */
function useReadReceipt(last, selfId) {
    const emit = useEmit();
    const reported = useRef(null);
    const observer = useRef(null);
    useEffect(() => () => observer.current?.disconnect(), []);
    const id = last?.message.id;
    const mine = last?.message.author === selfId;
    return useCallback((node) => {
        observer.current?.disconnect();
        if (node === null || id === undefined || mine || typeof IntersectionObserver === 'undefined')
            return;
        observer.current = new IntersectionObserver((entries) => {
            if (reported.current === id || !entries.some((entry) => entry.isIntersecting))
                return;
            reported.current = id;
            void emit({ type: 'read', messageId: id });
        });
        observer.current.observe(node);
    }, [emit, id, mine]);
}
/**
 * The thread of a conversation: its messages, notices and questions in order, the unread separator, « load earlier », and the
 * states `loading`, `empty`, `ready`, `loadingOlder`. Outputs: those of the components it holds, `read { messageId }` when the last
 * message of someone else is seen, and a `focus` when the person enters the thread.
 */
export function ConversationThread(props) {
    const { conversation, items, status = 'ready', threadId, selfId, unreadFromMessageId, actions, onLoadOlder, onRetry } = props;
    const { ports, skin, t } = useKit();
    const { Button } = skin.primitives;
    const last = lastMessage(items);
    const readRef = useReadReceipt(last, selfId);
    const context = useMemo(() => ({ conversationId: conversation.id, participants: conversation.participants, ...(selfId === undefined ? {} : { selfId }) }), [conversation.id, conversation.participants, selfId]);
    const onFocus = (event) => {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))
            return;
        void sendFocus(ports, threadId);
    };
    return (_jsx(ThreadContext.Provider, { value: context, children: _jsxs("section", { className: "vcc-thread", role: "log", "aria-label": t('conv.thread.label'), "data-vcc-status": status, onFocus: onFocus, children: [status === 'loading' ? _jsx("p", { role: "status", children: t('conv.thread.loading') }) : null, status !== 'loading' && items.length === 0 ? _jsx("p", { className: "vcc-empty", children: t('conv.thread.empty') }) : null, onLoadOlder && status === 'ready' ? _jsx(Button, { kind: "plain", onClick: onLoadOlder, children: t('conv.thread.loadOlder') }) : null, status === 'loadingOlder' ? _jsx("p", { role: "status", children: t('conv.thread.loading') }) : null, items.map((item) => {
                    if (item.kind === 'notice')
                        return _jsx(NoticeView, { notice: item.notice, plan: item.plan }, item.id);
                    if (item.kind === 'ticket')
                        return _jsx(QuestionCard, { ticket: item.ticket, plan: item.plan, ...(item.answerable ? { answerable: item.answerable } : {}) }, item.ticket.id);
                    const retry = onRetry ? () => onRetry(item.message.id) : undefined;
                    return (_jsxs("div", { ref: item === last ? readRef : undefined, children: [item.message.id === unreadFromMessageId ? _jsx("hr", { className: "vcc-unread", "aria-label": t('conv.thread.unread') }) : null, _jsx(MessageBubble, { item: item, ...(actions ? { actions } : {}), ...(retry ? { onRetry: retry } : {}) })] }, item.message.id));
                })] }) }));
}
