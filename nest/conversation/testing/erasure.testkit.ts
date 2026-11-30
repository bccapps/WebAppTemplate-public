/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The registry, the erasure of an account and the retention of the module's index on a real database: the same cases on SQLite and on Postgres.

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import type { ModuleRef } from '@nestjs/core';
import { HealthContributorRegistry } from '../../common/services/HealthContributorRegistry';
import { ConversationStore, VccConversationSnapshotEntity, VccTicketEntity, type CoreConfig, type TicketOutcome } from '../core/kits/nest';
import { CONVERSATION_ENTITIES, CONVERSATION_ENTITIES_WITHOUT_TICKETS } from '../conversationEntities';
import { ConvCardHandleEntity } from '../entities/ConvCardHandleEntity';
import { ConvConversationAccountEntity } from '../entities/ConvConversationAccountEntity';
import { ConvConversationEntity } from '../entities/ConvConversationEntity';
import { ConvDeliveryEntity } from '../entities/ConvDeliveryEntity';
import { ConvUserChannelEntity } from '../entities/ConvUserChannelEntity';
import { ConversationAccountErasure } from '../host/ConversationAccountErasure';
import { ConversationAlarms } from '../host/ConversationAlarms';
import { ConversationErasure } from '../host/ConversationErasure';
import { ConversationHealthContributor } from '../host/ConversationHealthContributor';
import { ConversationIndexRetention } from '../host/ConversationIndexRetention';
import { ConversationRegistry, ConversationRegistryError, type AskEvent } from '../host/ConversationRegistry';
import { ConversationTicketMaintenance } from '../host/ConversationTicketMaintenance';
import { DEFAULT_PARTICIPANT_RULE } from '../tickets/ticketPorts';
import { fixedConfig, MemoryLog, openDatabase, type HarnessDatabase, type OpenDatabase } from './conversationHarness';

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const RUNTIME = { background: false, kitTickets: true, tickets: null, participants: DEFAULT_PARTICIPANT_RULE };

