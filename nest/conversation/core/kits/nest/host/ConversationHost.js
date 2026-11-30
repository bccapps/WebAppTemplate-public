"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConversationHost = void 0;
/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
const node_crypto_1 = require("node:crypto");
const ActionExecutor_1 = require("../actions/ActionExecutor");
const logSink_1 = require("../actions/logSink");
const tracer_1 = require("../actions/tracer");
const schema_1 = require("../core/schema");
const InstanceRegistry_1 = require("../instances/InstanceRegistry");
const clock_1 = require("../util/clock");
const errors_1 = require("../util/errors");
const mutex_1 = require("../util/mutex");
const stamp_1 = require("./stamp");
/**
 * Hosts conversations: the façade's instances in memory, their snapshots in the store, one writer per conversation (S1:
 * an in-process mutex, then the lease of the snapshot row), the actions of every step executed in order (S5), the
 * snapshot saved before the call returns (S2), time that never goes backwards (S3), a poisoned core rebuilt (S6).
 *
 * `submit` returning IS the acknowledgement: it returns after the snapshot that follows the input's step was saved. When
 * it throws (lease held elsewhere, lease lost, core unusable) the input is not acknowledged: the caller keeps it and retries.
 */
class ConversationHost {
    store;
    options;
    workerId;
    #registry;
    #mutex = new mutex_1.KeyedMutex();
    #executor;
    #tracer;
    #clock;
    #sleep;
    #leaseMs;
    #leaseAttempts;
    #leasePollMs;
    #maxRounds;
    constructor(store, options, ports) {
        this.store = store;
        this.options = options;
        (0, schema_1.assertSchemaAccepted)(options.coreVersions().schema);
        this.workerId = options.workerId ?? (0, node_crypto_1.randomUUID)();
        this.#clock = options.clock ?? clock_1.systemClock;
        this.#sleep = options.sleep ?? clock_1.realSleep;
        this.#leaseMs = options.leaseMs ?? 30_000;
        this.#leasePollMs = options.leasePollMs ?? 25;
        this.#leaseAttempts = Math.ceil((options.leaseWaitMs ?? 5_000) / this.#leasePollMs);
        this.#maxRounds = options.maxRounds ?? 32;
        this.#registry = new InstanceRegistry_1.InstanceRegistry(options.registryCapacity ?? 256);
        this.#tracer = new tracer_1.KitTracer(ports.log ?? new logSink_1.NestLogSink());
        this.#executor = new ActionExecutor_1.ActionExecutor(ports, this.#tracer);
    }
    /** Creates the conversation from its configuration; false (and nothing changes) when it already exists. */
    open(config) {
        const conversationId = config.conversation.id;
        return this.#mutex.run(conversationId, async () => {
            const handle = this.options.core.open(config);
            try {
                const versions = this.options.coreVersions();
                return await this.store.insertIfAbsent({ conversationId, snapshot: handle.snapshot(), coreApi: versions.coreApi, coreVersion: versions.core, now: this.#clock.now() });
            }
            finally {
                (0, InstanceRegistry_1.closeQuietly)(handle);
            }
        });
    }
    /** Steps the core with the caller's events, executes the actions, saves, then returns (= acknowledges). */
    submit(conversationId, events) {
        return this.#mutex.run(conversationId, () => this.#cycle({ conversationId, events }));
    }
    /** The scheduler's entry: sends a `tick` for a wake the scheduler reserved (S4). */
    tickClaimed(conversationId, wakeAt) {
        return this.#mutex.run(conversationId, () => this.#cycle({ conversationId, events: [], tickAtLeast: wakeAt }));
    }
    /** Drops the cached instance (the next call restores it from the store). */
    evict(conversationId) {
        this.#registry.evict(conversationId);
    }
    /** Frees every cached instance (shutdown). */
    close() {
        this.#registry.clear();
    }
    async #cycle(request) {
        const id = request.conversationId;
        if (request.events.length === 0 && request.tickAtLeast === undefined)
            return this.#idle(id);
        await this.#acquire(id);
        let session;
        try {
            session = await this.#checkout(id);
            const run = await this.#drive(session, request);
            await this.#commit(session, run);
            this.#registry.give(id, { handle: session.handle, revision: session.revision });
            await this.options.onPhase?.('saved', { conversationId: id, round: run.rounds.length });
            return { conversationId: id, actions: run.actions, fed: run.fed, errors: run.errors, wakeAt: run.wakeAt, rounds: run.rounds.length, revision: session.revision, lastT: session.lastT };
        }
        catch (error) {
            this.#registry.evict(id);
            if (session !== undefined)
                (0, InstanceRegistry_1.closeQuietly)(session.handle);
            await this.store.release(id, this.workerId).catch(() => undefined);
            throw error;
        }
    }
    /** No event, nothing to step: the stored `wake_at` must not be rewritten from a step that never happened. */
    async #idle(id) {
        const header = await this.store.loadHeader(id);
        if (header === null)
            throw new errors_1.UnknownConversationError(id);
        return { conversationId: id, actions: [], fed: [], errors: [], wakeAt: undefined, rounds: 0, revision: header.revision, lastT: header.lastT };
    }
    /** Takes the conversation's lease, waiting for another worker's for up to `leaseWaitMs`. */
    async #acquire(id) {
        for (let attempt = 0;; attempt += 1) {
            if (await this.store.acquireLease(id, this.workerId, this.#clock.now(), this.#leaseMs))
                return;
            if ((await this.store.loadHeader(id)) === null)
                throw new errors_1.UnknownConversationError(id);
            if (attempt >= this.#leaseAttempts) {
                this.#tracer.warn('conv.kit.lease_busy', id, { worker: this.workerId });
                throw new errors_1.ConversationBusyError(id);
            }
            await this.#sleep(this.#leasePollMs);
        }
    }
    /** The cached instance when its revision is the stored one, else the instance restored from the stored snapshot. */
    async #checkout(id) {
        const header = await this.store.loadHeader(id);
        if (header === null)
            throw new errors_1.UnknownConversationError(id);
        const cached = this.#registry.take(id);
        if (cached !== undefined && cached.revision === header.revision)
            return { id, handle: cached.handle, revision: cached.revision, lastT: header.lastT };
        if (cached !== undefined)
            (0, InstanceRegistry_1.closeQuietly)(cached.handle);
        return this.#restore(id);
    }
    async #restore(id) {
        const row = await this.store.loadFull(id);
        if (row === null)
            throw new errors_1.UnknownConversationError(id);
        try {
            return { id, handle: this.options.core.restore(row.snapshot), revision: row.revision, lastT: row.lastT };
        }
        catch (error) {
            throw new errors_1.SnapshotUnusableError(id, error);
        }
    }
    /** Rounds: step, execute the actions in order, feed the responses back, until nothing is left to answer. */
    async #drive(session, request) {
        const run = { actions: [], fed: [], rounds: [], errors: [], wakeAt: undefined };
        let pending = this.#initialEvents(session, request);
        for (let round = 0; pending.length > 0; round += 1) {
            if (round >= this.#maxRounds) {
                this.#tracer.error('conv.kit.rounds_exceeded', session.id, { rounds: round });
                break;
            }
            const stamped = this.#stamp(session, pending);
            const step = await this.#guarded(session, run, (handle) => handle.step(stamped));
            run.rounds.push(stamped);
            run.fed.push(...stamped);
            run.actions.push(...step.actions);
            run.wakeAt = step.wakeAt;
            if (step.error !== undefined)
                run.errors.push(step.error);
            await this.options.onPhase?.('stepped', { conversationId: session.id, round });
            pending = await this.#executor.run(step.actions, { conversationId: session.id, now: () => Math.max(this.#clock.now(), session.lastT) });
            await this.#renew(session);
            await this.options.onPhase?.('executed', { conversationId: session.id, round });
        }
        return run;
    }
    #initialEvents(session, request) {
        if (request.tickAtLeast === undefined)
            return request.events;
        return [{ type: 'tick', t: Math.max(this.#clock.now(), session.lastT, request.tickAtLeast) }];
    }
    #stamp(session, events) {
        const stamped = (0, stamp_1.stampEvents)(events, session.lastT);
        session.lastT = stamped.lastT;
        if (stamped.clamped > 0)
            this.#tracer.warn('conv.kit.clock_clamped', session.id, { events: stamped.clamped });
        return stamped.events;
    }
    /** The lease is pushed forward after every round; a lost lease aborts the cycle before anything else is written. */
    async #renew(session) {
        if (!(await this.store.renewLease(session.id, this.workerId, this.#clock.now(), this.#leaseMs)))
            throw new errors_1.LeaseLostError(session.id);
    }
    /**
     * S6: a call into the core that throws means the instance is lost (the façade never throws for a refused event). It is
     * discarded, rebuilt from the stored snapshot, fast-forwarded through the rounds already applied in this cycle (the core is
     * deterministic: their actions are not executed again), and the call is made once more; a second failure aborts.
     */
    async #guarded(session, run, call) {
        try {
            return call(session.handle);
        }
        catch (first) {
            await this.#rebuild(session, run, first);
            try {
                return call(session.handle);
            }
            catch (second) {
                throw new errors_1.CorePoisonedError(session.id, second);
            }
        }
    }
    async #rebuild(session, run, cause) {
        this.#tracer.error('conv.kit.core_rebuilt', session.id, { rounds: run.rounds.length });
        (0, InstanceRegistry_1.closeQuietly)(session.handle);
        const rebuilt = await this.#restore(session.id);
        if (rebuilt.revision !== session.revision)
            throw new errors_1.LeaseLostError(session.id);
        try {
            for (const round of run.rounds)
                rebuilt.handle.step(round);
        }
        catch (error) {
            (0, InstanceRegistry_1.closeQuietly)(rebuilt.handle);
            throw new errors_1.CorePoisonedError(session.id, error ?? cause);
        }
        session.handle = rebuilt.handle;
    }
    /** S2: the snapshot, `last_t` and `wake_at` in one fenced statement that also frees the lease. */
    async #commit(session, run) {
        const snapshot = await this.#guarded(session, run, (handle) => handle.snapshot());
        const versions = this.options.coreVersions();
        const saved = await this.store.saveAndRelease(session.id, this.workerId, session.revision, {
            snapshot,
            coreApi: versions.coreApi,
            coreVersion: versions.core,
            lastT: session.lastT,
            wakeAt: run.wakeAt ?? null,
            now: this.#clock.now(),
        });
        if (!saved)
            throw new errors_1.LeaseLostError(session.id);
        session.revision += 1;
    }
}
exports.ConversationHost = ConversationHost;
