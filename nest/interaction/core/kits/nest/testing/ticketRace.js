"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.raceStoreSuite = raceStoreSuite;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
const globals_1 = require("@jest/globals");
const ticketFixtures_1 = require("./ticketFixtures");
const ROUNDS = 5;
const WRITERS = 8;
/** The stores the contenders write through: the harness's, and another connection's when it gave one. */
async function contenders(harness) {
    const other = harness.another === undefined ? harness.store : await harness.another();
    return Array.from({ length: WRITERS }, (_, i) => (i % 2 === 0 ? harness.store : other));
}
function count(items, test) {
    return items.filter(test).length;
}
function insertionRace(harness) {
    (0, globals_1.it)('concurrent insertions of one ticket: exactly one applied, every other answers the same stored line', async () => {
        const stores = await contenders(harness());
        for (let round = 0; round < ROUNDS; round += 1) {
            const conversationId = (0, ticketFixtures_1.freshId)('c');
            const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
            const results = await Promise.all(stores.map((store) => store.write({ conversationId, ticket })));
            (0, globals_1.expect)(count(results, (r) => r.applied)).toBe(1);
            for (const result of results)
                (0, globals_1.expect)(result.stored).toEqual(ticket);
        }
    });
}
function identicalAnswerRace(harness) {
    (0, globals_1.it)('concurrent identical answers: exactly one applied', async () => {
        const stores = await contenders(harness());
        for (let round = 0; round < ROUNDS; round += 1) {
            const conversationId = (0, ticketFixtures_1.freshId)('c');
            const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
            await stores[0]?.write({ conversationId, ticket });
            const answered = (0, ticketFixtures_1.answeredTicket)(ticket, 'ben', 'approve', 5_000);
            const results = await Promise.all(stores.map((store) => store.write({ conversationId, ticket: answered, expected: (0, ticketFixtures_1.openExpectation)(5_000) })));
            (0, globals_1.expect)(count(results, (r) => r.applied)).toBe(1);
        }
    });
}
function differentAnswerRace(harness) {
    (0, globals_1.it)('concurrent different answers: the first to land wins, every loser is told the winner\'s line', async () => {
        const stores = await contenders(harness());
        for (let round = 0; round < ROUNDS; round += 1) {
            const conversationId = (0, ticketFixtures_1.freshId)('c');
            const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
            await stores[0]?.write({ conversationId, ticket });
            const answers = stores.map((_, i) => (0, ticketFixtures_1.answeredTicket)(ticket, i % 2 === 0 ? 'ben' : 'ana', i % 3 === 0 ? 'deny' : 'approve', 5_000 + i));
            const results = await Promise.all(stores.map((store, i) => store.write({ conversationId, ticket: answers[i], expected: (0, ticketFixtures_1.openExpectation)(5_000) })));
            const winner = results.findIndex((r) => r.applied);
            (0, globals_1.expect)(count(results, (r) => r.applied)).toBe(1);
            (0, globals_1.expect)(await stores[0]?.read(conversationId, ticket.id)).toEqual(answers[winner]);
            results.forEach((result, i) => i !== winner && (0, globals_1.expect)(result.stored).toEqual(answers[winner]));
        }
    });
}
function claimRace(harness) {
    (0, globals_1.it)('concurrent claims on an open line: exactly one holds it', async () => {
        const stores = await contenders(harness());
        for (let round = 0; round < ROUNDS; round += 1) {
            const conversationId = (0, ticketFixtures_1.freshId)('c');
            const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
            await stores[0]?.write({ conversationId, ticket });
            const results = await Promise.all(stores.map((store, i) => store.write({ conversationId, ticket: { ...ticket, claim: { kind: 'proof', until: 20_000 + i } }, expected: (0, ticketFixtures_1.openExpectation)(5_000) })));
            (0, globals_1.expect)(count(results, (r) => r.applied)).toBe(1);
        }
    });
}
/** Concurrent writers on one line: the conditional write is the only arbiter. */
function raceStoreSuite(harness, core) {
    (0, globals_1.describe)('races', () => {
        insertionRace(harness);
        identicalAnswerRace(harness);
        differentAnswerRace(harness);
        claimRace(harness);
        if (core !== undefined)
            engineRaceSuite(harness, core);
    });
}
/** One engine of the race: its core instance and the writes it has sent. */
class Engine {
    handle;
    conversationId;
    store;
    actions = [];
    constructor(handle, conversationId, store) {
        this.handle = handle;
        this.conversationId = conversationId;
        this.store = store;
    }
    /** Steps with the events, writes every `persistTicket` through the store, feeds the syncs back, until quiet. */
    async feed(events, t) {
        let pending = events;
        while (pending.length > 0) {
            const { actions } = this.handle.step(pending);
            this.actions.push(...actions);
            pending = [];
            for (const action of actions) {
                if (action.type !== 'persistTicket')
                    continue;
                const { ticket, expected, writeId } = action;
                const result = await this.store.write({ conversationId: this.conversationId, ticket, ...(expected === undefined ? {} : { expected }) });
                pending.push({ type: 'ticketSync', t, ticket: result.stored ?? ticket, writeId, applied: result.applied });
            }
        }
    }
    count(type) {
        return count(this.actions, (action) => action.type === type);
    }
    tags() {
        return this.actions.flatMap((action) => (action.type === 'log' ? [action.record.tag] : []));
    }
}
async function twoEngines(harness, core) {
    const conversationId = (0, ticketFixtures_1.freshId)('race');
    const config = (0, ticketFixtures_1.raceConfig)(conversationId);
    const { store, another } = harness();
    const other = another === undefined ? store : await another();
    return { conversationId, a: new Engine(core.open(config), conversationId, store), b: new Engine(core.open(config), conversationId, other), store };
}
function sameQuestionRace(harness, core) {
    (0, globals_1.it)('the same question asked on both: one stores it and notifies, the other learns its write was lost and stays quiet', async () => {
        const { a, b } = await twoEngines(harness, core);
        const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
        await Promise.all([a.feed([(0, ticketFixtures_1.askEvent)(ticket, 1_000)], 1_000), b.feed([(0, ticketFixtures_1.askEvent)(ticket, 1_000)], 1_000)]);
        (0, globals_1.expect)(a.count('notifyTicket') + b.count('notifyTicket')).toBe(1);
        (0, globals_1.expect)([...a.tags(), ...b.tags()].filter((tag) => tag === 'conv.ticket.opened')).toHaveLength(1);
        (0, globals_1.expect)([...a.tags(), ...b.tags()]).toContain('conv.ticket.write_lost');
    });
}
function samePressRace(harness, core) {
    (0, globals_1.it)('the same press delivered to both: one answer is stored, one hand-over is requested', async () => {
        const { conversationId, a, b, store } = await twoEngines(harness, core);
        const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
        for (const engine of [a, b])
            await engine.feed([(0, ticketFixtures_1.askEvent)(ticket, 1_000)], 1_000);
        const press = (0, ticketFixtures_1.pressEvent)(ticket.id, 'ben', 0, 6_000, 'tg:101');
        await Promise.all([a.feed([press], 6_000), b.feed([press], 6_000)]);
        (0, globals_1.expect)(a.count('dispatchOutcome') + b.count('dispatchOutcome')).toBe(1);
        (0, globals_1.expect)([...a.tags(), ...b.tags()]).toContain('conv.ticket.write_lost');
        (0, globals_1.expect)((await store.read(conversationId, ticket.id))?.status).toBe('answered');
    });
}
function differentPressRace(harness, core) {
    (0, globals_1.it)('two people answer at the same time on two engines: the stored answer is the winner\'s, the loser is told so', async () => {
        const { conversationId, a, b, store } = await twoEngines(harness, core);
        const ticket = (0, ticketFixtures_1.openTicket)((0, ticketFixtures_1.freshId)('t'));
        for (const engine of [a, b])
            await engine.feed([(0, ticketFixtures_1.askEvent)(ticket, 1_000)], 1_000);
        await Promise.all([a.feed([(0, ticketFixtures_1.pressEvent)(ticket.id, 'ben', 0, 6_000, 'tg:1')], 6_000), b.feed([(0, ticketFixtures_1.pressEvent)(ticket.id, 'ana', 1, 6_000, 'tg:2')], 6_000)]);
        (0, globals_1.expect)(a.count('dispatchOutcome') + b.count('dispatchOutcome')).toBe(1);
        (0, globals_1.expect)((await store.read(conversationId, ticket.id))?.answer?.answeredBy).toBe(a.count('dispatchOutcome') === 1 ? 'ben' : 'ana');
    });
}
function engineRaceSuite(harness, core) {
    (0, globals_1.describe)('two engines racing one ticket (the real core)', () => {
        sameQuestionRace(harness, core);
        samePressRace(harness, core);
        differentPressRace(harness, core);
    });
}
