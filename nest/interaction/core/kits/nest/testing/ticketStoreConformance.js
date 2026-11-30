"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.describeTicketStoreConformance = describeTicketStoreConformance;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
const globals_1 = require("@jest/globals");
const ticketRace_1 = require("./ticketRace");
const ticketFixtures_1 = require("./ticketFixtures");
const claim = (until) => ({ kind: 'proof', until });
/**
 * The conformance suite of `TicketStore` (kits/CONTRACT.md S5, docs/contract.md §4, docs/engine.md §11.2): a store passes it
 * or it is not a store the core can run on. Reusable as is by the vx-public `interaction` module on its own tables:
 * `describeTicketStoreConformance({ name, create })` with a `create` that builds its `TicketStore` on a fresh database.
 */
function describeTicketStoreConformance(options) {
    (0, globals_1.describe)(`TicketStore conformance: ${options.name}`, () => {
        let harness;
        const store = () => harness.store;
        (0, globals_1.beforeAll)(async () => {
            harness = await options.create();
        });
        (0, globals_1.afterAll)(async () => {
            await harness?.dispose();
        });
        insertSuite(store);
        updateSuite(store);
        claimSuite(store);
        expirySuite(store);
        dispatchSuite(store);
        (0, ticketRace_1.raceStoreSuite)(() => harness, options.core);
    });
}
async function insertOpen(store, conversationId, ticket) {
    const result = await store.write({ conversationId, ticket });
    (0, globals_1.expect)(result.applied).toBe(true);
}
function insertSuite(store) {
    (0, globals_1.describe)('insertion', () => {
        (0, globals_1.it)('stores the line and says it applied', async () => {
            const conversationId = (0, ticketFixtures_1.freshId)('c');
            const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
            (0, globals_1.expect)(await store().write({ conversationId, ticket })).toEqual({ stored: ticket, applied: true });
            (0, globals_1.expect)(await store().read(conversationId, ticket.id)).toEqual(ticket);
        });
        (0, globals_1.it)('an insertion of an existing id is not applied and answers the stored line', async () => {
            const conversationId = (0, ticketFixtures_1.freshId)('c');
            const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
            await insertOpen(store(), conversationId, ticket);
            const second = await store().write({ conversationId, ticket: { ...ticket, recipients: ['ana'] } });
            (0, globals_1.expect)(second).toEqual({ stored: ticket, applied: false });
        });
        (0, globals_1.it)('the same question under another id is the same line: not applied, the existing line answered', async () => {
            const conversationId = (0, ticketFixtures_1.freshId)('c');
            const first = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
            await insertOpen(store(), conversationId, first);
            const again = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'), { question: first.question });
            (0, globals_1.expect)(await store().write({ conversationId, ticket: again })).toEqual({ stored: first, applied: false });
            (0, globals_1.expect)(await store().read(conversationId, again.id)).toBeNull();
        });
        (0, globals_1.it)('a ticket belongs to its conversation: the same id in two conversations is two lines', async () => {
            const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
            const [a, b] = [(0, ticketFixtures_1.freshId)('c'), (0, ticketFixtures_1.freshId)('c')];
            await insertOpen(store(), a, ticket);
            await insertOpen(store(), b, ticket);
            (0, globals_1.expect)(await store().read(a, ticket.id)).toEqual(ticket);
            (0, globals_1.expect)(await store().read(b, 'unknown')).toBeNull();
        });
    });
}
function updateSuite(store) {
    (0, globals_1.describe)('conditional update', () => {
        (0, globals_1.it)('applies when the status is the expected one, and the line becomes the written one', async () => {
            const conversationId = (0, ticketFixtures_1.freshId)('c');
            const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
            await insertOpen(store(), conversationId, ticket);
            const answered = (0, ticketFixtures_1.answeredTicket)(ticket, 'ben', 'approve', 5_000);
            (0, globals_1.expect)(await store().write({ conversationId, ticket: answered, expected: (0, ticketFixtures_1.openExpectation)(5_000) })).toEqual({ stored: answered, applied: true });
            (0, globals_1.expect)(await store().read(conversationId, ticket.id)).toEqual(answered);
        });
        (0, globals_1.it)('is not applied on a line that moved: the first answer wins, the second gets the winner\'s line', async () => {
            const conversationId = (0, ticketFixtures_1.freshId)('c');
            const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
            await insertOpen(store(), conversationId, ticket);
            const first = (0, ticketFixtures_1.answeredTicket)(ticket, 'ben', 'approve', 5_000);
            const second = (0, ticketFixtures_1.answeredTicket)(ticket, 'ana', 'deny', 5_000);
            (0, globals_1.expect)((await store().write({ conversationId, ticket: first, expected: (0, ticketFixtures_1.openExpectation)(5_000) })).applied).toBe(true);
            (0, globals_1.expect)(await store().write({ conversationId, ticket: second, expected: (0, ticketFixtures_1.openExpectation)(5_000) })).toEqual({ stored: first, applied: false });
        });
        (0, globals_1.it)('an identical write replayed is not applied a second time', async () => {
            const conversationId = (0, ticketFixtures_1.freshId)('c');
            const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
            await insertOpen(store(), conversationId, ticket);
            const answered = (0, ticketFixtures_1.answeredTicket)(ticket, 'ben', 'approve', 5_000);
            const write = { conversationId, ticket: answered, expected: (0, ticketFixtures_1.openExpectation)(5_000) };
            (0, globals_1.expect)((await store().write(write)).applied).toBe(true);
            (0, globals_1.expect)((await store().write(write)).applied).toBe(false);
        });
        (0, globals_1.it)('an update of a line that does not exist is not applied and stores nothing', async () => {
            const conversationId = (0, ticketFixtures_1.freshId)('c');
            const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
            (0, globals_1.expect)(await store().write({ conversationId, ticket: (0, ticketFixtures_1.answeredTicket)(ticket, 'ben', 'approve', 5_000), expected: (0, ticketFixtures_1.openExpectation)(5_000) })).toEqual({ stored: null, applied: false });
            (0, globals_1.expect)(await store().read(conversationId, ticket.id)).toBeNull();
        });
    });
}
function claimSuite(store) {
    (0, globals_1.describe)('reservation (claim) on an open line', () => {
        (0, globals_1.it)('is taken once; a live claim blocks another; a lapsed one is taken over; the exact claim closes', async () => {
            const conversationId = (0, ticketFixtures_1.freshId)('c');
            const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
            await insertOpen(store(), conversationId, ticket);
            const held = { ...ticket, claim: claim(20_000) };
            (0, globals_1.expect)((await store().write({ conversationId, ticket: held, expected: (0, ticketFixtures_1.openExpectation)(5_000) })).applied).toBe(true);
            const rival = { ...ticket, claim: claim(30_000) };
            (0, globals_1.expect)((await store().write({ conversationId, ticket: rival, expected: (0, ticketFixtures_1.openExpectation)(6_000) })).applied).toBe(false);
            (0, globals_1.expect)((await store().write({ conversationId, ticket: rival, expected: (0, ticketFixtures_1.openExpectation)(20_000) })).applied).toBe(true);
            const exact = { status: 'open', claim: claim(30_000), at: 21_000 };
            const answered = (0, ticketFixtures_1.answeredTicket)(ticket, 'ben', 'approve', 21_000);
            (0, globals_1.expect)((await store().write({ conversationId, ticket: answered, expected: { ...exact, claim: claim(29_999) } })).applied).toBe(false);
            (0, globals_1.expect)((await store().write({ conversationId, ticket: answered, expected: exact })).applied).toBe(true);
        });
        (0, globals_1.it)('a release writes the claim away only for the exact claim', async () => {
            const conversationId = (0, ticketFixtures_1.freshId)('c');
            const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
            await insertOpen(store(), conversationId, ticket);
            await store().write({ conversationId, ticket: { ...ticket, claim: claim(20_000) }, expected: (0, ticketFixtures_1.openExpectation)(5_000) });
            const release = (until) => store().write({ conversationId, ticket, expected: { status: 'open', claim: claim(until), at: 6_000 } });
            (0, globals_1.expect)((await release(19_000)).applied).toBe(false);
            (0, globals_1.expect)((await release(20_000)).applied).toBe(true);
            (0, globals_1.expect)((await store().read(conversationId, ticket.id))?.claim).toBeUndefined();
        });
    });
}
function expirySuite(store) {
    (0, globals_1.describe)('expiry is judged against the write\'s own instant, strictly', () => {
        const seeded = async () => {
            const conversationId = (0, ticketFixtures_1.freshId)('c');
            const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
            await insertOpen(store(), conversationId, ticket);
            return { conversationId, ticket };
        };
        (0, globals_1.it)('an answer one millisecond before the expiry is applied, one at the expiry is not', async () => {
            const { conversationId, ticket } = await seeded();
            const late = (0, ticketFixtures_1.answeredTicket)(ticket, 'ben', 'approve', ticketFixtures_1.EXPIRES_AT);
            (0, globals_1.expect)((await store().write({ conversationId, ticket: late, expected: (0, ticketFixtures_1.openExpectation)(ticketFixtures_1.EXPIRES_AT) })).applied).toBe(false);
            const inTime = (0, ticketFixtures_1.answeredTicket)(ticket, 'ben', 'approve', ticketFixtures_1.EXPIRES_AT - 1);
            (0, globals_1.expect)((await store().write({ conversationId, ticket: inTime, expected: (0, ticketFixtures_1.openExpectation)(ticketFixtures_1.EXPIRES_AT - 1) })).applied).toBe(true);
        });
        (0, globals_1.it)('an expiry is applied from the expiry on, never before', async () => {
            const { conversationId, ticket } = await seeded();
            const expired = { ...ticket, status: 'expired', dispatch: { state: 'pending', attempts: 0, nextAt: ticketFixtures_1.EXPIRES_AT + 60_000 } };
            (0, globals_1.expect)((await store().write({ conversationId, ticket: expired, expected: (0, ticketFixtures_1.openExpectation)(ticketFixtures_1.EXPIRES_AT - 1) })).applied).toBe(false);
            (0, globals_1.expect)((await store().write({ conversationId, ticket: expired, expected: (0, ticketFixtures_1.openExpectation)(ticketFixtures_1.EXPIRES_AT) })).applied).toBe(true);
        });
        (0, globals_1.it)('taking a claim needs the line unexpired at that instant; a cancellation does not', async () => {
            const { conversationId, ticket } = await seeded();
            const held = { ...ticket, claim: claim(ticketFixtures_1.EXPIRES_AT + 15_000) };
            (0, globals_1.expect)((await store().write({ conversationId, ticket: held, expected: (0, ticketFixtures_1.openExpectation)(ticketFixtures_1.EXPIRES_AT) })).applied).toBe(false);
            const cancelled = { ...ticket, status: 'cancelled', cancelReason: 'withdrawn', dispatch: { state: 'pending', attempts: 0, nextAt: ticketFixtures_1.EXPIRES_AT + 70_000 } };
            (0, globals_1.expect)((await store().write({ conversationId, ticket: cancelled, expected: (0, ticketFixtures_1.openExpectation)(ticketFixtures_1.EXPIRES_AT + 10_000) })).applied).toBe(true);
        });
    });
}
async function closedLine(store, nextAt) {
    const conversationId = (0, ticketFixtures_1.freshId)('c');
    const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
    await insertOpen(store, conversationId, ticket);
    const base = (0, ticketFixtures_1.answeredTicket)(ticket, 'ben', 'approve', 5_000);
    const answered = { ...base, dispatch: nextAt === undefined ? { state: 'pending', attempts: 1 } : { state: 'pending', attempts: 1, nextAt } };
    await store.write({ conversationId, ticket: answered, expected: (0, ticketFixtures_1.openExpectation)(5_000) });
    return { conversationId, answered };
}
const settled = (ticket) => ({ ...ticket, dispatch: { state: 'done', attempts: 1 } });
const pendingExpectation = (nextAt, attempts = 1) => ({
    status: 'answered',
    at: 70_000,
    dispatch: { state: 'pending', attempts, ...(nextAt === undefined ? {} : { nextAt }) },
});
function exactDispatchTests(store) {
    (0, globals_1.it)('applies when state, attempts and next attempt are exactly the ones the core saw', async () => {
        const { conversationId, answered } = await closedLine(store(), 65_000);
        const attempt = (expected) => store().write({ conversationId, ticket: settled(answered), expected });
        (0, globals_1.expect)((await attempt(pendingExpectation(65_001))).applied).toBe(false);
        (0, globals_1.expect)((await attempt(pendingExpectation(undefined))).applied).toBe(false);
        (0, globals_1.expect)((await attempt(pendingExpectation(65_000, 2))).applied).toBe(false);
        (0, globals_1.expect)((await attempt(pendingExpectation(65_000))).applied).toBe(true);
    });
    (0, globals_1.it)('an absent next attempt means NULL, and only NULL', async () => {
        const { conversationId, answered } = await closedLine(store());
        const attempt = (expected) => store().write({ conversationId, ticket: settled(answered), expected });
        (0, globals_1.expect)((await attempt(pendingExpectation(65_000))).applied).toBe(false);
        (0, globals_1.expect)((await attempt(pendingExpectation(undefined))).applied).toBe(true);
    });
}
function reopenDispatchTest(store) {
    (0, globals_1.it)('a cancelled line reopens only from the exact settled hand-over state', async () => {
        const conversationId = (0, ticketFixtures_1.freshId)('c');
        const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
        await insertOpen(store(), conversationId, ticket);
        const cancelled = { ...ticket, status: 'cancelled', cancelReason: 'withdrawn', dispatch: { state: 'done', attempts: 1 } };
        await store().write({ conversationId, ticket: cancelled, expected: (0, ticketFixtures_1.openExpectation)(5_000) });
        const reopened = { ...ticket, expiresAt: ticketFixtures_1.EXPIRES_AT + 60_000 };
        const expected = (attempts) => ({ status: 'cancelled', at: 9_000, dispatch: { state: 'done', attempts } });
        (0, globals_1.expect)((await store().write({ conversationId, ticket: reopened, expected: expected(2) })).applied).toBe(false);
        (0, globals_1.expect)((await store().write({ conversationId, ticket: reopened, expected: expected(1) })).applied).toBe(true);
        (0, globals_1.expect)(await store().read(conversationId, ticket.id)).toEqual(reopened);
    });
}
function dispatchSuite(store) {
    (0, globals_1.describe)('closed line: the exact hand-over state', () => {
        exactDispatchTests(store);
        reopenDispatchTest(store);
    });
}
