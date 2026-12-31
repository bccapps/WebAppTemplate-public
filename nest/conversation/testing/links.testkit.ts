/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Links, link codes, the address book, message references and the account erasure on a real database: the same cases on SQLite and on Postgres.

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createHash } from 'node:crypto';
import { EntityManager } from 'typeorm';
import { ConvCardHandleEntity } from '../entities/ConvCardHandleEntity';
import { ConvChannelLinkEntity } from '../entities/ConvChannelLinkEntity';
import { ConvDeliveryEntity } from '../entities/ConvDeliveryEntity';
import { ConvLinkCodeEntity } from '../entities/ConvLinkCodeEntity';
import { ConvMessageRefEntity } from '../entities/ConvMessageRefEntity';
import { ConversationLinkError } from '../links/ConversationLinkService';
import { ConversationLinkErasure } from '../links/ConversationLinkErasure';
import type { ConversationChannelDeliveries } from '../inbound/ConversationChannelDeliveries';
import { ConversationSeenMarks, SEEN_MARKED_MAX } from '../inbound/ConversationSeenMarks';
import type { LinkAttemptEvent, LinkRemovedEvent } from '../links/linkListeners';
import { participantOfUser } from '../links/participants';
import { buildTelegramRig, openTelegramDatabase, seedBot, textUpdate, type TelegramRig } from './telegramRig.testkit';
import type { HarnessDatabase, OpenDatabase } from './conversationHarness';

const OP = '424242';
const P1 = '515151';
const HOUR = 3_600_000;

