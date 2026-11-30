import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import { useCallback, useEffect, useState } from 'react';
import { useKit, useThread } from '../context.js';
import { useEmit, useNow, useTextOf } from '../hooks.js';
import { usePress } from '../press.js';
import { cardRefFor } from '../render/env.js';
import { outcomeText } from '../render/outcome.js';
import { PlanView } from '../render/PlanView.js';
import { AnswerOnView, ButtonRows, ErrorLine } from '../render/parts.js';
import { acceptTicket, isActionable, phaseOf, secondsLeft } from '../ticketState.js';
import { DefaultFrame } from './DefaultFrame.js';
import { Countdown, FreeText } from './QuestionParts.js';
const TICK_MS = 500;
const HERE = { here: true, on: [] };
/** The ticket and its plan the card shows: a late `open` ticket never reopens a closed card (R5). */
function useSeen(ticket, plan) {
    const [seen, setSeen] = useState({ ticket, plan });
    const [last, setLast] = useState({ ticket, plan });
    if (last.ticket !== ticket || last.plan !== plan) {
        setLast({ ticket, plan });
        setSeen(acceptTicket(seen, { ticket, plan }));
    }
    return seen;
}
function outcomeData(seen, phase, textOf) {
    const block = seen.plan.blocks?.find((candidate) => candidate.type === 'outcome');
    const closure = phase === 'answered' ? 'answered' : phase === 'cancelled' ? 'cancelled' : 'expired';
    if (block?.type === 'outcome' && block.closure === closure)
        return { ...block };
    const { answer, question } = seen.ticket;
    const action = answer?.actionId === undefined ? undefined : question.actions.find((a) => a.id === answer.actionId);
    return {
        closure,
        ...(action === undefined ? {} : { actionLabel: textOf(action.label) }),
        ...(answer === undefined ? {} : { via: answer.via, answeredBy: answer.answeredBy }),
    };
}
/** The title of the modal: the summary's, else the first line of the plan's text (the name of a dialog is never empty). */
function summaryTitle(plan) {
    const summary = plan.blocks?.find((block) => block.type === 'summary');
    return summary?.type === 'summary' ? summary.title : (plan.chunks[0]?.split('\n')[0] ?? '');
}
/** What the card needs to be answered here: the buttons the plan offers, or the channels that can (R3). */
function channelsOf(plan, answerable) {
    if (answerable.on.length > 0)
        return answerable.on;
    const block = plan.blocks?.find((candidate) => candidate.type === 'answerOn');
    return block?.type === 'answerOn' ? block.channels : [];
}
/**
 * A question of the app, inline or in a modal (the same component, contract §2): the summary, a countdown on the host's clock
 * (`urgent` under a minute, announced politely once), the actions, an optional free-text field, and, once the ticket is closed
 * here or elsewhere, the outcome in place of the actions. An answer in flight shows « sending », disables every action and
 * blocks the frame's close (R4); nothing answers without a gesture (R5); a question this surface cannot answer shows the
 * channels that can (R3).
 */
export function QuestionCard(props) {
    const { presentation = 'inline', open = true, onClose } = props;
    const { ports } = useKit();
    const seen = useSeen(props.ticket, props.plan);
    const now = useNow(seen.ticket.status === 'open', TICK_MS);
    const phase = phaseOf(seen.ticket, now);
    const sendingText = useTextSending();
    const press = usePress(undefined, seen.ticket.id, true);
    const sending = press.busyKey !== null || sendingText.sending;
    useEffect(() => {
        if (isActionable(phase))
            return;
        press.release();
        sendingText.reset();
    }, [phase]);
    if (presentation === 'inline')
        return _jsx(QuestionBody, { ...props, seen: seen, phase: phase, now: now, press: press, text: sendingText, sending: sending });
    if (!open)
        return null;
    const Frame = ports.frame ?? DefaultFrame;
    return (_jsx(Frame, { title: summaryTitle(seen.plan), busy: sending, onClose: () => (sending ? undefined : onClose?.()), children: _jsx(QuestionBody, { ...props, seen: seen, phase: phase, now: now, press: press, text: sendingText, sending: sending }) }));
}
/** The free-text send of a question: one in flight, its failure kept. */
function useTextSending() {
    const emit = useEmit();
    const [sending, setSending] = useState(false);
    const [error, setError] = useState(null);
    const send = useCallback(async (ticketId, text) => {
        setSending(true);
        setError(null);
        const result = await emit({ type: 'text', text, replyToCard: ticketId });
        if (!result.ok) {
            setError(result.code);
            setSending(false);
        }
        return result.ok;
    }, [emit]);
    const reset = useCallback(() => setSending(false), []);
    return { sending, error, send, reset };
}
/** What a person can do while the question is open: the countdown, the channels that can answer (R3), the actions, the free text. */
function ActionSection({ seen, phase, now, press, text, sending, env, answerable }) {
    const { ticket, plan } = seen;
    const channels = channelsOf(plan, answerable);
    return (_jsxs(_Fragment, { children: [_jsx(Countdown, { phase: phase, left: secondsLeft(ticket.expiresAt, now) }), !answerable.here && channels.length > 0 ? _jsx(AnswerOnView, { channels: channels }) : null, _jsx(ButtonRows, { all: plan.buttons, buttons: plan.buttons, disabled: sending || !answerable.here, busyKey: press.busyKey, cardRef: cardRefFor(env), onPress: press.press }), answerable.here && ticket.question.allowFreeText === true ? _jsx(FreeText, { disabled: sending, onSubmit: (value) => text.send(ticket.id, value) }) : null] }));
}
function QuestionBody({ seen, phase, now, press, text, sending, answerable = HERE, participants }) {
    const { t } = useKit();
    const thread = useThread();
    const textOf = useTextOf();
    const { ticket, plan } = seen;
    const actionable = isActionable(phase);
    const env = { plan, ticketId: ticket.id, answerable, press, disabled: !actionable || sending, typed: false };
    const error = press.error ?? text.error;
    return (_jsxs("section", { className: "vcc-question", "data-vcc-ticket": ticket.id, "data-vcc-phase": phase, "aria-busy": sending, children: [_jsx(PlanView, { env: env, skip: ['outcome', 'answerOn'], withButtons: false }), actionable ? _jsx(ActionSection, { seen: seen, phase: phase, now: now, press: press, text: text, sending: sending, env: env, answerable: answerable }) : null, !actionable && phase !== 'closed' ? (_jsx("p", { className: "vcc-outcome", role: "status", "data-vcc-closure": phase, children: outcomeText(outcomeData(seen, phase, textOf), participants ?? thread.participants, t) })) : null, sending ? (_jsx("p", { className: "vcc-sending", role: "status", children: t('conv.question.sending') })) : null, error === null ? null : _jsx(ErrorLine, { code: error })] }));
}
