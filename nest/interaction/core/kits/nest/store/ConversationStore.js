"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConversationStore = void 0;
const VccConversationSnapshotEntity_1 = require("../entities/VccConversationSnapshotEntity");
const dbErrors_1 = require("./dbErrors");
/**
 * Snapshot rows and their lease, through conditional `UPDATE … WHERE` statements only (QueryBuilder, never
 * find-then-save, never `SKIP LOCKED` nor an advisory lock): the same statements run on Postgres and SQLite, and the
 * single statement is the arbiter between workers (S1, S4, S7).
 */
class ConversationStore {
    #repo;
    constructor(dataSource) {
        this.#repo = dataSource.getRepository(VccConversationSnapshotEntity_1.VccConversationSnapshotEntity);
    }
    /** Inserts the row; false when it already exists (a concurrent `open`). */
    async insertIfAbsent(row) {
        try {
            await this.#repo.insert({
                conversationId: row.conversationId,
                coreApi: row.coreApi,
                coreVersion: row.coreVersion,
                snapshot: row.snapshot,
                lastT: 0,
                wakeAt: null,
                leaseOwner: null,
                leaseUntil: null,
                revision: 0,
                updatedAt: row.now,
            });
            return true;
        }
        catch (error) {
            if ((0, dbErrors_1.isUniqueViolation)(error))
                return false;
            throw error;
        }
    }
    /**
     * Takes the lease when it is free, expired, or already this owner's. One statement: of two workers, one gets `true`.
     * The lease is the fence of every later save of the cycle.
     */
    async acquireLease(conversationId, owner, now, leaseMs) {
        const result = await this.#repo
            .createQueryBuilder()
            .update(VccConversationSnapshotEntity_1.VccConversationSnapshotEntity)
            .set({ leaseOwner: owner, leaseUntil: now + leaseMs })
            .where('conversation_id = :conversationId', { conversationId })
            .andWhere('(lease_owner IS NULL OR lease_owner = :owner OR lease_until <= :now)', { owner, now })
            .execute();
        return (result.affected ?? 0) > 0;
    }
    /** Pushes the lease's end forward; false when it is no longer this owner's. */
    async renewLease(conversationId, owner, now, leaseMs) {
        const result = await this.#repo
            .createQueryBuilder()
            .update(VccConversationSnapshotEntity_1.VccConversationSnapshotEntity)
            .set({ leaseUntil: now + leaseMs })
            .where('conversation_id = :conversationId', { conversationId })
            .andWhere('lease_owner = :owner', { owner })
            .execute();
        return (result.affected ?? 0) > 0;
    }
    /** Frees the lease if it is still this owner's (never throws on a missing row). */
    async release(conversationId, owner) {
        await this.#repo
            .createQueryBuilder()
            .update(VccConversationSnapshotEntity_1.VccConversationSnapshotEntity)
            .set({ leaseOwner: null, leaseUntil: null })
            .where('conversation_id = :conversationId', { conversationId })
            .andWhere('lease_owner = :owner', { owner })
            .execute();
    }
    /** Revision and `last_t` without the snapshot text. */
    async loadHeader(conversationId) {
        const row = await this.#repo.findOne({ where: { conversationId }, select: { conversationId: true, revision: true, lastT: true } });
        return row === null ? null : { revision: row.revision, lastT: row.lastT };
    }
    /** The whole row, or null. */
    async loadFull(conversationId) {
        return this.#repo.findOne({ where: { conversationId } });
    }
    /**
     * Writes the new snapshot, `last_t` and `wake_at`, bumps `revision` and frees the lease, in one statement conditioned on
     * this owner still holding the lease and on the revision it read: a worker that lost its lease writes nothing (false).
     */
    async saveAndRelease(conversationId, owner, expectedRevision, data) {
        const result = await this.#repo
            .createQueryBuilder()
            .update(VccConversationSnapshotEntity_1.VccConversationSnapshotEntity)
            .set({
            snapshot: data.snapshot,
            coreApi: data.coreApi,
            coreVersion: data.coreVersion,
            lastT: data.lastT,
            wakeAt: data.wakeAt,
            revision: () => 'revision + 1',
            updatedAt: data.now,
            leaseOwner: null,
            leaseUntil: null,
        })
            .where('conversation_id = :conversationId', { conversationId })
            .andWhere('lease_owner = :owner', { owner })
            .andWhere('revision = :expectedRevision', { expectedRevision })
            .execute();
        return (result.affected ?? 0) > 0;
    }
    /**
     * The scheduler's reservation (S4): conversations whose `wake_at` is due and that no live lease covers, each taken by a
     * conditional `UPDATE` (still due, still free). Of two schedulers selecting the same candidates, each one wins a
     * different subset, and a wake already handled (its `wake_at` moved) is not taken again.
     */
    async claimDue(owner, now, leaseMs, limit) {
        const candidates = await this.#repo
            .createQueryBuilder('c')
            .select(['c.conversationId', 'c.wakeAt'])
            .where('c.wakeAt IS NOT NULL')
            .andWhere('c.wakeAt <= :now', { now })
            .andWhere('(c.leaseOwner IS NULL OR c.leaseUntil <= :now)', { now })
            .orderBy('c.wakeAt', 'ASC')
            .limit(limit)
            .getMany();
        const claimed = [];
        for (const row of candidates) {
            if (row.wakeAt !== null && (await this.#claimOne(row.conversationId, row.wakeAt, owner, now, leaseMs))) {
                claimed.push({ conversationId: row.conversationId, wakeAt: row.wakeAt });
            }
        }
        return claimed;
    }
    async #claimOne(conversationId, wakeAt, owner, now, leaseMs) {
        const result = await this.#repo
            .createQueryBuilder()
            .update(VccConversationSnapshotEntity_1.VccConversationSnapshotEntity)
            .set({ leaseOwner: owner, leaseUntil: now + leaseMs })
            .where('conversation_id = :conversationId', { conversationId })
            .andWhere('wake_at = :wakeAt', { wakeAt })
            .andWhere('(lease_owner IS NULL OR lease_until <= :now)', { now })
            .execute();
        return (result.affected ?? 0) > 0;
    }
}
exports.ConversationStore = ConversationStore;