export function describeLinks(name: string, database: () => HarnessDatabase): void {
  describe(`Telegram links on ${name}`, () => {
    let db: OpenDatabase;
    let rig: TelegramRig;

    beforeEach(async () => {
      db = await openTelegramDatabase(database());
      rig = await buildTelegramRig(db);
    });
    afterEach(async () => {
      jest.restoreAllMocks();
      await rig.fleet.stop();
      await db.close();
    });

    const linkRows = () => db.dataSource.getRepository(ConvChannelLinkEntity).find({ order: { createdAt: 'ASC' } });
    const codeRows = () => db.dataSource.getRepository(ConvLinkCodeEntity).find();
    const issue = (userId: number, instance: string = OP, now: number = rig.clock.now) => rig.links.issueCode(userId, 'telegram', instance, now);
    const redeem = (code: string, person: number, instance: string = OP, now: number = rig.clock.now) =>
      rig.links.redeem({ channel: 'telegram', instance, code, senderRef: rig.keys.refHasher().ref('telegram', String(person)), address: String(person), label: `@person${person}` }, now);

    it('shows the code once and stores only its SHA-256, bound to the bot and short lived', async () => {
      const issued = await issue(7);
      expect(issued.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
      const [row] = await codeRows();
      expect(row).toMatchObject({ id: issued.linkId, channel: 'telegram', instance: OP, userId: 7, usedAt: null, outcome: null });
      expect(row.codeHash).toBe(createHash('sha256').update(issued.code).digest('hex'));
      expect(JSON.stringify(await codeRows())).not.toContain(issued.code);
      expect(row.expiresAt - row.createdAt).toBe(rig.options.linkCodeTtlMs);
      expect(issued.expiresAt).toBe(row.expiresAt);
    });

    it('a code links once; the sender is a KEYED reference, the chat id the only clear datum; a second use is unknown', async () => {
      const { code } = await issue(7);
      expect(await redeem(code, 1001)).toBe('linked');
      const [link] = await linkRows();
      expect(link).toMatchObject({ channel: 'telegram', instance: OP, userId: 7, address: '1001', label: '@person1001', source: 'code' });
      expect(link.senderRef).toBe(rig.keys.refHasher().ref('telegram', '1001'));
      expect(link.senderRef).toMatch(/^r1:/);
      expect(link.senderRef).not.toContain('1001');
      expect(await redeem(code, 1001)).toBe('unknown');
      expect(await redeem(code, 2002)).toBe('unknown');
      expect(await linkRows()).toHaveLength(1);
      expect((await codeRows())[0]).toMatchObject({ outcome: 'linked' });
    });

    it('a code works on the bot it was made for only, and a presentation on another bot does not burn it', async () => {
      const { code } = await issue(7, OP);
      expect(await redeem(code, 1001, P1)).toBe('unknown');
      expect((await codeRows())[0].usedAt).toBeNull();
      expect(await redeem(code, 1001, OP)).toBe('linked');
    });

    it('a code seen where others may read it is cancelled: it links nobody any more; another bot\'s, an unknown or a used one changes nothing', async () => {
      const { code } = await issue(7, OP);
      const cancel = (instance: string, text = code) => rig.links.cancelCodes({ channel: 'telegram', instance, codes: ['x'.repeat(43), text] });
      expect(await rig.links.cancelCodes({ channel: 'telegram', instance: OP, codes: [] })).toBe(false);
      expect(await cancel(P1)).toBe(false);
      expect(await cancel(OP, `${code}x`)).toBe(false);
      expect(await cancel(OP)).toBe(true);
      expect(await cancel(OP)).toBe(false);
      expect(await redeem(code, 1001)).toBe('unknown');
      expect(await linkRows()).toHaveLength(0);
      expect((await codeRows())[0]).toMatchObject({ outcome: 'seen' });
    });

    it('an expired code is `expired` and consumed; no link', async () => {
      const { code } = await issue(7);
      expect(await redeem(code, 1001, OP, rig.clock.now + rig.options.linkCodeTtlMs + 1)).toBe('expired');
      expect(await linkRows()).toHaveLength(0);
      expect(await redeem(code, 1001)).toBe('unknown');
    });

    it('an account already linked to ANOTHER user is a conflict: neither link changes, the code is consumed', async () => {
      expect(await redeem((await issue(7)).code, 1001)).toBe('linked');
      const mine = await issue(8);
      expect(await redeem(mine.code, 1001)).toBe('conflict');
      expect((await linkRows()).map((link) => link.userId)).toEqual([7]);
      expect(await redeem(mine.code, 3003)).toBe('unknown');
    });

    it('re-linking the same account on the same bot is `alreadyLinked`; on another bot it is a second link', async () => {
      expect(await redeem((await issue(7)).code, 1001)).toBe('linked');
      expect(await redeem((await issue(7)).code, 1001)).toBe('alreadyLinked');
      expect(await linkRows()).toHaveLength(1);
      expect(await redeem((await issue(7, P1)).code, 1001, P1)).toBe('linked');
      expect((await linkRows()).map((link) => link.instance)).toEqual([OP, P1]);
    });

    it('stops at the limit of accounts per user and bot', async () => {
      const small = await buildTelegramRig(db, { options: { maxLinks: 2 } });
      for (const person of [1001, 1002]) expect(await small.links.redeem({ channel: 'telegram', instance: OP, code: (await small.links.issueCode(7, 'telegram', OP)).code, senderRef: small.keys.refHasher().ref('telegram', String(person)), address: String(person) })).toBe('linked');
      const third = await small.links.issueCode(7, 'telegram', OP);
      expect(await small.links.redeem({ channel: 'telegram', instance: OP, code: third.code, senderRef: small.keys.refHasher().ref('telegram', '1003'), address: '1003' })).toBe('limit');
      expect(await linkRows()).toHaveLength(2);
    });

    it('keeps the newest pending codes only: the oldest falls when the cap is passed', async () => {
      const small = await buildTelegramRig(db, { options: { maxPendingCodes: 2 } });
      const codes: string[] = [];
      for (let at = 0; at < 3; at += 1) codes.push((await small.links.issueCode(7, 'telegram', OP, small.clock.now + at)).code);
      expect(await codeRows()).toHaveLength(2);
      expect(await small.links.redeem({ channel: 'telegram', instance: OP, code: codes[0], senderRef: small.keys.refHasher().ref('telegram', '1001'), address: '1001' })).toBe('unknown');
      expect(await small.links.redeem({ channel: 'telegram', instance: OP, code: codes[2], senderRef: small.keys.refHasher().ref('telegram', '1001'), address: '1001' })).toBe('linked');
    });

    it('one code, many senders at once: exactly one wins', async () => {
      const { code } = await issue(7);
      const outcomes = await Promise.all([1001, 1002, 1003, 1004, 1005, 1006].map((person) => redeem(code, person)));
      expect(outcomes.filter((outcome) => outcome === 'linked')).toHaveLength(1);
      expect(outcomes.filter((outcome) => outcome === 'unknown')).toHaveLength(5);
      expect(await linkRows()).toHaveLength(1);
    });

    it('one account, two users at once: the account is never shared', async () => {
      const [first, second] = [await issue(7), await issue(8)];
      const outcomes = await Promise.all([redeem(first.code, 1001), redeem(second.code, 1001)]);
      const linked = (await linkRows()).map((link) => link.userId);
      expect(new Set(linked).size).toBeLessThanOrEqual(1);
      expect(linked.length).toBeLessThanOrEqual(1);
      expect(outcomes.filter((outcome) => outcome === 'linked').length).toBeLessThanOrEqual(1);
    });

    it('after writing a link the host checks again what the core judged before: a concurrent link of the same account elsewhere, or one account too many, withdraws the new link', async () => {
      type Writer = { write(input: object, row: ConvLinkCodeEntity, now: number): Promise<string> };
      const write = (service: TelegramRig['links'], input: object, row: ConvLinkCodeEntity) => (service as unknown as Writer).write(input, row, rig.clock.now);
      // The account of person 1001 is already user 7's on the operator bot; user 8 reaches `write` as if the core had not seen it (the race).
      await redeem((await issue(7)).code, 1001);
      const rowOf = async (userId: number, instance: string): Promise<ConvLinkCodeEntity> => {
        const issued = await issue(userId, instance);
        return db.dataSource.getRepository(ConvLinkCodeEntity).findOneOrFail({ where: { id: issued.linkId } });
      };
      const sender = rig.keys.refHasher().ref('telegram', '1001');
      expect(await write(rig.links, { channel: 'telegram', instance: P1, senderRef: sender, address: '1001' }, await rowOf(8, P1))).toBe('conflict');
      expect((await linkRows()).map((row) => [row.userId, row.instance])).toEqual([[7, OP]]);
      const small = await buildTelegramRig(db, { options: { maxLinks: 1 } });
      expect(await write(small.links, { channel: 'telegram', instance: OP, senderRef: small.keys.refHasher().ref('telegram', '1002'), address: '1002' }, await rowOf(7, OP))).toBe('limit');
      expect((await linkRows()).map((row) => row.address)).toEqual(['1001']);
    });

    it('moveAddress (lot C9.4, Matrix): one conditional statement on the link id; the same address or a removed link changes nothing', async () => {
      await redeem((await issue(7)).code, 1001);
      const [link] = await linkRows();
      expect(await rig.links.moveAddress(link.id, '1001')).toBe(false);
      expect(await rig.links.moveAddress(link.id, '2002')).toBe(true);
      expect((await linkRows())[0]).toMatchObject({ id: link.id, address: '2002', userId: 7, senderRef: link.senderRef });
      expect(await rig.links.moveAddress('00000000-0000-4000-8000-000000000000', '3003')).toBe(false);
    });

    it('touchInbound (lot C9.5, WhatsApp): the sender\'s last message time on her own link only, conditional, moving only forward; a stranger or another instance matches nothing', async () => {
      await redeem((await issue(7)).code, 1001);
      await redeem((await issue(8)).code, 1002);
      // Both links share one creation instant: they are told apart by their owner, never by order.
      const times = async () => Object.fromEntries((await linkRows()).map((row) => [row.userId, row.lastInboundAt]));
      const mine = (await linkRows()).find((row) => row.userId === 7)!;
      expect(mine.lastInboundAt).toBeNull();
      const ref = mine.senderRef;
      // It says whether a link took the time: yes for the first and a later one, no for an older one and for a stranger.
      expect(await rig.links.touchInbound('telegram', OP, ref, 5_000)).toBe(true);
      expect(await times()).toEqual({ 7: 5_000, 8: null });
      expect(await rig.links.touchInbound('telegram', OP, ref, 4_000)).toBe(false);
      expect((await times())[7]).toBe(5_000);
      expect(await rig.links.touchInbound('telegram', OP, rig.keys.refHasher().ref('telegram', '777'), 99_000)).toBe(false);
      expect(await rig.links.touchInbound('telegram', OP, ref, 9_000)).toBe(true);
      expect((await times())[7]).toBe(9_000);
      await rig.links.touchInbound('telegram', OP, ref, 9_000);
      // The same account linked through ANOTHER bot is another link: touching one never moves the other.
      await redeem((await issue(7, 'other-bot')).code, 1001, 'other-bot');
      const bots = async () => Object.fromEntries((await linkRows()).filter((row) => row.userId === 7).map((row) => [row.instance, row.lastInboundAt]));
      expect(await bots()).toEqual({ [OP]: 9_000, 'other-bot': null });
      await rig.links.touchInbound('telegram', OP, ref, 12_000);
      expect(await bots()).toEqual({ [OP]: 12_000, 'other-bot': null });
      await rig.links.touchInbound('telegram', 'other-bot', ref, 3_000);
      expect(await bots()).toEqual({ [OP]: 12_000, 'other-bot': 3_000 });
      await rig.links.touchInbound('telegram', OP, ref, 9_000);
      await rig.links.touchInbound('telegram', 'third-bot', ref, 99_000);
      await rig.links.touchInbound('telegram', OP, rig.keys.refHasher().ref('telegram', '777'), 99_000);
      expect(await bots()).toEqual({ [OP]: 12_000, 'other-bot': 3_000 });
      expect((await times())[8]).toBeNull();
    });

    it('only the owner can unlink: another user, an unknown id and a malformed one are the same NOT_FOUND, and the link stays', async () => {
      await redeem((await issue(7)).code, 1001);
      const [link] = await linkRows();
      await expect(rig.links.unlink(8, link.id)).rejects.toBeInstanceOf(ConversationLinkError);
      await expect(rig.links.unlink(7, '00000000-0000-4000-8000-000000000000')).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(rig.links.unlink(7, 'not-an-id')).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(await linkRows()).toHaveLength(1);
      const removed: LinkRemovedEvent[] = [];
      rig.listeners.register({ onUnlinked: (event) => void removed.push(event) });
      await rig.links.unlink(7, link.id);
      expect(await linkRows()).toHaveLength(0);
      expect(removed).toEqual([{ channel: 'telegram', instance: OP, userId: 7 }]);
      expect(await redeem((await issue(8)).code, 1001)).toBe('linked');
    });

    const cardOf = (id: string, accountRef: string, instance: string = OP) => ({ id, handle: id, conversationId: 'c', kind: 'question', cardRef: 't', partIndex: null, channel: 'telegram', instance, userId: 7, accountRef, chatRef: 'chat', messageRefs: '[]', expiresAt: rig.clock.now + HOUR, createdAt: rig.clock.now });
    const cards = () => db.dataSource.getRepository(ConvCardHandleEntity).find({ order: { id: 'ASC' } });

    it('unlinking revokes the cards by the link\'s SENDER reference (not by the address), and only that account\'s on that bot', async () => {
      await redeem((await issue(7)).code, 1001);
      const [link] = await linkRows();
      // A link whose stored address is not the sender's own id (a row the chat id of which drifted): the cards are still found by the keyed sender.
      await db.dataSource.getRepository(ConvChannelLinkEntity).update({ id: link.id }, { address: '777' });
      const mine = rig.keys.refHasher().ref('telegram', '1001');
      const others = rig.keys.refHasher().ref('telegram', '2002');
      await db.dataSource.getRepository(ConvCardHandleEntity).insert([cardOf('mine', mine), cardOf('other-account', others), cardOf('other-bot', mine, P1)]);
      await rig.links.unlink(7, link.id);
      expect((await cards()).map((card) => card.id)).toEqual(['other-account', 'other-bot']);
      expect(await linkRows()).toHaveLength(0);
    });

    const deliveryOf = (id: string, userId: number, instance: string = OP, channel = 'telegram') => ({ id, channel, instance, recipient: `u${userId}`, deliveryKey: `k:${id}`, state: 'delivered' as const, owner: 'o', reservedUntil: 0, userId, sentRefs: '["m1"]', createdAt: rig.clock.now, updatedAt: rig.clock.now });
    const deliveries = async () => (await db.dataSource.getRepository(ConvDeliveryEntity).find({ order: { id: 'ASC' } })).map((row) => row.id);

    it('unlinking takes the person\'s delivery rows on that bot with it (nothing of a delivery outlives its link), and no one else\'s', async () => {
      await redeem((await issue(7)).code, 1001);
      const [link] = await linkRows();
      await db.dataSource.getRepository(ConvDeliveryEntity).insert([deliveryOf('mine', 7), deliveryOf('mine-other-bot', 7, P1), deliveryOf('mine-other-channel', 7, OP, 'slack'), deliveryOf('other-user', 8)]);
      await rig.links.unlink(7, link.id);
      expect(await deliveries()).toEqual(['mine-other-bot', 'mine-other-channel', 'other-user']);
    });

    it('removing a bot takes every delivery row of that bot with it, and the other bots\' stay', async () => {
      await redeem((await issue(7)).code, 1001);
      await db.dataSource.getRepository(ConvDeliveryEntity).insert([deliveryOf('a', 7), deliveryOf('b', 8), deliveryOf('c', 7, P1), deliveryOf('d', 7, OP, 'slack')]);
      await rig.links.removeInstance('telegram', OP);
      expect(await deliveries()).toEqual(['c', 'd']);
    });

    it('a failing revocation leaves the link in place (nothing half done), so the owner can retry; the retry unlinks and revokes', async () => {
      await redeem((await issue(7)).code, 1001);
      const [link] = await linkRows();
      await db.dataSource.getRepository(ConvCardHandleEntity).insert(cardOf('mine', link.senderRef));
      const real = EntityManager.prototype.delete;
      jest.spyOn(EntityManager.prototype, 'delete').mockImplementation(function (this: EntityManager, ...args: Parameters<typeof real>) {
        if (args[0] === ConvCardHandleEntity) throw new Error('revoke failed');
        return real.apply(this, args);
      });
      const removed: LinkRemovedEvent[] = [];
      rig.listeners.register({ onUnlinked: (event) => void removed.push(event) });
      await expect(rig.links.unlink(7, link.id)).rejects.toThrow('revoke failed');
      expect((await linkRows()).map((row) => row.id)).toEqual([link.id]);
      expect((await cards()).map((card) => card.id)).toEqual(['mine']);
      expect(removed).toEqual([]);
      jest.restoreAllMocks();
      await rig.links.unlink(7, link.id);
      expect(await linkRows()).toHaveLength(0);
      expect(await cards()).toHaveLength(0);
      expect(removed).toHaveLength(1);
    });

    it('the reply budget: unknown codes are answered within a budget per sender, per bot and per chat; past it the attempt is consumed and the listeners are told `throttled`', async () => {
      const small = await buildTelegramRig(db, { options: { startRepliesPerBotPerHour: 8 } });
      const events: LinkAttemptEvent[] = [];
      small.listeners.register({ onLinkAttempt: (event) => void events.push(event) });
      const stray = (person: number, at: number, instance: string = OP) =>
        small.links.redeem({ channel: 'telegram', instance, code: 'x'.repeat(43), senderRef: small.keys.refHasher().ref('telegram', String(person)), address: String(person) }, at);
      const t0 = small.clock.now;
      const spacing = small.options.startReplySpacingMs + 1;
      // Per sender: 5 answers an hour, the 6th (and later) is silent; the hour slides.
      for (let attempt = 0; attempt < 7; attempt += 1) expect(await stray(1001, t0 + attempt * spacing)).toBe('unknown');
      expect(events.map((event) => event.throttled)).toEqual([false, false, false, false, false, true, true]);
      expect(events.every((event) => event.outcome === 'unknown' && event.address === '1001')).toBe(true);
      await stray(1001, t0 + HOUR + 7 * spacing);
      expect(events.at(-1)?.throttled).toBe(false);
      // Per chat: two attempts inside the spacing, the second is silent.
      events.length = 0;
      await stray(2002, t0);
      await stray(2002, t0 + 100);
      expect(events.map((event) => event.throttled)).toEqual([false, true]);
      // Per bot: the budget (8) is shared by every sender; another bot has its own.
      events.length = 0;
      for (let person = 3000; person < 3008; person += 1) await stray(person, t0 + 10 * HOUR);
      const bot = events.filter((event) => event.instance === OP).map((event) => event.throttled);
      expect(bot.slice(0, 8)).toEqual(Array(8).fill(false));
      await stray(3999, t0 + 10 * HOUR);
      await stray(4000, t0 + 10 * HOUR, P1);
      expect(events.slice(-2).map((event) => [event.instance, event.throttled])).toEqual([[OP, true], [P1, false]]);
      // A real code is the owner's: never throttled, whatever the budget says, and the attempt is still consumed.
      const { code } = await small.links.issueCode(7, 'telegram', OP, t0 + 10 * HOUR);
      events.length = 0;
      expect(await small.links.redeem({ channel: 'telegram', instance: OP, code, senderRef: small.keys.refHasher().ref('telegram', '1001'), address: '1001' }, t0 + 10 * HOUR)).toBe('linked');
      expect(events).toMatchObject([{ outcome: 'linked', userId: 7, throttled: false }]);
    });

    it('a throttled `/start <code>` is still consumed by the module (the app never sees it) and traced as throttled', async () => {
      const small = await buildTelegramRig(db, { options: { startRepliesPerBotPerHour: 0 } });
      const events: LinkAttemptEvent[] = [];
      small.listeners.register({ onLinkAttempt: (event) => void events.push(event) });
      const seen: unknown[] = [];
      small.router.register({ handle: (update) => (seen.push(update), true) });
      await small.fleet.add(seedBot(small, OP, null));
      small.api.push(OP, textUpdate(10, 1001, `/start ${'y'.repeat(43)}`), textUpdate(11, 1001, 'plain'));
      expect(await small.fleet.tick(OP)).toMatchObject({ updates: 2, handled: 2 });
      expect(seen).toHaveLength(1);
      expect(events).toMatchObject([{ outcome: 'unknown', throttled: true }]);
      expect(small.log.of('conversation.link').map((trace) => trace.fields.throttled)).toEqual([true]);
      await small.fleet.stop();
    });

    it('tells the listeners every outcome (to answer the person and warn her other channels); a failing listener never undoes a link', async () => {
      const events: LinkAttemptEvent[] = [];
      rig.listeners.register({ onLinkAttempt: () => { throw new Error('boom'); } });
      rig.listeners.register({ onLinkAttempt: (event) => void events.push(event) });
      expect(await redeem((await issue(7)).code, 1001)).toBe('linked');
      expect(await redeem('x'.repeat(43), 1001)).toBe('unknown');
      expect(events.map((event) => [event.outcome, event.userId])).toEqual([['linked', 7], ['unknown', undefined]]);
      expect(await linkRows()).toHaveLength(1);
      expect(rig.log.of('conversation.link').filter((trace) => trace.fields.code === 'LISTENER_FAILED')).toHaveLength(2);
    });

    it('the rules are the core\'s: `util linkIssue` and `linkRedeem` decide, the host supplies facts', async () => {
      const issueSpy = jest.spyOn(rig.rules, 'issue');
      const redeemSpy = jest.spyOn(rig.rules, 'redeem');
      const { code } = await issue(7);
      await redeem(code, 1001);
      await redeem(code, 1001);
      expect(issueSpy).toHaveBeenCalledTimes(1);
      expect(redeemSpy).toHaveBeenCalledTimes(2);
      expect(redeemSpy.mock.calls[0][0]).toMatchObject({ channel: 'telegram', linkCount: 0, pending: { participantId: participantOfUser(7) } });
      expect(redeemSpy.mock.calls[1][0].pending).toBeUndefined();
    });

    it('names the participant by the module\'s `participants` rule (the option the tickets use), in the links and in the address book', async () => {
      await rig.fleet.stop();
      rig = await buildTelegramRig(db, { participants: { idOf: (userId) => `acct-${userId}`, userOf: (id) => (id.startsWith('acct-') ? Number(id.slice(5)) : null) } });
      const redeemSpy = jest.spyOn(rig.rules, 'redeem');
      await rig.fleet.add(seedBot(rig, OP, null));
      await redeem((await issue(7)).code, 1001);
      expect(redeemSpy.mock.calls[0][0]).toMatchObject({ pending: { participantId: 'acct-7' } });
      expect(await rig.targets.addressOfParticipant('acct-7')).toMatchObject({ userId: 7, instance: OP });
      expect(await rig.targets.addressOfParticipant(participantOfUser(7))).toBeUndefined();
    });

    it('never traces a code, a reference, a chat id or a handle', async () => {
      const { code } = await issue(7);
      await redeem(code, 1001);
      await redeem(code, 1001);
      const text = JSON.stringify(rig.log.records);
      for (const secret of [code, '1001', 'person1001', rig.keys.refHasher().ref('telegram', '1001')]) expect(text).not.toContain(secret);
      expect(rig.log.of('conversation.link').map((trace) => trace.fields.code)).toEqual(['ISSUED', 'LINKED', 'UNKNOWN']);
    });

    it('erases a user\'s links, codes and message references with the account, and a bot\'s with the bot', async () => {
      await redeem((await issue(7)).code, 1001);
      await redeem((await issue(8)).code, 2002);
      await issue(7);
      await rig.messageRefs.record({ channel: 'telegram', instance: OP, rawMessageId: 'msg:424242:1001:5', conversationId: 'q:test:1', userId: 7, at: rig.clock.now });
      await new ConversationLinkErasure(rig.links, rig.messageRefs).onAccountErased(7);
      await new ConversationLinkErasure(rig.links, rig.messageRefs).onAccountErased(7);
      expect((await linkRows()).map((link) => link.userId)).toEqual([8]);
      expect((await codeRows()).map((row) => row.userId)).toEqual([8]);
      expect(await rig.messageRefs.lookup('telegram', OP, rig.keys.refHasher().ref('telegram', 'msg:424242:1001:5'))).toBeUndefined();
      expect(await rig.links.removeInstance('telegram', OP)).toEqual({ links: 1, codes: 1, userIds: [8] });
      expect(await linkRows()).toHaveLength(0);
    });

    it('the address book reaches a user through a link whose bot runs here: the bot of the conversation first, a removed bot never', async () => {
      await rig.fleet.add(seedBot(rig, OP, null));
      await rig.fleet.add(seedBot(rig, P1, 7));
      await redeem((await issue(7, OP)).code, 1001, OP);
      await redeem((await issue(7, P1)).code, 1001, P1, rig.clock.now + 5);
      const [first] = await linkRows();
      expect(await rig.targets.addressOf(7)).toMatchObject({ userId: 7, instance: OP, address: '1001', linkId: first.id });
      expect(await rig.targets.addressOf(7, P1)).toMatchObject({ instance: P1 });
      expect(await rig.targets.addressOfParticipant(participantOfUser(7), P1)).toMatchObject({ instance: P1 });
      expect(await rig.targets.addressOfParticipant('someone-else')).toBeUndefined();
      expect(await rig.targets.addressOf(9)).toBeUndefined();
      await rig.fleet.remove(P1);
      expect(await rig.targets.addressOf(7, P1)).toMatchObject({ instance: OP });
      await rig.fleet.remove(OP);
      expect(await rig.targets.addressOf(7)).toBeUndefined();
    });

    it('the address book never carries a user through ANOTHER owner\'s personal bot (a bot id that changed hands): the operator\'s or her own only', async () => {
      await rig.fleet.add(seedBot(rig, OP, null));
      await rig.fleet.add(seedBot(rig, P1, 7));
      // User 8's link on P1 (left from when that bot id was the operator's, say) is older than her link on the operator's bot.
      await redeem((await issue(8, P1)).code, 2002, P1);
      expect(await rig.targets.addressOf(8)).toBeUndefined();
      expect(await rig.targets.addressOf(8, P1)).toBeUndefined();
      expect(await rig.targets.addressOfParticipant(participantOfUser(8), P1)).toBeUndefined();
      await redeem((await issue(8, OP)).code, 2002, OP, rig.clock.now + 5);
      expect(await rig.targets.addressOf(8, P1)).toMatchObject({ userId: 8, instance: OP });
      expect((await rig.targets.addressesOf(8)).map((address) => address.instance)).toEqual([OP]);
      // Her own bot's owner is still reached through it.
      await redeem((await issue(7, P1)).code, 1001, P1, rig.clock.now + 10);
      expect(await rig.targets.addressOf(7)).toMatchObject({ instance: P1 });
    });

    it('the delivery of an address: sent through its bot, the press account is the chat', async () => {
      await rig.fleet.add(seedBot(rig, OP, null));
      await redeem((await issue(7)).code, 1001);
      const address = await rig.targets.addressOf(7);
      expect(rig.targets.deliveryOf(address!, { conversationId: 'c', cards: { conversationId: 'c', ticketId: 't' }, buttonsExpireAt: 5 })).toEqual({
        conversationId: 'c', cards: { conversationId: 'c', ticketId: 't' }, buttonsExpireAt: 5, target: { address: '1001' }, instance: OP, userId: 7, account: '1001',
      });
    });

    it('records message references once (keyed, unique by channel, bot and reference), looks them up, purges by age, forgets a user', async () => {
      const base = { channel: 'telegram', instance: OP, rawMessageId: 'msg:424242:1001:5', conversationId: 'q:test:1', subject: 'm1', userId: 7 };
      expect(await rig.messageRefs.record({ ...base, at: 1000 })).toBe(true);
      expect(await rig.messageRefs.record({ ...base, at: 2000 })).toBe(false);
      expect(await rig.messageRefs.record({ ...base, instance: P1, at: 1000 })).toBe(true);
      const ref = rig.keys.refHasher().ref('telegram', 'msg:424242:1001:5');
      expect(await rig.messageRefs.lookup('telegram', OP, ref)).toEqual({ conversationId: 'q:test:1', subject: 'm1', userId: 7 });
      expect(await rig.messageRefs.lookup('telegram', 'other', ref)).toBeUndefined();
      expect(JSON.stringify(await db.dataSource.getRepository(ConvMessageRefEntity).find())).not.toContain('1001');
      expect(await rig.messageRefs.purge(1500)).toBe(2);
      expect(await rig.messageRefs.lookup('telegram', OP, ref)).toBeUndefined();
    });

    it('what a receipt covers: the messages sent to THIS person on this account — each one named, or everything up to it —, per conversation, the newest first; one recorded without a subject is left out', async () => {
      const at = 1_800_000_000_000;
      const hash = (raw: string) => rig.keys.refHasher().ref('matrix', raw);
      const sent = (raw: string, conversationId: string, subject: string, minute: number, userId = 7) =>
        rig.messageRefs.record({ channel: 'matrix', instance: 'bot', rawMessageId: raw, conversationId, subject, userId, at: at + minute * 60_000 });
      await sent('e1', 'msg:a', 'a1', 1);
      await sent('e2', 'msg:b', 'b1', 2);
      await sent('e3', 'msg:a', 'a2', 3);
      await sent('e4', 'msg:b', '', 4);
      await sent('e5', 'msg:a', 'a3', 5);
      await sent('other', 'msg:a', 'x1', 4, 8);
      await sent('old', 'msg:c', 'c1', -8 * 24 * 60);
      const read = (refs: string[], upTo: boolean, userId = 7) => rig.messageRefs.readBy({ channel: 'matrix', instance: 'bot', userId, refs: refs.map(hash), upTo });
      const byName = (rows: Array<{ conversationId: string; subjects: string[] }>) => [...rows].sort((a, b) => a.conversationId.localeCompare(b.conversationId));
      expect(byName(await read(['e1', 'e3'], false))).toEqual([{ conversationId: 'msg:a', subjects: ['a2', 'a1'] }]);
      expect(byName(await read(['e4'], true))).toEqual([{ conversationId: 'msg:a', subjects: ['a2', 'a1'] }, { conversationId: 'msg:b', subjects: ['b1'] }]);
      expect(await read(['e4'], false)).toEqual([]);
      // Someone else's message, a message the hub never sent, no message at all.
      expect(await read(['other'], true)).toEqual([]);
      expect(await read(['never'], true)).toEqual([]);
      expect(await read([], true)).toEqual([]);
      expect(await rig.messageRefs.readBy({ channel: 'matrix', instance: 'other', userId: 7, refs: [hash('e5')], upTo: true })).toEqual([]);
    });

    describe('read elsewhere (ConversationSeenMarks)', () => {
      const rows = () => db.dataSource.getRepository(ConvDeliveryEntity);
      const delivered = (id: string, over: Partial<ConvDeliveryEntity> = {}) =>
        rows().insert({ id, channel: 'telegram', instance: OP, recipient: participantOfUser(7), deliveryKey: `notify:${id}`, state: 'delivered', owner: 'w', reservedUntil: 0, userId: 7, sentRefs: JSON.stringify([`${id}0`, `${id}1`]), createdAt: 1000 + Number(id), updatedAt: 1000, ...over });
      const reactions = () => rig.api.callsOf(OP, 'setMessageReaction').map((call) => [call.payload.chat_id, call.payload.message_id]);
      const refused = { markSeen: async () => ({ status: 'failed', code: 'X' }) } as unknown as ConversationChannelDeliveries;
      const marksOf = (inactive = false) => new ConversationSeenMarks(rows(), rig.connectors, rig.targets, refused, { isActive: async () => !inactive, isAdmin: async () => false }, rig.log);
      const all = { userId: 7, includes: () => true, since: 0 };

      beforeEach(async () => {
        await rig.fleet.sync([seedBot(rig, OP, null)]);
        await redeem((await issue(7)).code, 1001);
      });

      it('marks the last message of each delivery the app names, in the person\'s own chat, newest first; nothing is edited nor deleted', async () => {
        await delivered('1');
        await delivered('2');
        await delivered('3', { deliveryKey: 'relay:other' });
        await delivered('4', { createdAt: 10 });
        await delivered('5', { state: 'reserved' });
        await delivered('6', { userId: 8, recipient: participantOfUser(8) });
        await delivered('7', { sentRefs: '[]' });
        await delivered('8', { channel: 'email', instance: 'mail' });
        const calls = rig.api.calls.length;
        expect(await marksOf().mark({ ...all, since: 1000, includes: (key) => key.startsWith('notify:') })).toBe(2);
        expect(reactions()).toEqual([[1001, 21], [1001, 11]]);
        expect(rig.api.calls.slice(calls).every((call) => call.method === 'setMessageReaction')).toBe(true);
        expect(rig.log.of('conversation.seen')).toEqual([expect.objectContaining({ outcome: 'ok', fields: { channel: 'telegram', instance: OP, marked: 2 } })]);
        expect(JSON.stringify(rig.log.of('conversation.seen'))).not.toContain('1001');
      });

      it('leaves alone the channel it was read on, an inactive account, an account no longer linked', async () => {
        await delivered('1');
        expect(await marksOf().mark({ ...all, except: ['matrix', 'telegram'] })).toBe(0);
        expect(await marksOf(true).mark(all)).toBe(0);
        await db.dataSource.getRepository(ConvChannelLinkEntity).clear();
        expect(await marksOf().mark(all)).toBe(0);
        expect(reactions()).toEqual([]);
        expect(rig.log.of('conversation.seen').at(-1)?.fields).toMatchObject({ marked: 0, code: 'NO_LINK' });
      });

      it('a message gone there is passed over, any other refusal stops that account; never more than the newest few', async () => {
        for (let id = 1; id <= SEEN_MARKED_MAX + 5; id += 1) await delivered(String(id));
        rig.api.failNext(OP, 'setMessageReaction', 400, JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request: message to react not found' }));
        expect(await marksOf().mark(all)).toBe(SEEN_MARKED_MAX - 1);
        rig.api.calls.length = 0;
        rig.api.failNext(OP, 'setMessageReaction', 403, JSON.stringify({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }));
        expect(await marksOf().mark(all)).toBe(0);
        expect(reactions()).toHaveLength(1);
      });

      it('Matrix: every message of the account in one call (it reads the room again before each)', async () => {
        await delivered('1', { channel: 'matrix', instance: 'bot' });
        await delivered('2', { channel: 'matrix', instance: 'bot' });
        const asked: unknown[] = [];
        const deliveries = { markSeen: async (request: unknown) => (asked.push(request), { status: 'sent' }) } as unknown as ConversationChannelDeliveries;
        const connectors = { registry: { connector: () => ({ markSeen: () => undefined }) } } as unknown as typeof rig.connectors;
        const marks = new ConversationSeenMarks(rows(), connectors, rig.targets, deliveries, { isActive: async () => true, isAdmin: async () => false }, rig.log);
        expect(await marks.mark(all)).toBe(2);
        expect(asked).toEqual([{ userId: 7, channel: 'matrix', instance: 'bot', refs: ['21', '11'] }]);
      });

      it('never throws: a database that fails is a trace by code', async () => {
        const broken = new ConversationSeenMarks({ find: async () => Promise.reject(new Error('secret detail')) } as never, rig.connectors, rig.targets, refused, { isActive: async () => true, isAdmin: async () => false }, rig.log);
        expect(await broken.mark(all)).toBe(0);
        expect(rig.log.of('conversation.seen')).toEqual([expect.objectContaining({ outcome: 'info', fields: { code: 'SEEN_FAILED' } })]);
      });
    });

    it('a message reference always names its account and an opaque subject: without a user, or with free text, it is refused', async () => {
      const base = { channel: 'telegram', instance: OP, rawMessageId: 'msg:424242:1001:6', conversationId: 'q:test:1', at: 1000 };
      await expect(rig.messageRefs.record({ ...base, userId: null as unknown as number })).rejects.toThrow('MESSAGE_REF_USER_REQUIRED');
      await expect(rig.messageRefs.record({ ...base, userId: 0 })).rejects.toThrow('MESSAGE_REF_USER_REQUIRED');
      await expect(rig.messageRefs.record({ ...base, userId: 7, subject: 'call Alice on 0612345678' })).rejects.toThrow('MESSAGE_REF_SUBJECT_NOT_OPAQUE');
      await expect(rig.messageRefs.record({ ...base, userId: 7, subject: 'a'.repeat(129) })).rejects.toThrow('MESSAGE_REF_SUBJECT_NOT_OPAQUE');
      expect(await db.dataSource.getRepository(ConvMessageRefEntity).count()).toBe(0);
      expect(await rig.messageRefs.record({ ...base, userId: 7, subject: 'msg:ab12-CD_3.4~5' })).toBe(true);
      expect((await db.dataSource.getRepository(ConvMessageRefEntity).find()).every((row) => row.userId === 7)).toBe(true);
    });

    it('the daily maintenance purges message references past their retention and expired link codes, and nothing younger', async () => {
      const DAYS = 86_400_000;
      const now = 500 * DAYS;
      const ref = (rawMessageId: string, ageDays: number) => rig.messageRefs.record({ channel: 'telegram', instance: OP, rawMessageId, conversationId: 'q:1', userId: 7, at: now - ageDays * DAYS });
      await ref('msg:old', 91);
      await ref('msg:edge', 89);
      await ref('msg:new', 1);
      const live = await rig.links.issueCode(8, 'telegram', OP, now);
      // `issueCode` cleans expired codes itself when it runs, so the expired one is written directly, after.
      await db.dataSource.getRepository(ConvLinkCodeEntity).insert({ id: 'expired-code', channel: 'telegram', instance: OP, userId: 7, codeHash: 'h'.repeat(64), createdAt: now - 2 * HOUR, expiresAt: now - HOUR, usedAt: null, outcome: null });
      expect(await rig.maintenance.purge(now)).toEqual({ messageRefs: 1, linkCodes: 1 });
      expect((await db.dataSource.getRepository(ConvMessageRefEntity).find()).length).toBe(2);
      expect((await codeRows()).map((row) => row.id)).toEqual([live.linkId]);
      expect(await rig.maintenance.purge(now)).toEqual({ messageRefs: 0, linkCodes: 0 });
    });

    it('the poll lease is taken by one of two racing workers, on every attempt', async () => {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const instance = `9${attempt}`;
        const won = await Promise.all([rig.states.tryLease('telegram', instance, 'worker-a', rig.clock.now, 60_000), rig.states.tryLease('telegram', instance, 'worker-b', rig.clock.now, 60_000)]);
        expect(won.filter(Boolean)).toHaveLength(1);
      }
      expect(await rig.states.tryLease('telegram', '90', 'worker-c', rig.clock.now + 60_000, 60_000)).toBe(true);
      expect(await rig.states.renew('telegram', '90', 'worker-a', rig.clock.now + 60_001, 60_000)).toBe(false);
    });

    it('the owner of a line takes its lease again in one write; who waits for it changes nothing', async () => {
      const { states, clock } = rig;
      expect(await states.tryLease('telegram', '91', 'worker-a', clock.now, 60_000)).toBe(true);
      const queries = jest.spyOn(db.dataSource, 'createQueryRunner');
      expect(await states.tryLease('telegram', '91', 'worker-a', clock.now + 1_000, 60_000)).toBe(true);
      expect(queries).toHaveBeenCalledTimes(1);
      expect(await states.tryLease('telegram', '91', 'worker-b', clock.now + 2_000, 60_000)).toBe(false);
      const [row] = await states.statesOf('telegram');
      expect(row).toMatchObject({ instance: '91', leaseOwner: 'worker-a' });
      expect(await states.statesOf('discord')).toEqual([]);
    });
  });
}
