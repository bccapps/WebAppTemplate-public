"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.openExpectation = exports.EXPIRES_AT = void 0;
exports.freshId = freshId;
exports.openTicket = openTicket;
exports.answeredTicket = answeredTicket;
exports.raceConfig = raceConfig;
exports.askEvent = askEvent;
exports.pressEvent = pressEvent;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
const node_crypto_1 = require("node:crypto");
exports.EXPIRES_AT = 600_000;
/** A fresh conversation id (the suites share one database, never a conversation). */
function freshId(prefix) {
    return `${prefix}-${(0, node_crypto_1.randomUUID)()}`;
}
/** An open ticket (question of two actions, two recipients, no claim, dispatch `none`). */
function openTicket(id, overrides = {}) {
    return {
        id,
        question: {
            kind: 'testkit.approval',
            source: 'testkit',
            correlationId: `corr-${id}`,
            category: 'approval',
            summary: { title: { raw: 'Deploy?' }, body: { raw: 'Build 42 to production.' }, fields: [{ label: { raw: 'Target' }, value: 'production' }] },
            actions: [
                { id: 'approve', label: { raw: 'Approve' }, style: 'primary' },
                { id: 'deny', label: { raw: 'Deny' }, style: 'danger' },
            ],
            expiresAt: exports.EXPIRES_AT,
        },
        recipients: ['ana', 'ben'],
        status: 'open',
        expiresAt: exports.EXPIRES_AT,
        dispatch: { state: 'none', attempts: 0 },
        ...overrides,
    };
}
/** The ticket after an answer: `answered`, the outcome's hand-over pending (what the core writes on a direct answer). */
function answeredTicket(ticket, by, actionId, at) {
    return { ...ticket, status: 'answered', answer: { actionId, via: 'telegram', answeredBy: by, at }, dispatch: { state: 'pending', attempts: 0, nextAt: at + 60_000 } };
}
const openExpectation = (at) => ({ status: 'open', at });
exports.openExpectation = openExpectation;
/** A valid conversation for the engine race: two humans and an agent. */
function raceConfig(conversationId) {
    const human = (id, name) => ({ id, kind: 'human', lang: 'en', names: [name], aliases: [], roles: [] });
    return {
        conversation: {
            id: conversationId,
            kind: 'group',
            participants: [human('ana', 'Ana'), human('ben', 'Ben'), { id: 'hub', kind: 'agent', names: ['Hub'], aliases: [], roles: [] }],
            policy: { agentsReply: true, receiptsVisible: false, write: { type: 'participants' } },
        },
    };
}
function askEvent(ticket, t) {
    return { type: 'ask', t, ticketId: ticket.id, question: ticket.question, recipients: ticket.recipients, fallbackReplies: {} };
}
/** A button press on the ticket's card by `participantId`, as a webhook would deliver it (hashed `ref`, linked assurance). */
function pressEvent(ticketId, participantId, actionIndex, t, updateRef) {
    return {
        type: 'inbound',
        inbound: {
            channel: 'telegram',
            surface: 'telegram',
            input: { type: 'press', cardRef: ticketId, actionIndex },
            sender: { assurance: 'linked', participantId, ref: `h-${participantId}` },
            t,
            trust: 'linked',
            updateRef,
        },
    };
}
