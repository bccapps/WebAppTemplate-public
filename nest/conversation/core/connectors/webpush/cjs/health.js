"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PushHealth = void 0;
class PushHealth {
    #disableAfter;
    #keySuspectAfter;
    #windowMs;
    #maxTracked;
    #streaks = new Map();
    constructor(options = {}) {
        this.#disableAfter = options.disableAfter ?? 5;
        this.#keySuspectAfter = options.keySuspectAfter ?? 3;
        this.#windowMs = options.windowMs ?? 86_400_000;
        this.#maxTracked = options.maxTracked ?? 10_000;
        for (const value of [this.#disableAfter, this.#keySuspectAfter, this.#windowMs, this.#maxTracked]) {
            if (!Number.isInteger(value) || value < 1)
                throw new Error('PushHealth: every option is a positive integer');
        }
    }
    /**
     * Feeds one outcome of subscription `subscriptionId` and returns what to do about THAT subscription:
     * `delete` (`SUBSCRIPTION_GONE`: remove it), `disable` (`disableAfter` consecutive `VAPID_REJECTED`, while the fault does not look like
     * the key), `check-key` (several subscriptions are refused at once: check the VAPID pair and `sub`, touch no subscription), `none`.
     * A `sent` clears the subscription's count; any other answer (429, 5xx, no answer) neither counts nor clears.
     */
    record(subscriptionId, result, nowMs) {
        if (result.status === 'sent')
            return this.#clear(subscriptionId);
        if (result.code === 'SUBSCRIPTION_GONE')
            return this.#clear(subscriptionId, 'delete');
        if (result.code !== 'VAPID_REJECTED')
            return 'none';
        const streak = this.#bump(subscriptionId, nowMs);
        if (this.#refusedNow(nowMs) >= this.#keySuspectAfter)
            return 'check-key';
        return streak.count >= this.#disableAfter ? 'disable' : 'none';
    }
    /** Forget a subscription (the host disabled or deleted it). */
    forget(subscriptionId) {
        this.#streaks.delete(subscriptionId);
    }
    #clear(subscriptionId, advice = 'none') {
        this.#streaks.delete(subscriptionId);
        return advice;
    }
    #bump(subscriptionId, nowMs) {
        const known = this.#streaks.get(subscriptionId);
        const streak = { count: known !== undefined && nowMs - known.at <= this.#windowMs ? known.count + 1 : 1, at: nowMs };
        this.#streaks.delete(subscriptionId);
        this.#streaks.set(subscriptionId, streak);
        if (this.#streaks.size > this.#maxTracked)
            this.#streaks.delete(this.#streaks.keys().next().value);
        return streak;
    }
    #refusedNow(nowMs) {
        let count = 0;
        for (const streak of this.#streaks.values())
            if (nowMs - streak.at <= this.#windowMs)
                count += 1;
        return count;
    }
}
Object.defineProperty(exports, "PushHealth", { enumerable: true, get: function () { return PushHealth; } });