export function describeErasure(name: string, database: () => HarnessDatabase): void {
  describe(`ConversationRegistry, ConversationErasure and the idle retention on ${name}`, () => {
    let db: OpenDatabase;
    let log: MemoryLog;
    let active: Set<number>;
    let opened: string[];
    let registry: ConversationRegistry;
    let erasure: ConversationErasure;
    let retention: ConversationIndexRetention;
    let maintenance: ConversationTicketMaintenance;
    let alarms: ConversationAlarms;
    /** What the fake host received (`submit`), with the account links of user 7 as they stood at that moment. */
    let submitted: Array<{ id: string; events: Array<{ type: string; ticketId?: string; participantId?: string }>; linksOf7: number }>;
    /** The app's `participantErasure` hook (calls recorded, with the links of user 7 at that moment) and the failures to inject. */
    let hook: { calls: Array<[string, string, number]>; fail: boolean };
    let submitFails: boolean;

    const tickets = () => db.dataSource.getRepository(VccTicketEntity);
    const snapshots = () => db.dataSource.getRepository(VccConversationSnapshotEntity);
    const index = () => db.dataSource.getRepository(ConvConversationEntity);
    const links = () => db.dataSource.getRepository(ConvConversationAccountEntity);

    function build(runtime = RUNTIME): void {
      const host = {
        open: async (config: CoreConfig) => (opened.push(config.conversation.id), true),
        submit: async (id: string, events: Array<{ type: string; ticketId?: string; participantId?: string }>) => {
          if (submitFails) throw new Error('lease held elsewhere');
          submitted.push({ id, events, linksOf7: await links().countBy({ userId: 7 }) });
          return {};
        },
      };
      const moduleRef = { get: () => host } as unknown as ModuleRef;
      const directory = { isActive: async (id: number) => active.has(id), isAdmin: async () => false };
      const participantErasure = { onParticipantErased: async (conversationId: string, participantId: string) => { if (hook.fail) throw new Error('hook failed'); hook.calls.push([conversationId, participantId, await links().countBy({ userId: 7 })]); } };
      alarms = new ConversationAlarms();
      registry = new ConversationRegistry(index(), directory, log, moduleRef, runtime);
      erasure = new ConversationErasure(links(), runtime, log, moduleRef, participantErasure, alarms);
      retention = new ConversationIndexRetention(index(), links(), snapshots(), runtime.kitTickets ? tickets() : null, runtime);
      maintenance = new ConversationTicketMaintenance(
        runtime.kitTickets ? tickets() : null,
        snapshots(),
        db.dataSource.getRepository(ConvDeliveryEntity),
        db.dataSource.getRepository(ConvCardHandleEntity),
        retention,
        fixedConfig({ idleRetentionMs: 100 * DAY }),
        log,
        runtime,
        { runIfDue: async (_k: string, _ms: number, run: () => Promise<void>) => { await run(); return true; } } as never,
        { isWorker: () => true } as never,
        alarms,
        null,
      );
    }

    async function seedSnapshot(conversationId: string, extra: Partial<VccConversationSnapshotEntity> = {}): Promise<void> {
      await snapshots().insert({ conversationId, coreApi: 1, coreVersion: 'test', snapshot: '{"state":"secret summary"}', lastT: 1, wakeAt: null, leaseOwner: null, leaseUntil: null, revision: 1, updatedAt: NOW - 200 * DAY, ...extra });
    }

    async function seedTicket(conversationId: string, status = 'open', expiresAt = NOW + DAY, id = `${conversationId}-t`, recipients?: string[]): Promise<void> {
      const body = recipients === undefined ? '{"free":"text of the user"}' : JSON.stringify({ id, recipients, status });
      await tickets().insert({ conversationId, id, source: 'agenthub', correlationId: `${id}-c`, status, expiresAt, claimKind: null, claimUntil: null, dispatchState: status === 'open' ? 'none' : 'done', dispatchAttempts: 0, dispatchNextAt: null, body });
    }

    /** A registered conversation with its snapshot (and a ticket when asked), for these accounts. */
    async function conversation(conversationId: string, userIds: number[], withTicket = true, extra: Partial<VccConversationSnapshotEntity> = {}): Promise<void> {
      await registry.register({ conversationId, userIds }, NOW - 300 * DAY);
      await seedSnapshot(conversationId, extra);
      if (withTicket) await seedTicket(conversationId);
    }

    const counts = async () => ({ snapshots: await snapshots().count(), tickets: await tickets().count(), index: await index().count(), links: await links().count() });

    beforeEach(async () => {
      db = await openDatabase(database(), CONVERSATION_ENTITIES);
      log = new MemoryLog();
      active = new Set([7, 8, 9]);
      opened = [];
      submitted = [];
      hook = { calls: [], fail: false };
      submitFails = false;
      build();
    });
    afterEach(async () => {
      jest.restoreAllMocks();
      await db.close();
    });

    describe('ConversationRegistry', () => {
      it('indexes a conversation and its accounts, idempotently, without ever changing the first retention date', async () => {
        await registry.register({ conversationId: 'q:agenthub:1', userIds: [7, 8, 7], retainUntil: NOW + DAY }, NOW);
        await registry.register({ conversationId: 'q:agenthub:1', userIds: [8, 9], retainUntil: NOW + 5 * DAY }, NOW + 1);
        expect(await registry.accountsOf('q:agenthub:1')).toEqual([7, 8, 9]);
        expect(await index().findOneByOrFail({ conversationId: 'q:agenthub:1' })).toMatchObject({ retainUntil: NOW + DAY, createdAt: NOW });
        expect(await links().count()).toBe(3);
      });

      it('refuses an inactive account (erased, closed, unknown) and writes NOTHING, not even the accounts before it', async () => {
        await expect(registry.register({ conversationId: 'q:agenthub:2', userIds: [7, 99] })).rejects.toMatchObject({ name: 'ConversationRegistryError', code: 'ACCOUNT_INACTIVE' });
        expect(await counts()).toEqual({ snapshots: 0, tickets: 0, index: 0, links: 0 });
        expect(log.of('conversation.registry')).toMatchObject([{ outcome: 'info', fields: { code: 'ACCOUNT_INACTIVE' } }]);
      });

      it('refuses an invalid key or accounts, and a directory that throws counts as inactive', async () => {
        for (const conversationId of ['', 'x'.repeat(257)]) await expect(registry.register({ conversationId, userIds: [7] })).rejects.toMatchObject({ code: 'INVALID_CONVERSATION' });
        for (const userIds of [[0], [-1], [1.5], Array.from({ length: 101 }, (_, at) => at + 1)]) await expect(registry.register({ conversationId: 'q:ok', userIds })).rejects.toMatchObject({ code: 'INVALID_ACCOUNTS' });
        const failing = new ConversationRegistry(index(), { isActive: async () => { throw new Error('boom'); }, isAdmin: async () => false }, log, {} as ModuleRef, RUNTIME);
        await expect(failing.register({ conversationId: 'q:ok', userIds: [7] })).rejects.toBeInstanceOf(ConversationRegistryError);
        expect(await index().count()).toBe(0);
      });

      it('open() registers BEFORE the core opens the conversation (an unregistered conversation never exists in the kit)', async () => {
        const config = { conversation: { id: 'q:agenthub:3', kind: 'ticket', participants: [], policy: {} } } as unknown as CoreConfig;
        const host = { open: async () => { expect(await links().count()).toBe(1); opened.push('opened'); return true; } };
        const withOrder = new ConversationRegistry(index(), { isActive: async () => true, isAdmin: async () => false }, log, { get: () => host } as unknown as ModuleRef, RUNTIME);
        expect(await withOrder.open(config, { userIds: [7] })).toBe(true);
        expect(opened).toEqual(['opened']);
        await expect(registry.open(config, { userIds: [99] })).rejects.toBeInstanceOf(ConversationRegistryError);
        expect(opened).toEqual(['opened']);
      });
    });

    describe('ConversationErasure', () => {
      it('deletes every snapshot, ticket body and index row of the conversations only that account involves, and nothing of anyone else', async () => {
        await conversation('q:a:1', [7]);
        await conversation('q:a:2', [7]);
        await conversation('msg:7', [7], false);
        await conversation('q:b:1', [8]);
        expect(await erasure.eraseAccount(7)).toEqual({ conversations: 3, tickets: 2, shared: 0, links: 3, revoked: 0 });
        expect(await counts()).toEqual({ snapshots: 1, tickets: 1, index: 1, links: 1 });
        expect((await snapshots().find()).map((row) => row.conversationId)).toEqual(['q:b:1']);
        expect(log.of('conversation.erasure')).toMatchObject([{ outcome: 'ok', fields: { conversations: 3, tickets: 2, shared: 0, links: 3, revoked: 0 } }]);
      });

      it('keeps a conversation shared with another account for that account (only the erased account\'s link goes), and deletes it with the LAST account', async () => {
        await conversation('msg:shared', [7, 8]);
        expect(await erasure.eraseAccount(7)).toEqual({ conversations: 0, tickets: 0, shared: 1, links: 1, revoked: 0 });
        expect(await counts()).toEqual({ snapshots: 1, tickets: 1, index: 1, links: 1 });
        expect(await registry.accountsOf('msg:shared')).toEqual([8]);
        expect(await erasure.eraseAccount(8)).toMatchObject({ conversations: 1, tickets: 1 });
        expect(await counts()).toEqual({ snapshots: 0, tickets: 0, index: 0, links: 0 });
      });

      it('is idempotent and finds nothing for an account that is in no conversation', async () => {
        await conversation('q:a:1', [7]);
        await erasure.eraseAccount(7);
        expect(await erasure.eraseAccount(7)).toEqual({ conversations: 0, tickets: 0, shared: 0, links: 0, revoked: 0 });
        expect(await erasure.eraseAccount(42)).toEqual({ conversations: 0, tickets: 0, shared: 0, links: 0, revoked: 0 });
      });

      it('drains more conversations than one page holds', async () => {
        for (let at = 0; at < 230; at += 1) await registry.register({ conversationId: `q:bulk:${String(at).padStart(3, '0')}`, userIds: [7] }, NOW);
        for (let at = 0; at < 230; at += 50) {
          await snapshots().insert(Array.from({ length: Math.min(50, 230 - at) }, (_, k) => ({ conversationId: `q:bulk:${String(at + k).padStart(3, '0')}`, coreApi: 1, coreVersion: 't', snapshot: '{}', lastT: 1, wakeAt: null, leaseOwner: null, leaseUntil: null, revision: 1, updatedAt: NOW })));
        }
        expect(await erasure.eraseAccount(7)).toMatchObject({ conversations: 230, links: 230 });
        expect(await counts()).toEqual({ snapshots: 0, tickets: 0, index: 0, links: 0 });
      });

      it('an account registered BEFORE the gate keeps the conversation for that account (the gate sees it): only the erased account\'s link goes', async () => {
        await conversation('q:race:1', [7]);
        const internals = erasure as unknown as { holdsAlone(manager: unknown, userId: number, id: string): Promise<boolean> };
        const original = internals.holdsAlone.bind(erasure);
        jest.spyOn(internals, 'holdsAlone').mockImplementationOnce(async (manager, userId, id) => {
          await registry.register({ conversationId: 'q:race:1', userIds: [8] });
          return original(manager, userId, id);
        });
        expect(await erasure.eraseAccount(7)).toMatchObject({ conversations: 0, links: 1 });
        expect(await counts()).toEqual({ snapshots: 1, tickets: 1, index: 1, links: 1 });
      });

      it('in a transaction that rolls back, nothing is erased', async () => {
        await conversation('q:a:1', [7]);
        await expect(db.dataSource.transaction(async (manager) => { await erasure.eraseAccount(7, manager); throw new Error('rollback'); })).rejects.toThrow('rollback');
        expect(await counts()).toEqual({ snapshots: 1, tickets: 1, index: 1, links: 1 });
      });

      it('a failure is traced as a violation and rethrown (the participant of `user` then logs it)', async () => {
        const failing = new ConversationErasure({ manager: { getRepository: () => { throw new Error('db down'); } } } as never, RUNTIME, log, {} as ModuleRef, null, alarms);
        await expect(failing.eraseAccount(7)).rejects.toThrow('db down');
        expect(log.of('conversation.erasure')).toMatchObject([{ outcome: 'violation', fields: { code: 'ERASURE_FAILED' } }]);
      });

      it('a holder of the writer lease whose conversation was erased writes nothing back (the conditional save finds no row)', async () => {
        const store = new ConversationStore(db.dataSource);
        await registry.register({ conversationId: 'q:lease:1', userIds: [7] });
        await store.insertIfAbsent({ conversationId: 'q:lease:1', snapshot: '{"state":"s"}', coreApi: 1, coreVersion: 'test', now: NOW });
        expect(await store.acquireLease('q:lease:1', 'worker-1', NOW, 30_000)).toBe(true);
        await erasure.eraseAccount(7);
        const saved = await store.saveAndRelease('q:lease:1', 'worker-1', 0, { snapshot: '{"state":"resurrected"}', coreApi: 1, coreVersion: 'test', lastT: 2, wakeAt: null, now: NOW + 1 });
        expect(saved).toBe(false);
        expect(await snapshots().count()).toBe(0);
      });

      it('with an app ticket store (no vcc_ticket) the snapshots and the index go, no ticket table is touched', async () => {
        await db.close();
        db = await openDatabase(database(), CONVERSATION_ENTITIES_WITHOUT_TICKETS);
        build({ ...RUNTIME, kitTickets: false });
        await registry.register({ conversationId: 'q:own:1', userIds: [7] });
        await seedSnapshot('q:own:1');
        expect(await erasure.eraseAccount(7)).toEqual({ conversations: 1, tickets: 0, shared: 0, links: 1, revoked: 0 });
        expect(await snapshots().count()).toBe(0);
      });
    });

    describe('the participant of the account erasure of `user`', () => {
      const participant = () => new ConversationAccountErasure(db.dataSource.getRepository(ConvDeliveryEntity), db.dataSource.getRepository(ConvCardHandleEntity), erasure, db.dataSource.getRepository(ConvUserChannelEntity));

      it('onAccountErased erases the conversations (the blocker is closed), sweepAccountData catches what was registered since, with counts only', async () => {
        await conversation('q:a:1', [7]);
        await participant().onAccountErased(7);
        expect(await counts()).toEqual({ snapshots: 0, tickets: 0, index: 0, links: 0 });
        await conversation('q:late:1', [7]);
        expect(await participant().sweepAccountData(7)).toEqual({ conv_conversation: 1, vcc_ticket: 1, conv_conversation_account: 1 });
        expect(await counts()).toEqual({ snapshots: 0, tickets: 0, index: 0, links: 0 });
      });

      it('purgeAccountRows erases inside the purge transaction (and the rule is only the safety net)', async () => {
        await conversation('q:a:1', [7]);
        await conversation('q:b:1', [8]);
        const result = await db.dataSource.transaction((manager) => participant().purgeAccountRows(7, manager));
        expect(result).toEqual({ conv_conversation: 1, vcc_ticket: 1, conv_conversation_account: 1 });
        expect(await counts()).toEqual({ snapshots: 1, tickets: 1, index: 1, links: 1 });
      });
    });

    describe('retention of conversations with no ticket, and of the index', () => {
      it('purges an idle registered conversation with no ticket (idle past the configured time) with its snapshot and links, and keeps a recent one', async () => {
        await registry.register({ conversationId: 'msg:old', userIds: [7] }, NOW - 300 * DAY);
        await seedSnapshot('msg:old', { updatedAt: NOW - 200 * DAY });
        await registry.register({ conversationId: 'msg:recent', userIds: [7] }, NOW - 300 * DAY);
        await seedSnapshot('msg:recent', { updatedAt: NOW - 10 * DAY });
        expect(await maintenance.purge(NOW)).toMatchObject({ idle: 1, conversations: 0 });
        expect((await snapshots().find()).map((row) => row.conversationId)).toEqual(['msg:recent']);
        expect(await registry.accountsOf('msg:old')).toEqual([]);
        expect(await index().countBy({ conversationId: 'msg:old' })).toBe(0);
      });

      it('a hard date (retain_until) passed purges a conversation whatever its activity; a hard date to come keeps it even when idle; neither rule touches one with a ticket', async () => {
        await registry.register({ conversationId: 'msg:hard-past', userIds: [7], retainUntil: NOW - 1 }, NOW - 1000);
        await seedSnapshot('msg:hard-past', { updatedAt: NOW });
        await registry.register({ conversationId: 'msg:hard-future', userIds: [7], retainUntil: NOW + DAY }, NOW - 300 * DAY);
        await seedSnapshot('msg:hard-future', { updatedAt: NOW - 250 * DAY });
        await conversation('q:ticketed', [7], true, { updatedAt: NOW - 250 * DAY });
        await index().update({ conversationId: 'q:ticketed' }, { retainUntil: NOW - 1 });
        expect(await maintenance.purge(NOW)).toMatchObject({ idle: 1 });
        expect((await snapshots().find()).map((row) => row.conversationId).sort()).toEqual(['msg:hard-future', 'q:ticketed']);
      });

      it('never purges a conversation that is awake (wake_at) or leased, nor one registered but not opened yet (no snapshot, recent)', async () => {
        await registry.register({ conversationId: 'msg:awake', userIds: [7] }, NOW - 300 * DAY);
        await seedSnapshot('msg:awake', { wakeAt: NOW + DAY });
        await registry.register({ conversationId: 'msg:leased', userIds: [7] }, NOW - 300 * DAY);
        await seedSnapshot('msg:leased', { leaseOwner: 'w1', leaseUntil: NOW + 1000 });
        await registry.register({ conversationId: 'msg:new', userIds: [7] }, NOW - DAY);
        expect(await maintenance.purge(NOW)).toMatchObject({ idle: 0 });
        expect(await index().count()).toBe(3);
        // Registered long ago and never opened: its index rows go (nothing else exists).
        await registry.register({ conversationId: 'msg:never-opened', userIds: [8] }, NOW - 300 * DAY);
        expect(await maintenance.purge(NOW)).toMatchObject({ idle: 1 });
        expect(await index().countBy({ conversationId: 'msg:never-opened' })).toBe(0);
      });

      it('the idle purge is a conditional delete: a snapshot written since the read (revision moved) stays', async () => {
        await registry.register({ conversationId: 'msg:race', userIds: [7] }, NOW - 300 * DAY);
        await seedSnapshot('msg:race');
        const purgeOne = (retention as unknown as { purgeOne(t: unknown, id: string, cut: unknown): Promise<boolean> }).purgeOne.bind(retention);
        const spy = jest.spyOn(snapshots(), 'findOne').mockImplementationOnce(async () => { const row = await snapshots().findOneByOrFail({ conversationId: 'msg:race' }); await snapshots().update({ conversationId: 'msg:race' }, { revision: row.revision + 1 }); return row; });
        expect(await purgeOne(tickets(), 'msg:race', { now: NOW, ticketCutoff: 0, idleCutoff: NOW, capCutoff: 0 })).toBe(false);
        spy.mockRestore();
        expect(await snapshots().countBy({ conversationId: 'msg:race' })).toBe(1);
      });

      it('a closed ticketed conversation takes its index rows with it', async () => {
        // Registered yesterday: the idle rule cannot be what removes the index rows, only the purge of the closed conversation itself.
        await registry.register({ conversationId: 'q:done:1', userIds: [7] }, NOW - DAY);
        await seedSnapshot('q:done:1');
        await seedTicket('q:done:1', 'answered', NOW - 200 * DAY);
        expect(await maintenance.purge(NOW)).toMatchObject({ conversations: 1, tickets: 1, idle: 0 });
        expect(await counts()).toEqual({ snapshots: 0, tickets: 0, index: 0, links: 0 });
      });

      it('deletes an open ticket past the retention whose conversation has no snapshot (a write that landed after an erasure), and keeps one that can still be answered', async () => {
        await seedTicket('q:orphan:1', 'open', NOW - 200 * DAY);
        await seedTicket('q:orphan:2', 'open', NOW + DAY);
        await conversation('q:alive', [7], false);
        await seedTicket('q:alive', 'open', NOW - 200 * DAY);
        expect(await maintenance.purge(NOW)).toMatchObject({ orphanTickets: 1 });
        expect((await tickets().find()).map((row) => row.conversationId).sort()).toEqual(['q:alive', 'q:orphan:2']);
      });

      it('reports the snapshots no registration covers (a violation, never a deletion), and nothing when all are registered', async () => {
        await seedSnapshot('msg:wild');
        expect(await maintenance.purge(NOW)).toMatchObject({ unindexed: 1 });
        expect(log.of('conversation.unindexed')).toMatchObject([{ outcome: 'violation', fields: { count: 1 } }]);
        expect(await snapshots().count()).toBe(1);
        log.records.length = 0;
        await registry.register({ conversationId: 'msg:wild', userIds: [7] });
        expect(await maintenance.purge(NOW)).toMatchObject({ unindexed: 0 });
        expect(log.of('conversation.unindexed')).toMatchObject([{ outcome: 'ok', fields: { count: 0 } }]);
      });

      it('with an app ticket store the idle purge is skipped (it cannot know a conversation has no ticket)', async () => {
        await db.close();
        db = await openDatabase(database(), CONVERSATION_ENTITIES_WITHOUT_TICKETS);
        build({ ...RUNTIME, kitTickets: false });
        await registry.register({ conversationId: 'msg:own', userIds: [7] }, NOW - 300 * DAY);
        await seedSnapshot('msg:own');
        expect(await maintenance.purge(NOW)).toMatchObject({ idle: 0, orphanTickets: 0 });
        expect(await snapshots().count()).toBe(1);
      });
    });
    describe('erasure is atomic per conversation and runs to the end', () => {
      it('a register arriving AFTER the gate never leaves a half-deleted conversation: the gate and the deletes are one transaction, the whole conversation goes', async () => {
        await conversation('q:race:2', [7]);
        const internals = erasure as unknown as { holdsAlone(manager: unknown, userId: number, id: string): Promise<boolean> };
        const original = internals.holdsAlone.bind(erasure);
        let late: Promise<void> | undefined;
        jest.spyOn(internals, 'holdsAlone').mockImplementationOnce(async (manager, userId, id) => {
          const alone = await original(manager, userId, id);
          // Not awaited: on Postgres the register waits for this transaction to end (it re-inserts the index row the gate just deleted).
          late = registry.register({ conversationId: id, userIds: [8] });
          await new Promise((resolve) => setTimeout(resolve, 25));
          return alone;
        });
        expect(await erasure.eraseAccount(7)).toMatchObject({ conversations: 1, tickets: 1 });
        await late;
        expect(await snapshots().count()).toBe(0);
        expect(await tickets().count()).toBe(0);
      });

      it('runs until no link is left, whatever the page size (no cap of pages): 7 conversations through pages of 2', async () => {
        erasure.limits = { page: 2 };
        for (let at = 0; at < 7; at += 1) await conversation(`q:many:${at}`, [7], false);
        expect(await erasure.eraseAccount(7)).toMatchObject({ conversations: 7, links: 7 });
        expect(await counts()).toEqual({ snapshots: 0, tickets: 0, index: 0, links: 0 });
        expect(log.of('conversation.erasure')).toMatchObject([{ outcome: 'ok' }]);
      });

      it('reports what it could not erase as ERASURE_INCOMPLETE (a violation, a warning, a degraded state), never a silent stop, and clears it once a later run completes', async () => {
        await conversation('q:stuck:1', [7], false);
        const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        const stuck = jest.spyOn(erasure as unknown as { eraseConversation(): Promise<void> }, 'eraseConversation').mockResolvedValue(undefined);
        expect(await erasure.eraseAccount(7)).toMatchObject({ links: 0 });
        expect(log.of('conversation.erasure')).toMatchObject([{ outcome: 'violation', fields: { code: 'ERASURE_INCOMPLETE', remaining: 1 } }]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('ERASURE_INCOMPLETE'));
        expect(alarms.counts().erasureFailures).toBe(1);
        stuck.mockRestore();
        await erasure.eraseAccount(7);
        expect(alarms.counts().erasureFailures).toBe(0);
        expect(await counts()).toEqual({ snapshots: 0, tickets: 0, index: 0, links: 0 });
      });

      it('a failed erasure is a warning in the log (no id) and a degraded health state until a later run succeeds', async () => {
        await conversation('q:fail:1', [7], false);
        const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        const failing = new ConversationErasure({ manager: { getRepository: () => { throw new Error('db down'); } } } as never, RUNTIME, log, {} as ModuleRef, null, alarms);
        await expect(failing.eraseAccount(7)).rejects.toThrow('db down');
        expect(warn).toHaveBeenCalledWith('an account erasure failed (ERASURE_FAILED)');
        expect(JSON.stringify(warn.mock.calls)).not.toMatch(/\b7\b/);
        const health = new ConversationHealthContributor({ coreVersions: () => ({ core: 'c', coreApi: 1, schema: 's' }) } as never, new HealthContributorRegistry(), alarms);
        expect(health.check()).toMatchObject({ status: 'degraded', erasureFailures: 1 });
        await erasure.eraseAccount(7);
        expect(health.check()).toMatchObject({ status: 'ok' });
      });
    });

    describe('a person erased from a SHARED conversation', () => {
      /** A conversation shared by 7 and 8 with tickets: both, 7 alone, 8 alone, and a closed one naming both. */
      async function sharedWithTickets(): Promise<void> {
        await registry.register({ conversationId: 'msg:s', userIds: [7, 8] }, NOW - DAY);
        await seedSnapshot('msg:s', { updatedAt: NOW });
        await seedTicket('msg:s', 'open', NOW + DAY, 'both', ['u:7', 'u:8']);
        await seedTicket('msg:s', 'open', NOW + DAY, 'seven', ['u:7']);
        await seedTicket('msg:s', 'open', NOW + DAY, 'eight', ['u:8']);
        await seedTicket('msg:s', 'answered', NOW - DAY, 'closed', ['u:7', 'u:8']);
      }

      it('is revoked from every OPEN ticket that names them (the core\'s revoke event, one cycle), then the app\'s hook runs, and only THEN does the link go', async () => {
        await sharedWithTickets();
        expect(await erasure.eraseAccount(7)).toMatchObject({ shared: 1, revoked: 2, conversations: 0, links: 1 });
        expect(submitted).toHaveLength(1);
        expect(submitted[0].id).toBe('msg:s');
        expect(submitted[0].events.map((event) => [event.type, event.ticketId, event.participantId]).sort()).toEqual([['revoke', 'both', 'u:7'], ['revoke', 'seven', 'u:7']]);
        expect(submitted[0].linksOf7).toBe(1);
        expect(hook.calls).toEqual([['msg:s', 'u:7', 1]]);
        expect(await registry.accountsOf('msg:s')).toEqual([8]);
        expect(await snapshots().count()).toBe(1);
      });

      it('a hook or a core that fails leaves the link in place (the erasure is traced as failed and a later run finishes it); a second run revokes nothing twice', async () => {
        await sharedWithTickets();
        hook.fail = true;
        await expect(erasure.eraseAccount(7)).rejects.toThrow('hook failed');
        expect(await links().countBy({ userId: 7 })).toBe(1);
        expect(log.of('conversation.erasure')).toMatchObject([{ outcome: 'violation', fields: { code: 'ERASURE_FAILED' } }]);
        hook.fail = false;
        submitFails = true;
        await expect(erasure.eraseAccount(7)).rejects.toThrow('lease held elsewhere');
        expect(await links().countBy({ userId: 7 })).toBe(1);
        submitFails = false;
        expect(await erasure.eraseAccount(7)).toMatchObject({ shared: 1, links: 1 });
        expect(await links().countBy({ userId: 7 })).toBe(0);
        expect(hook.calls).toHaveLength(1);
      });

      it('with an app ticket store the module cannot read the tickets: nothing is revoked, the hook still runs', async () => {
        await db.close();
        db = await openDatabase(database(), CONVERSATION_ENTITIES_WITHOUT_TICKETS);
        build({ ...RUNTIME, kitTickets: false });
        await registry.register({ conversationId: 'msg:own', userIds: [7, 8] });
        await seedSnapshot('msg:own');
        expect(await erasure.eraseAccount(7)).toMatchObject({ shared: 1, revoked: 0 });
        expect(submitted).toEqual([]);
        expect(hook.calls).toEqual([['msg:own', 'u:7', 1]]);
      });

      it('the last account to leave deletes the conversation even when the other account\'s erasure saw it as shared meanwhile', async () => {
        await sharedWithTickets();
        // 8 leaves first (shared with 7), then 7: the conversation is deleted with the last account.
        await erasure.eraseAccount(8);
        expect(await snapshots().count()).toBe(1);
        expect(await erasure.eraseAccount(7)).toMatchObject({ conversations: 1 });
        expect(await counts()).toEqual({ snapshots: 0, tickets: 0, index: 0, links: 0 });
      });
    });

    describe('a QUESTION\'s conversation deleted whole hands what it owed to the handlers\' onQuestionErased', () => {
      /** The kit's handlers class of the app: records what the erasure hands over, with the conversation's ticket rows left at that moment (none: after the deletion). */
      class HookedHandlers {
        static calls: Array<[string, TicketOutcome[], number]> = [];
        static fail = false;
        async onQuestionErased(conversationId: string, outcomes: readonly TicketOutcome[]): Promise<void> {
          if (HookedHandlers.fail) throw new Error('handler down');
          HookedHandlers.calls.push([conversationId, [...outcomes], await tickets().countBy({ conversationId })]);
        }
      }
      const host = { submit: async () => ({}) };
      /** A handlers class without the hook (AgentHub's today): nothing is read for it, nothing is resolved. */
      class PlainHandlers {
        async dispatchOutcome(): Promise<boolean> {
          return true;
        }
      }
      const question = { kind: 'test.approval', source: 'app', correlationId: 'c-1' };
      const answer = { actionId: 'approve', via: 'inapp', answeredBy: 'u:7', at: NOW - 5 };
      const body = (status: string, dispatch: string, extra: Record<string, unknown> = {}) => JSON.stringify({ id: 'q', question, recipients: ['u:7'], status, expiresAt: NOW + DAY, dispatch: { state: dispatch, attempts: 1 }, ...extra });

      async function questionOf(conversationId: string, ticketBody: string, userIds = [7]): Promise<void> {
        await registry.register({ conversationId, userIds }, NOW - DAY);
        await seedSnapshot(conversationId, { updatedAt: NOW });
        await tickets().insert({ conversationId, id: 'q', source: 'app', correlationId: 'c-1', status: 'open', expiresAt: NOW + DAY, claimKind: null, claimUntil: null, dispatchState: 'none', dispatchAttempts: 0, dispatchNextAt: null, body: ticketBody });
      }

      function hooked(handlersClass: Function, resolved: (token: unknown) => unknown): ConversationErasure {
        const moduleRef = { get: resolved } as unknown as ModuleRef;
        return new ConversationErasure(links(), RUNTIME, log, moduleRef, null, alarms, handlersClass as never);
      }

      beforeEach(() => {
        HookedHandlers.calls = [];
        HookedHandlers.fail = false;
      });

      it('an OPEN question of the erased account alone: a cancelled outcome, handed AFTER the deletion; a closed one not handed over yet: its outcome', async () => {
        const instance = new HookedHandlers();
        const withHook = hooked(HookedHandlers, (token) => (token === HookedHandlers ? instance : host));
        await questionOf('q:app:open-1', body('open', 'none'));
        await questionOf('q:app:pending-1', body('answered', 'pending', { answer }));
        await questionOf('q:app:done-1', body('answered', 'done', { answer }));
        expect(await withHook.eraseAccount(7)).toMatchObject({ conversations: 3, tickets: 3 });
        const byId = new Map(HookedHandlers.calls.map(([id, outcomes, ticketsLeft]) => [id, { outcomes, ticketsLeft }]));
        expect([...byId.keys()].sort()).toEqual(['q:app:open-1', 'q:app:pending-1']);
        // Handed once the conversation was gone (no ticket row left), never from inside its transaction.
        expect(byId.get('q:app:open-1')).toEqual({ outcomes: [{ ticketId: 'q', ...question, closure: 'cancelled', at: expect.any(Number) }], ticketsLeft: 0 });
        expect(byId.get('q:app:pending-1')).toEqual({ outcomes: [{ ticketId: 'q', ...question, closure: 'answered', answer, at: answer.at }], ticketsLeft: 0 });
        expect(log.of('conversation.erasure.question')).toEqual([expect.objectContaining({ outcome: 'ok', fields: { outcomes: 1 } }), expect.objectContaining({ outcome: 'ok', fields: { outcomes: 1 } })]);
        await withHook.eraseAccount(7);
        expect(HookedHandlers.calls).toHaveLength(2);
      });

      it('never for a conversation that is no question, one kept for another account, or a handlers class without the hook (nothing resolved)', async () => {
        const instance = new HookedHandlers();
        await questionOf('msg:open-1', body('open', 'none'));
        await questionOf('q:app:shared-1', body('open', 'none'), [7, 8]);
        await hooked(HookedHandlers, (token) => (token === HookedHandlers ? instance : host)).eraseAccount(7);
        expect(HookedHandlers.calls).toEqual([]);
        await questionOf('q:app:plain-1', body('open', 'none'));
        const plain = hooked(PlainHandlers, (token) => {
          if (token === PlainHandlers) throw new Error('never resolved for a class without the hook');
          return host;
        });
        expect(await plain.eraseAccount(7)).toMatchObject({ conversations: 1 });
        expect(log.of('conversation.erasure.question')).toEqual([]);
      });

      it('a hook that throws is a violation and a warning, never a stop: the erasure is done and traced ok', async () => {
        const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        HookedHandlers.fail = true;
        await questionOf('q:app:fail-1', body('open', 'none'));
        expect(await hooked(HookedHandlers, (token) => (token === HookedHandlers ? new HookedHandlers() : host)).eraseAccount(7)).toMatchObject({ conversations: 1 });
        expect(log.of('conversation.erasure.question')).toEqual([expect.objectContaining({ outcome: 'violation', fields: { code: 'QUESTION_HANDOVER_FAILED', outcomes: 1 } })]);
        expect(log.of('conversation.erasure').at(-1)?.outcome).toBe('ok');
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('QUESTION_HANDOVER_FAILED'));
        expect(await counts()).toEqual({ snapshots: 0, tickets: 0, index: 0, links: 0 });
      });
    });

    describe('the hard cap and the reopen guard of the retention', () => {
      it('the HARD cap deletes a registered conversation with no ticket that long after its registration however active it is, or at its own date when that is earlier, and spares a conversation with a ticket', async () => {
        const active = { updatedAt: NOW };
        await registry.register({ conversationId: 'msg:capped', userIds: [7] }, NOW - 800 * DAY);
        await seedSnapshot('msg:capped', active);
        await registry.register({ conversationId: 'msg:later-date', userIds: [7], retainUntil: NOW + 30 * DAY }, NOW - 800 * DAY);
        await seedSnapshot('msg:later-date', active);
        await registry.register({ conversationId: 'msg:own-date', userIds: [7], retainUntil: NOW - 1 }, NOW - 10 * DAY);
        await seedSnapshot('msg:own-date', active);
        await registry.register({ conversationId: 'msg:young', userIds: [7], retainUntil: NOW + 30 * DAY }, NOW - 700 * DAY);
        await seedSnapshot('msg:young', active);
        await registry.register({ conversationId: 'q:ticketed-old', userIds: [7] }, NOW - 900 * DAY);
        await seedSnapshot('q:ticketed-old', active);
        await seedTicket('q:ticketed-old');
        expect(await maintenance.purge(NOW)).toMatchObject({ idle: 3, conversations: 0 });
        expect((await snapshots().find()).map((row) => row.conversationId).sort()).toEqual(['msg:young', 'q:ticketed-old']);
        expect(await registry.accountsOf('msg:capped')).toEqual([]);
      });

      it('a conversation past a hard date is deleted even while awake (wake_at), never under a live lease; one not past it stays when awake', async () => {
        await registry.register({ conversationId: 'msg:awake-capped', userIds: [7] }, NOW - 800 * DAY);
        await seedSnapshot('msg:awake-capped', { wakeAt: NOW + DAY, updatedAt: NOW });
        await registry.register({ conversationId: 'msg:leased-capped', userIds: [7] }, NOW - 800 * DAY);
        await seedSnapshot('msg:leased-capped', { leaseOwner: 'w1', leaseUntil: NOW + 1000, updatedAt: NOW });
        await registry.register({ conversationId: 'msg:awake-young', userIds: [7] }, NOW - 100 * DAY);
        await seedSnapshot('msg:awake-young', { wakeAt: NOW + DAY, updatedAt: NOW - 200 * DAY });
        expect(await maintenance.purge(NOW)).toMatchObject({ idle: 1 });
        expect((await snapshots().find()).map((row) => row.conversationId).sort()).toEqual(['msg:awake-young', 'msg:leased-capped']);
      });

      it('deletes the tickets of a conversation that has neither a snapshot nor an index row once they expired more than one lease period ago, whatever their status (an in-flight write after an erasure)', async () => {
        const lease = 60_000;
        await seedTicket('q:gone:open', 'open', NOW - 2 * lease);
        await seedTicket('q:gone:answered', 'answered', NOW - 2 * lease);
        await seedTicket('q:gone:cancelled', 'cancelled', NOW - 2 * lease);
        await seedTicket('q:gone:fresh', 'answered', NOW - 10_000);
        await seedTicket('q:gone:future', 'open', NOW + DAY);
        await registry.register({ conversationId: 'q:indexed', userIds: [7] }, NOW - DAY);
        await seedTicket('q:indexed', 'open', NOW - 2 * lease);
        await seedSnapshot('q:alive', { updatedAt: NOW });
        await seedTicket('q:alive', 'open', NOW - 2 * lease);
        expect(await maintenance.purge(NOW)).toMatchObject({ orphanTickets: 3 });
        expect((await tickets().find()).map((row) => row.conversationId).sort()).toEqual(['q:alive', 'q:gone:fresh', 'q:gone:future', 'q:indexed']);
      });

      it('dropIndex keeps the index rows of a conversation reopened between the snapshot delete and the index delete (idle purge)', async () => {
        await registry.register({ conversationId: 'msg:reopen', userIds: [7] }, NOW - 800 * DAY);
        await seedSnapshot('msg:reopen', { updatedAt: NOW - 700 * DAY });
        const original = retention.dropIndex.bind(retention);
        jest.spyOn(retention, 'dropIndex').mockImplementationOnce(async (id) => {
          await seedSnapshot(id);
          await original(id);
        });
        await maintenance.purge(NOW);
        expect(await counts()).toEqual({ snapshots: 1, tickets: 0, index: 1, links: 1 });
      });

      it('dropIndex keeps the index rows of a closed ticketed conversation reopened between the two steps (ticket purge)', async () => {
        await registry.register({ conversationId: 'q:reopen', userIds: [7] }, NOW - DAY);
        await seedSnapshot('q:reopen');
        await seedTicket('q:reopen', 'answered', NOW - 200 * DAY);
        const original = retention.dropIndex.bind(retention);
        jest.spyOn(retention, 'dropIndex').mockImplementationOnce(async (id) => {
          await seedSnapshot(id);
          await original(id);
        });
        expect(await maintenance.purge(NOW)).toMatchObject({ conversations: 1, tickets: 1 });
        expect(await counts()).toEqual({ snapshots: 1, tickets: 0, index: 1, links: 1 });
      });

      it('dropIndex still removes the rows of a conversation with no snapshot, links included', async () => {
        await registry.register({ conversationId: 'msg:gone', userIds: [7, 8] });
        await retention.dropIndex('msg:gone');
        expect(await counts()).toEqual({ snapshots: 0, tickets: 0, index: 0, links: 0 });
      });
    });

    describe('the alarms of the purge are visible in production (log, health) and the registry asks through the accounts', () => {
      const health = () => new ConversationHealthContributor({ coreVersions: () => ({ core: 'c', coreApi: 1, schema: 's' }) } as never, new HealthContributorRegistry(), alarms);

      it('unindexed snapshots are a warning in the log (a count, never an id) and a degraded health state, cleared when none is left', async () => {
        const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        await seedSnapshot('msg:wild');
        await maintenance.purge(NOW);
        expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^1 conversation snapshot\(s\) are not registered/));
        expect(JSON.stringify(warn.mock.calls)).not.toContain('msg:wild');
        expect(health().check()).toMatchObject({ status: 'degraded', unindexed: 1 });
        await registry.register({ conversationId: 'msg:wild', userIds: [7] });
        await maintenance.purge(NOW);
        expect(health().check()).toMatchObject({ status: 'ok' });
      });

      it('ask() registers the accounts the recipients name BEFORE submitting the event, skips a participant that is no account, and an inactive account refuses the whole question', async () => {
        const event = { type: 'ask', t: NOW, ticketId: 't1', question: {}, recipients: ['u:7', 'u:8', 'agent:bot'], fallbackReplies: {} } as unknown as AskEvent;
        await registry.ask('q:ask:1', event);
        expect(await registry.accountsOf('q:ask:1')).toEqual([7, 8]);
        expect(submitted.map((entry) => [entry.id, entry.events[0].type, entry.linksOf7])).toEqual([['q:ask:1', 'ask', 1]]);
        active.delete(8);
        await expect(registry.ask('q:ask:2', event)).rejects.toMatchObject({ code: 'ACCOUNT_INACTIVE' });
        expect(submitted).toHaveLength(1);
        expect(await registry.accountsOf('q:ask:2')).toEqual([]);
      });

      it('flags the open-ticket recipients that are accounts but not registered for their conversation (a violation, a warning with a count, a degraded state), and nothing once registered', async () => {
        const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        await conversation('q:unreg', [7], false);
        await seedTicket('q:unreg', 'open', NOW + DAY, 'q-unreg-t', ['u:7', 'u:9', 'agent:bot']);
        await seedTicket('q:unreg', 'answered', NOW + DAY, 'closed-one', ['u:9']);
        expect(await maintenance.purge(NOW)).toMatchObject({ unregisteredRecipients: 1 });
        expect(log.of('conversation.recipients.unregistered')).toMatchObject([{ outcome: 'violation', fields: { count: 1 } }]);
        expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^1 open-ticket recipient\(s\) are not registered/));
        expect(health().check()).toMatchObject({ status: 'degraded', unregisteredRecipients: 1 });
        await registry.register({ conversationId: 'q:unreg', userIds: [9] });
        log.records.length = 0;
        expect(await maintenance.purge(NOW)).toMatchObject({ unregisteredRecipients: 0 });
        expect(log.of('conversation.recipients.unregistered')).toMatchObject([{ outcome: 'ok', fields: { count: 0 } }]);
        expect(health().check()).toMatchObject({ status: 'ok' });
      });
    });
  });
}
