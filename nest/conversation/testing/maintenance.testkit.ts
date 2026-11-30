/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The retention (`ConversationTicketMaintenance`) and the account erasure on a real database: the same cases on SQLite and on Postgres.

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { VccConversationSnapshotEntity, VccTicketEntity } from '../core/kits/nest';
import { ConvCardHandleEntity } from '../entities/ConvCardHandleEntity';
import { ConvConversationAccountEntity } from '../entities/ConvConversationAccountEntity';
import { ConvConversationEntity } from '../entities/ConvConversationEntity';
import { ConvDeliveryEntity } from '../entities/ConvDeliveryEntity';
import { ConvUserChannelEntity } from '../entities/ConvUserChannelEntity';
import { ConversationAccountErasure } from '../host/ConversationAccountErasure';
import { ConversationAlarms } from '../host/ConversationAlarms';
import { ConversationErasure } from '../host/ConversationErasure';
import { ConversationIndexRetention } from '../host/ConversationIndexRetention';
import { ConversationTicketMaintenance } from '../host/ConversationTicketMaintenance';
import type { ConversationLinkMaintenance } from '../links/ConversationLinkMaintenance';
import { DEFAULT_PARTICIPANT_RULE } from '../tickets/ticketPorts';
import { fixedConfig, MemoryLog, openDatabase, type HarnessDatabase, type OpenDatabase } from './conversationHarness';

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const runtime = (kitTickets: boolean) => ({ background: false, kitTickets, tickets: null, participants: DEFAULT_PARTICIPANT_RULE });

interface TicketSeed {
  conversationId: string;
  id?: string;
  status?: string;
  dispatchState?: string;
  expiresAt?: number;
}

