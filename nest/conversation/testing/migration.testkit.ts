/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The data-migration helpers (links of kind `code`, offsets, message references) on a real database: idempotent, counted, the source never touched.

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { messageRawId } from '../core/connectors/telegram/cjs';
import { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { ConvMessageRefEntity } from '../entities/ConvMessageRefEntity';
import type { LegacyMessageRef, LegacyTelegramLink, LegacyTelegramOffset } from '../telegram/ConversationTelegramMigration';
import { buildTelegramRig, openTelegramDatabase, seedBot, textUpdate, type TelegramRig } from './telegramRig.testkit';
import type { HarnessDatabase, OpenDatabase } from './conversationHarness';

const OP = '424242';
const P1 = '515151';
const DAY = 86_400_000;

/** A deep-frozen copy: a helper that writes into its source rows throws. */
function frozen<T>(rows: T[]): T[] {
  return rows.map((row) => Object.freeze({ ...row })) as T[];
}

export function describeMigration(name: string, database: () => HarnessDatabase): void {
  describe(`Telegram data migration on ${name}`, () => {
    let db: OpenDatabase;
    let rig: TelegramRig;

    beforeEach(async () => {
      db = await openTelegramDatabase(database());
      rig = await buildTelegramRig(db);
    });
    afterEach(async () => {
      await rig.fleet.stop();
      await db.close();
    });

    const link = (overrides: Partial<LegacyTelegramLink> = {}): LegacyTelegramLink => ({ userId: 7, instance: OP, telegramUserId: '1001', chatId: '1001', label: '@alice', source: 'code', createdAt: 5_000, ...overrides });
    const links = () => db.dataSource.getRepository(ConvChannelLinkEntity).find({ order: { userId: 'ASC', instance: 'ASC' } });

    it('copies the links of kind `code` only, keyed by the keyed sender reference; declared and legacy links are declined (DP-1) and their users named', async () => {
      const rows = frozen([
        link(),
        link({ userId: 8, telegramUserId: '2002', chatId: '2002' }),
        link({ userId: 9, telegramUserId: '3003', chatId: '3003', source: 'declared' }),
        link({ userId: 9, telegramUserId: '3004', chatId: '3004', source: 'legacy' }),
        link({ userId: 10, telegramUserId: '4004', chatId: '4004', source: 'declared' }),
      ]);
      const before = JSON.stringify(rows);
      const result = await rig.migration.importLinks(rows);
      expect(result).toMatchObject({ source: 5, copied: 2, present: 0, skipped: 3, declined: 3, conflicts: 0, declinedUsers: [9, 10], consistent: true });
      const stored = await links();
      expect(stored.map((row) => [row.userId, row.instance, row.address, row.label, row.source])).toEqual([[7, OP, '1001', '@alice', 'code'], [8, OP, '2002', '@alice', 'code']]);
      expect(stored[0].senderRef).toBe(rig.keys.refHasher().ref('telegram', '1001'));
      expect(stored[0].createdAt).toBe(5_000);
      expect(JSON.stringify(rows)).toBe(before);
      expect(await rig.links.linkOfSender('telegram', OP, rig.keys.refHasher().ref('telegram', '2002'))).toMatchObject({ userId: 8 });
    });

    it('is idempotent: a rerun copies nothing and finds every row present; counts always add up', async () => {
      const rows = frozen([link(), link({ userId: 8, telegramUserId: '2002', chatId: '2002' }), link({ source: 'declared', userId: 9, telegramUserId: '3003', chatId: '3003' })]);
      expect(await rig.migration.importLinks(rows)).toMatchObject({ source: 3, copied: 2, present: 0, skipped: 1 });
      const second = await rig.migration.importLinks(rows);
      expect(second).toMatchObject({ source: 3, copied: 0, present: 2, skipped: 1, consistent: true });
      expect(await links()).toHaveLength(2);
      expect(rig.log.of('conversation.telegram.migration').map((trace) => [trace.outcome, trace.fields.copied, trace.fields.present, trace.fields.skipped])).toEqual([['ok', 2, 0, 1], ['ok', 0, 2, 1]]);
    });

    it('the same row twice in one source is one link and one `present`', async () => {
      expect(await rig.migration.importLinks(frozen([link(), link()]))).toMatchObject({ source: 2, copied: 1, present: 1, skipped: 0, consistent: true });
    });

    it('skips an account already linked to ANOTHER user (conflict) and malformed rows; neither is written', async () => {
      expect(await rig.migration.importLinks(frozen([link()]))).toMatchObject({ copied: 1 });
      const result = await rig.migration.importLinks(
        frozen([link({ userId: 8 }), link({ userId: 0, telegramUserId: '5005', chatId: '5005' }), link({ instance: 'not-a-bot', telegramUserId: '6006', chatId: '6006' }), link({ telegramUserId: 'abc', chatId: 'abc' }), link({ chatId: '-100123', telegramUserId: '7007' })]),
      );
      expect(result).toMatchObject({ source: 5, copied: 0, present: 0, skipped: 5, declined: 0, conflicts: 1, consistent: true });
      expect((await links()).map((row) => row.userId)).toEqual([7]);
    });

    it('a Telegram account claimed by SEVERAL users in one batch is a conflict for every one of them (the runtime rule: both lose): none is written, on any bot', async () => {
      const result = await rig.migration.importLinks(
        frozen([link({ userId: 7 }), link({ userId: 8, instance: P1 }), link({ userId: 9, telegramUserId: '2002', chatId: '2002' }), link({ userId: 9, telegramUserId: '2002', chatId: '2002', instance: P1 })]),
      );
      expect(result).toMatchObject({ source: 4, copied: 2, present: 0, skipped: 2, conflicts: 2, consistent: true });
      expect((await links()).map((row) => [row.userId, row.instance, row.address])).toEqual([[9, OP, '2002'], [9, P1, '2002']]);
    });

    it('the chat id of a private chat is the account\'s own id: a row where they differ is refused', async () => {
      const result = await rig.migration.importLinks(frozen([link({ chatId: '1002' }), link({ telegramUserId: '2002', chatId: '2002' })]));
      expect(result).toMatchObject({ source: 2, copied: 1, skipped: 1, conflicts: 0, consistent: true });
      expect((await links()).map((row) => row.address)).toEqual(['2002']);
    });

    it('enforces the limit of accounts per user and bot (`maxLinksPerBot`), counted as skipped and reported; a rerun finds the copied ones present', async () => {
      const small = await buildTelegramRig(db, { options: { maxLinks: 2 } });
      const rows = frozen([1001, 1002, 1003].map((person) => link({ telegramUserId: String(person), chatId: String(person) })));
      expect(await small.migration.importLinks(rows)).toMatchObject({ source: 3, copied: 2, present: 0, skipped: 1, overLimit: 1, consistent: true });
      expect(await small.migration.importLinks(rows)).toMatchObject({ source: 3, copied: 0, present: 2, skipped: 1, overLimit: 1, consistent: true });
      expect(await links()).toHaveLength(2);
      expect(await small.migration.importLinks(frozen([link({ instance: P1, telegramUserId: '1001', chatId: '1001' })]))).toMatchObject({ copied: 1 });
    });

    it('the same account on a second bot is a second link of the same user', async () => {
      expect(await rig.migration.importLinks(frozen([link(), link({ instance: P1 })]))).toMatchObject({ copied: 2, present: 0, skipped: 0 });
      expect((await links()).map((row) => row.instance)).toEqual([OP, P1]);
    });

    it('copies offsets so the fleet resumes there; the stored offset only goes up, a rerun or an older one is `present`', async () => {
      const fresh = Date.now() - 1000;
      const rows: LegacyTelegramOffset[] = frozen([{ instance: OP, offset: 500, lastUpdateAt: fresh }, { instance: P1, offset: 40, lastUpdateAt: fresh }, { instance: 'bad', offset: 3, lastUpdateAt: fresh }, { instance: OP, offset: -1, lastUpdateAt: fresh }]);
      expect(await rig.migration.importOffsets(rows)).toMatchObject({ source: 4, copied: 2, present: 0, skipped: 2, consistent: true });
      expect(await rig.migration.importOffsets(rows)).toMatchObject({ source: 4, copied: 0, present: 2, skipped: 2 });
      expect(await rig.migration.importOffsets(frozen([{ instance: OP, offset: 100, lastUpdateAt: fresh }]))).toMatchObject({ copied: 0, present: 1 });
      expect(await rig.migration.importOffsets(frozen([{ instance: OP, offset: 900, lastUpdateAt: fresh }]))).toMatchObject({ copied: 1, present: 0 });
      expect(await rig.states.offsetOf('telegram', OP)).toBe(900);
      await rig.fleet.add(seedBot(rig, OP, null));
      await rig.fleet.tick(OP);
      expect(rig.api.callsOf(OP, 'getUpdates')[0].payload.offset).toBe(900);
    });

    it('does not copy a STALE offset (last update older than six days, unknown, or in the future) nor an absurd one: Telegram restarts its ids after a week of silence', async () => {
      const now = 400 * DAY;
      const rows: LegacyTelegramOffset[] = frozen([
        { instance: OP, offset: 500, lastUpdateAt: now - 7 * DAY },
        { instance: P1, offset: 40, lastUpdateAt: null },
        { instance: '616161', offset: 40, lastUpdateAt: now + DAY },
        { instance: '717171', offset: 2 ** 32, lastUpdateAt: now - 1000 },
        { instance: '818181', offset: Number.MAX_SAFE_INTEGER, lastUpdateAt: now - 1000 },
        { instance: '919191', offset: 4_294_967_295, lastUpdateAt: now - 5 * DAY },
      ]);
      expect(await rig.migration.importOffsets(rows, now)).toMatchObject({ source: 6, copied: 1, present: 0, skipped: 5, consistent: true });
      expect(await rig.states.offsetOf('telegram', OP)).toBeNull();
      expect(await rig.states.offsetOf('telegram', '717171')).toBeNull();
      expect(await rig.states.offsetOf('telegram', '919191')).toBe(4_294_967_295);
      // Nothing was stored for the stale bot: its fleet starts without an offset.
      await rig.fleet.add(seedBot(rig, OP, null));
      await rig.fleet.tick(OP);
      expect(rig.api.callsOf(OP, 'getUpdates')[0].payload.offset).toBeUndefined();
    });

    it('a copied offset makes the fleet skip what the old poller already handled', async () => {
      await rig.migration.importOffsets(frozen([{ instance: OP, offset: 12, lastUpdateAt: Date.now() - 1000 }]));
      await rig.fleet.add(seedBot(rig, OP, null));
      rig.api.push(OP, textUpdate(10, 1001, 'old'), textUpdate(12, 1001, 'new'));
      expect(await rig.fleet.tick(OP)).toMatchObject({ status: 'polled', updates: 1, handled: 0, unhandled: 1, skipped: 0 });
    });

    it('copies the message references of the last 90 days as keyed references a reply finds; older, future and malformed rows are skipped', async () => {
      const now = 200 * DAY;
      const row = (overrides: Partial<LegacyMessageRef> = {}): LegacyMessageRef => ({ instance: OP, chatId: '1001', messageId: '55', conversationId: 'msg:abc', subject: 'm-1', userId: 7, sentAt: now - 10 * DAY, ...overrides });
      const rows = frozen([row(), row({ messageId: '56', sentAt: now - 90 * DAY }), row({ messageId: '57', sentAt: now - 91 * DAY }), row({ messageId: '58', sentAt: now + DAY }), row({ messageId: 'x' }), row({ conversationId: '' }), row({ instance: P1, messageId: '55' })]);
      const result = await rig.migration.importMessageRefs(rows, now);
      expect(result).toMatchObject({ source: 7, copied: 3, present: 0, skipped: 4, consistent: true });
      const reply = rig.keys.refHasher().forChannel('telegram')(messageRawId(OP, '1001', '55'));
      expect(await rig.messageRefs.lookup('telegram', OP, reply)).toEqual({ conversationId: 'msg:abc', subject: 'm-1', userId: 7 });
      expect(await rig.messageRefs.lookup('telegram', P1, reply)).toBeUndefined();
      expect(JSON.stringify(await db.dataSource.getRepository(ConvMessageRefEntity).find())).not.toMatch(/1001|msg:424242/);
      expect(await rig.migration.importMessageRefs(rows, now)).toMatchObject({ source: 7, copied: 0, present: 3, skipped: 4 });
    });

    it('skips a message reference without an account (it could never be erased) or whose subject is free text rather than an opaque id', async () => {
      const now = 200 * DAY;
      const row = (overrides: Partial<LegacyMessageRef>): LegacyMessageRef => ({ instance: OP, chatId: '1001', messageId: '60', conversationId: 'msg:abc', subject: 'm-1', userId: 7, sentAt: now - DAY, ...overrides });
      const rows = frozen([row({ userId: null as unknown as number }), row({ messageId: '61', userId: 0 }), row({ messageId: '62', subject: 'meet Alice at 8pm' }), row({ messageId: '63', subject: undefined }), row({ messageId: '64' })]);
      expect(await rig.migration.importMessageRefs(rows, now)).toMatchObject({ source: 5, copied: 2, present: 0, skipped: 3, consistent: true });
    });

    it('traces the counts only: no user, no reference, no chat id', async () => {
      await rig.migration.importLinks(frozen([link(), link({ source: 'declared', userId: 9, telegramUserId: '3003', chatId: '3003' })]));
      await rig.migration.importOffsets(frozen([{ instance: OP, offset: 5, lastUpdateAt: Date.now() - 1000 }]));
      await rig.migration.importMessageRefs(frozen([{ instance: OP, chatId: '1001', messageId: '5', conversationId: 'msg:x', userId: 7, sentAt: Date.now() - 1000 }]));
      const traces = rig.log.of('conversation.telegram.migration');
      expect(traces.map((trace) => trace.fields.kind)).toEqual(['links', 'offsets', 'refs']);
      const text = JSON.stringify(traces);
      for (const leak of ['1001', '3003', '@alice', 'r1:', 'msg:x']) expect(text).not.toContain(leak);
    });
  });
}
