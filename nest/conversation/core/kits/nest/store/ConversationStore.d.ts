/**
 * VXFramework — vx-conversation-core
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */
import type { DataSource } from 'typeorm';
import { VccConversationSnapshotEntity } from '../entities/VccConversationSnapshotEntity';
/** A conversation to create (revision 0, no lease, no wake). */
export interface NewConversation {
    conversationId: string;
    snapshot: string;
    coreApi: number;
    coreVersion: string;
    now: number;
}
/** What a save writes. `wakeAt: null` removes the wake (S4). */
export interface SaveData {
    snapshot: string;
    coreApi: number;
    coreVersion: string;
    lastT: number;
    wakeAt: number | null;
    now: number;
}
/** The small part of a row read before deciding whether a cached instance is still current. */
export interface ConversationHeader {
    revision: number;
    lastT: number;
}
/** A conversation whose wake is due and whose lease this worker just took. */
export interface DueWake {
    conversationId: string;
    wakeAt: number;
}
/**
 * Snapshot rows and their lease, through conditional `UPDATE … WHERE` statements only (QueryBuilder, never
 * find-then-save, never `SKIP LOCKED` nor an advisory lock): the same statements run on Postgres and SQLite, and the
 * single statement is the arbiter between workers (S1, S4, S7).
 */
export declare class ConversationStore {
    #private;
    constructor(dataSource: DataSource);
    /** Inserts the row; false when it already exists (a concurrent `open`). */
    insertIfAbsent(row: NewConversation): Promise<boolean>;
    /**
     * Takes the lease when it is free, expired, or already this owner's. One statement: of two workers, one gets `true`.
     * The lease is the fence of every later save of the cycle.
     */
    acquireLease(conversationId: string, owner: string, now: number, leaseMs: number): Promise<boolean>;
    /** Pushes the lease's end forward; false when it is no longer this owner's. */
    renewLease(conversationId: string, owner: string, now: number, leaseMs: number): Promise<boolean>;
    /** Frees the lease if it is still this owner's (never throws on a missing row). */
    release(conversationId: string, owner: string): Promise<void>;
    /** Revision and `last_t` without the snapshot text. */
    loadHeader(conversationId: string): Promise<ConversationHeader | null>;
    /** The whole row, or null. */
    loadFull(conversationId: string): Promise<VccConversationSnapshotEntity | null>;
    /**
     * Writes the new snapshot, `last_t` and `wake_at`, bumps `revision` and frees the lease, in one statement conditioned on
     * this owner still holding the lease and on the revision it read: a worker that lost its lease writes nothing (false).
     */
    saveAndRelease(conversationId: string, owner: string, expectedRevision: number, data: SaveData): Promise<boolean>;
    /**
     * The scheduler's reservation (S4): conversations whose `wake_at` is due and that no live lease covers, each taken by a
     * conditional `UPDATE` (still due, still free). Of two schedulers selecting the same candidates, each one wins a
     * different subset, and a wake already handled (its `wake_at` moved) is not taken again.
     */
    claimDue(owner: string, now: number, leaseMs: number, limit: number): Promise<DueWake[]>;
}
