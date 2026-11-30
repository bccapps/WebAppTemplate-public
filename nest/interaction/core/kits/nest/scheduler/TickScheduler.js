"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TickScheduler = void 0;
const clock_1 = require("../util/clock");
/**
 * S4. Each conversation's next wake is stored with its snapshot (`wake_at`). A poll reserves the due ones, by a conditional
 * `UPDATE` (portable: no `SKIP LOCKED`, no advisory lock), sends each a `tick` through the host (which saves the snapshot and
 * the next `wake_at`, or removes it) and frees the reservation. Two schedulers on one database never send the same wake
 * twice, a `tick` is never sent before `wakeAt`, and a worker that dies after reserving only delays the wake until its
 * reservation lapses.
 */
class TickScheduler {
    store;
    host;
    tracer;
    #clock;
    #claimMs;
    #batch;
    constructor(store, host, tracer, options = {}) {
        this.store = store;
        this.host = host;
        this.tracer = tracer;
        this.#clock = options.clock ?? clock_1.systemClock;
        this.#claimMs = options.claimMs ?? 30_000;
        this.#batch = options.batch ?? 20;
    }
    /** One poll: returns how many ticks were sent. */
    async pollOnce() {
        const due = await this.store.claimDue(this.host.workerId, this.#clock.now(), this.#claimMs, this.#batch);
        const sent = await Promise.all(due.map((wake) => this.#fire(wake.conversationId, wake.wakeAt)));
        return sent.filter(Boolean).length;
    }
    async #fire(conversationId, wakeAt) {
        try {
            await this.host.tickClaimed(conversationId, wakeAt);
            return true;
        }
        catch (error) {
            this.tracer.error('conv.kit.tick_failed', conversationId, { reason: error instanceof Error ? error.name : 'unknown' });
            return false;
        }
    }
}
exports.TickScheduler = TickScheduler;