export function describeMaintenance(name: string, database: () => HarnessDatabase): void {
  describe(`ConversationTicketMaintenance and ConversationAccountErasure on ${name}`, () => {
    let db: OpenDatabase;
    let log: MemoryLog;
    let maintenance: ConversationTicketMaintenance;

    const tickets = () => db.dataSource.getRepository(VccTicketEntity);
    const snapshots = () => db.dataSource.getRepository(VccConversationSnapshotEntity);
    const build = (withTickets = true, links: ConversationLinkMaintenance | null = null): ConversationTicketMaintenance =>
      new ConversationTicketMaintenance(
        withTickets ? tickets() : null,
        snapshots(),
        db.dataSource.getRepository(ConvDeliveryEntity),
        db.dataSource.getRepository(ConvCardHandleEntity),
        indexRetention(withTickets),
        fixedConfig(),
        log,
        runtime(withTickets),
        { runIfDue: async (_key: string, _ms: number, run: () => Promise<void>) => { await run(); return true; } } as never,
        { isWorker: () => true } as never,
        new ConversationAlarms(),
        links,
      );

    const indexRetention = (withTickets = true): ConversationIndexRetention =>
      new ConversationIndexRetention(
        db.dataSource.getRepository(ConvConversationEntity),
        db.dataSource.getRepository(ConvConversationAccountEntity),
        snapshots(),
        withTickets ? tickets() : null,
        runtime(withTickets),
      );

    const accountErasure = (withTickets = true): ConversationErasure =>
      new ConversationErasure(db.dataSource.getRepository(ConvConversationAccountEntity), runtime(withTickets), log, { get: () => ({ submit: async () => ({}) }) } as never, null, new ConversationAlarms());

    async function seedTicket(seed: TicketSeed): Promise<void> {
      await tickets().insert({
        conversationId: seed.conversationId,
        id: seed.id ?? `${seed.conversationId}-t`,
        source: 'agenthub',
        correlationId: seed.id ?? `${seed.conversationId}-c`,
        status: seed.status ?? 'answered',
        expiresAt: seed.expiresAt ?? NOW - 200 * DAY,
        claimKind: null,
        claimUntil: null,
        dispatchState: seed.dispatchState ?? 'done',
        dispatchAttempts: 1,
        dispatchNextAt: null,
        body: '{}',
      });
    }

    async function seedSnapshot(conversationId: string, extra: Partial<VccConversationSnapshotEntity> = {}): Promise<void> {
      await snapshots().insert({ conversationId, coreApi: 1, coreVersion: 'test', snapshot: '{}', lastT: 1, wakeAt: null, leaseOwner: null, leaseUntil: null, revision: 3, updatedAt: NOW - 200 * DAY, ...extra });
    }

    beforeEach(async () => {
      db = await openDatabase(database());
      log = new MemoryLog();
      maintenance = build();
    });
    afterEach(() => db.close());

    it('deletes a closed conversation (snapshot and every ticket) once all its tickets are closed, dispatched and past the retention', async () => {
      await seedSnapshot('q:a:1');
      await seedTicket({ conversationId: 'q:a:1' });
      await seedTicket({ conversationId: 'q:a:1', id: 'second', status: 'expired', dispatchState: 'failed' });
      expect(await maintenance.purge(NOW)).toEqual({ conversations: 1, tickets: 2, deliveries: 0, handles: 0, messageRefs: 0, linkCodes: 0, idle: 0, orphanTickets: 0, unindexed: 0, unregisteredRecipients: 0 });
      expect(await tickets().count()).toBe(0);
      expect(await snapshots().count()).toBe(0);
      expect(log.of('conversation.purge')).toMatchObject([{ outcome: 'ok', fields: { conversations: 1, tickets: 2 } }]);
    });

    describe('forget (the app deleted what the conversations were about)', () => {
      it('deletes every closed ticket whatever its age, the idle snapshot, its card handles and its index; idempotent; unknown ids ignored', async () => {
        await seedSnapshot('q:p:1');
        await seedTicket({ conversationId: 'q:p:1', expiresAt: NOW + DAY });
        await seedTicket({ conversationId: 'q:p:1', id: 'second', status: 'cancelled' });
        await db.dataSource.getRepository(ConvConversationEntity).insert({ conversationId: 'q:p:1', retainUntil: null, createdAt: 1 });
        await db.dataSource.getRepository(ConvConversationAccountEntity).insert({ conversationId: 'q:p:1', userId: 7, createdAt: 1 });
        await db.dataSource.getRepository(ConvCardHandleEntity).insert({ id: 'h1', handle: 'h1', conversationId: 'q:p:1', kind: 'question', cardRef: 't', partIndex: null, channel: 'test', instance: '', userId: 7, accountRef: 'a', chatRef: 'c', messageRefs: '[]', expiresAt: NOW + DAY, createdAt: 1 });
        await seedTicket({ conversationId: 'q:other' });
        expect(await maintenance.forget(['q:p:1', 'q:unknown', ''], NOW)).toEqual({ forgotten: 1, tickets: 2, open: 0 });
        expect(await tickets().find({ where: { conversationId: 'q:p:1' } })).toEqual([]);
        expect(await snapshots().count({ where: { conversationId: 'q:p:1' } })).toBe(0);
        expect(await db.dataSource.getRepository(ConvCardHandleEntity).count()).toBe(0);
        expect(await db.dataSource.getRepository(ConvConversationEntity).count()).toBe(0);
        expect(await db.dataSource.getRepository(ConvConversationAccountEntity).count()).toBe(0);
        // Another conversation is never touched.
        expect(await tickets().count({ where: { conversationId: 'q:other' } })).toBe(1);
        expect(await maintenance.forget(['q:p:1'], NOW)).toEqual({ forgotten: 0, tickets: 0, open: 0 });
        expect(log.of('conversation.forget')).toMatchObject([{ outcome: 'ok', fields: { forgotten: 1, tickets: 2, open: 0 } }, { outcome: 'ok' }]);
      });

      it('leaves a conversation whole while something in it is live (an open ticket, a dispatch pending, an awake or leased snapshot): counted open', async () => {
        await seedSnapshot('q:open');
        await seedTicket({ conversationId: 'q:open', id: 'old' });
        await seedTicket({ conversationId: 'q:open', id: 'live', status: 'open' });
        await seedSnapshot('q:pending');
        await seedTicket({ conversationId: 'q:pending', dispatchState: 'pending' });
        await seedSnapshot('q:wake', { wakeAt: NOW + DAY });
        await seedTicket({ conversationId: 'q:wake' });
        await seedSnapshot('q:lease', { leaseOwner: 'w1', leaseUntil: NOW + 1000 });
        await seedTicket({ conversationId: 'q:lease' });
        expect(await maintenance.forget(['q:open', 'q:pending', 'q:wake', 'q:lease'], NOW)).toEqual({ forgotten: 0, tickets: 0, open: 4 });
        expect(await tickets().count()).toBe(5);
        expect(await snapshots().count()).toBe(4);
        expect(log.of('conversation.forget')).toMatchObject([{ outcome: 'info', fields: { open: 4 } }]);
      });
    });

    it('keeps what is not closed: an open ticket, a dispatch pending, a ticket inside the retention, one live ticket among closed ones', async () => {
      await seedSnapshot('q:open');
      await seedTicket({ conversationId: 'q:open', status: 'open' });
      await seedSnapshot('q:pending');
      await seedTicket({ conversationId: 'q:pending', dispatchState: 'pending' });
      await seedSnapshot('q:recent');
      await seedTicket({ conversationId: 'q:recent', expiresAt: NOW - 10 * DAY });
      await seedSnapshot('q:mixed');
      await seedTicket({ conversationId: 'q:mixed', id: 'old' });
      await seedTicket({ conversationId: 'q:mixed', id: 'live', status: 'open' });
      expect(await maintenance.purge(NOW)).toMatchObject({ conversations: 0, tickets: 0 });
      expect(await tickets().count()).toBe(5);
      expect(await snapshots().count()).toBe(4);
    });

    it('leaves a conversation that is awake or leased, or written between the check and the delete (revision), and one with no ticket at all', async () => {
      await seedSnapshot('q:wake', { wakeAt: NOW + DAY });
      await seedTicket({ conversationId: 'q:wake' });
      await seedSnapshot('q:lease', { leaseOwner: 'w1', leaseUntil: NOW + 1000 });
      await seedTicket({ conversationId: 'q:lease' });
      await seedSnapshot('msg:no-ticket');
      expect(await maintenance.purge(NOW)).toMatchObject({ conversations: 0, tickets: 0 });
      // The conditional statement itself: a header read before another worker wrote (revision moved) deletes nothing.
      await seedSnapshot('q:race');
      await seedTicket({ conversationId: 'q:race' });
      const stale = (await snapshots().findOneByOrFail({ conversationId: 'q:race' }));
      await snapshots().update({ conversationId: 'q:race' }, { revision: stale.revision + 1 });
      const internals = maintenance as unknown as { deleteIdleSnapshot(header: VccConversationSnapshotEntity, now: number): Promise<boolean> };
      expect(await internals.deleteIdleSnapshot(stale, NOW)).toBe(false);
      expect(await snapshots().countBy({ conversationId: 'q:race' })).toBe(1);
      expect(await internals.deleteIdleSnapshot(await snapshots().findOneByOrFail({ conversationId: 'q:race' }), NOW)).toBe(true);
    });

    /** Bulk seed, in slices (a statement has a bound parameter limit on both engines). */
    async function seedMany(conversationIds: string[], ticket: Omit<TicketSeed, 'conversationId'> = {}): Promise<void> {
      for (let at = 0; at < conversationIds.length; at += 50) {
        const slice = conversationIds.slice(at, at + 50);
        await snapshots().insert(slice.map((conversationId) => ({ conversationId, coreApi: 1, coreVersion: 'test', snapshot: '{}', lastT: 1, wakeAt: null, leaseOwner: null, leaseUntil: null, revision: 3, updatedAt: NOW - 200 * DAY })));
        await tickets().insert(slice.map((conversationId) => ({
          conversationId, id: `${conversationId}-t`, source: 'agenthub', correlationId: `${conversationId}-c`, status: ticket.status ?? 'answered',
          expiresAt: ticket.expiresAt ?? NOW - 200 * DAY, claimKind: null, claimUntil: null, dispatchState: ticket.dispatchState ?? 'done', dispatchAttempts: 1, dispatchNextAt: null, body: '{}',
        })));
      }
    }
    const ids = (prefix: string, count: number): string[] => Array.from({ length: count }, (_, index) => `${prefix}${String(index).padStart(4, '0')}`);

    it('purges the purgeable conversations even when more than one batch of conversations is blocked by a live ticket (the candidate list skips them)', async () => {
      const blocked = ids('a-blocked-', 250);
      await seedMany(blocked);
      for (let at = 0; at < blocked.length; at += 50) {
        await tickets().insert(blocked.slice(at, at + 50).map((conversationId) => ({ conversationId, id: `${conversationId}-live`, source: 'agenthub', correlationId: `${conversationId}-lc`, status: 'open', expiresAt: NOW + DAY, claimKind: null, claimUntil: null, dispatchState: 'none', dispatchAttempts: 0, dispatchNextAt: null, body: '{}' })));
      }
      await seedMany(ids('z-purgeable-', 5));
      expect(await maintenance.purge(NOW)).toMatchObject({ conversations: 5, tickets: 5 });
      expect(await snapshots().count()).toBe(250);
      expect(await tickets().count()).toBe(500);
    });

    it('drains a backlog larger than one batch in a single run, in conversation order, up to the cap of batches per run', async () => {
      await seedMany(ids('c-', 450));
      expect(await maintenance.purge(NOW)).toMatchObject({ conversations: 450, tickets: 450 });
      expect(await snapshots().count()).toBe(0);
      await seedMany(ids('d-', 7));
      // The cap: 2 batches of 3 = 6 conversations this run, the rest the next run.
      expect(await maintenance.purge(NOW, { batch: 3, maxBatches: 2 })).toMatchObject({ conversations: 6 });
      expect(await snapshots().count()).toBe(1);
      expect(await maintenance.purge(NOW)).toMatchObject({ conversations: 1 });
    });

    it('does not let conversations that stay awake or leased use up the batches either', async () => {
      await seedMany(ids('a-awake-', 30));
      await snapshots().createQueryBuilder().update().set({ wakeAt: NOW + DAY }).execute();
      await seedMany(ids('z-idle-', 4));
      expect(await maintenance.purge(NOW, { batch: 5, maxBatches: 1 })).toMatchObject({ conversations: 4 });
    });

    it('removes the closed tickets of a conversation whose snapshot is already gone, and only those', async () => {
      await seedTicket({ conversationId: 'q:orphan' });
      await seedTicket({ conversationId: 'q:orphan-live', status: 'open', expiresAt: NOW + DAY });
      expect(await maintenance.purge(NOW)).toMatchObject({ conversations: 0, tickets: 1 });
      expect((await tickets().find()).map((ticket) => ticket.conversationId)).toEqual(['q:orphan-live']);
    });

    it('purges deliveries (delivered, or reserved with a lapsed lease) and expired card handles past their retention', async () => {
      const deliveries = db.dataSource.getRepository(ConvDeliveryEntity);
      const row = (id: string, state: 'reserved' | 'delivered', updatedAt: number, reservedUntil: number) => ({ id, channel: 'test', instance: '', recipient: 'u', deliveryKey: id, state, owner: 'o', reservedUntil, userId: null, sentRefs: '[]', createdAt: updatedAt, updatedAt });
      await deliveries.insert([
        row('old-delivered', 'delivered', NOW - 40 * DAY, 0),
        row('new-delivered', 'delivered', NOW - 1 * DAY, 0),
        row('old-lapsed', 'reserved', NOW - 40 * DAY, NOW - 39 * DAY),
        row('old-live', 'reserved', NOW - 40 * DAY, NOW + DAY),
      ]);
      const handle = (id: string, expiresAt: number) => ({ id, handle: id.slice(0, 12), conversationId: 'c', kind: 'question', cardRef: 't', partIndex: null, channel: 'test', instance: '', userId: null, accountRef: 'a', chatRef: 'c', messageRefs: '[]', expiresAt, createdAt: expiresAt });
      await db.dataSource.getRepository(ConvCardHandleEntity).insert([handle('expired-handle', NOW - 40 * DAY), handle('live-handle', NOW + DAY)]);
      expect(await maintenance.purge(NOW)).toEqual({ conversations: 0, tickets: 0, deliveries: 2, handles: 1, messageRefs: 0, linkCodes: 0, idle: 0, orphanTickets: 0, unindexed: 0, unregisteredRecipients: 0 });
      expect((await deliveries.find()).map((delivery) => delivery.id).sort()).toEqual(['new-delivered', 'old-live']);
    });

    it('with an app ticket store (no vcc_ticket repository) it purges deliveries and handles and leaves tickets and snapshots alone', async () => {
      await seedSnapshot('q:a:1');
      await seedTicket({ conversationId: 'q:a:1' });
      expect(await build(false).purge(NOW)).toEqual({ conversations: 0, tickets: 0, deliveries: 0, handles: 0, messageRefs: 0, linkCodes: 0, idle: 0, orphanTickets: 0, unindexed: 1, unregisteredRecipients: 0 });
      expect(await tickets().count()).toBe(1);
    });

    it('the purge runs the link tables\' retention (message references, link codes) with the same clock and reports its counts', async () => {
      const purgeLinks = jest.fn(async (_now?: number) => ({ messageRefs: 3, linkCodes: 2 }));
      const withLinks = build(true, { purge: purgeLinks } as unknown as ConversationLinkMaintenance);
      expect(await withLinks.purge(NOW)).toMatchObject({ conversations: 0, messageRefs: 3, linkCodes: 2 });
      expect(purgeLinks).toHaveBeenCalledWith(NOW);
      expect(log.of('conversation.purge')).toMatchObject([{ outcome: 'ok', fields: { messageRefs: 3, expiredLinks: 2 } }]);
    });

    it('tick() runs the purge once and never throws, even when the purge fails', async () => {
      await seedTicket({ conversationId: 'q:a:1' });
      await maintenance.tick();
      expect(await tickets().count()).toBe(0);
      jest.spyOn(maintenance, 'purge').mockRejectedValueOnce(new Error('boom'));
      await expect(maintenance.tick()).resolves.toBeUndefined();
    });

    it('erases the deliveries and card handles of an account, and only that account\'s, idempotently', async () => {
      const deliveries = db.dataSource.getRepository(ConvDeliveryEntity);
      const mine = { channel: 'test', instance: '', recipient: 'u', state: 'delivered' as const, owner: 'o', reservedUntil: 0, sentRefs: '["9001"]', createdAt: 1, updatedAt: 1 };
      await deliveries.insert([{ ...mine, id: 'd1', deliveryKey: 'k1', userId: 7 }, { ...mine, id: 'd2', deliveryKey: 'k2', userId: 8 }, { ...mine, id: 'd3', deliveryKey: 'k3', userId: null }]);
      const handle = (id: string, userId: number | null) => ({ id, handle: id, conversationId: 'c', kind: 'question', cardRef: 't', partIndex: null, channel: 'test', instance: '', userId, accountRef: id, chatRef: 'c', messageRefs: '[]', expiresAt: 1, createdAt: 1 });
      await db.dataSource.getRepository(ConvCardHandleEntity).insert([handle('h1', 7), handle('h2', 8)]);
      const channels = db.dataSource.getRepository(ConvUserChannelEntity);
      await channels.insert([7, 8].map((userId) => ({ userId, channel: 'messaging', enabled: true, adminDisabled: false, position: 0, createdAt: 1, updatedAt: 1 })));
      const erasure = new ConversationAccountErasure(deliveries, db.dataSource.getRepository(ConvCardHandleEntity), accountErasure(), channels);
      await erasure.onAccountErased(7);
      await erasure.onAccountErased(7);
      expect((await deliveries.find()).map((delivery) => delivery.id).sort()).toEqual(['d2', 'd3']);
      expect((await db.dataSource.getRepository(ConvCardHandleEntity).find()).map((row) => row.id)).toEqual(['h2']);
      expect((await channels.find()).map((row) => row.userId)).toEqual([8]);
      expect(erasure.purgeColumnRules).toEqual([
        { table: 'conv_delivery', column: 'user_id', action: 'delete' },
        { table: 'conv_card_handle', column: 'user_id', action: 'delete' },
        { table: 'conv_conversation_account', column: 'user_id', action: 'delete' },
        { table: 'conv_user_channel', column: 'user_id', action: 'delete' },
      ]);
    });
  });
}
