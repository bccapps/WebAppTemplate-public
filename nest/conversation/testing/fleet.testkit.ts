/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The polling fleet on a real database, with the real connector and a fake Bot API: the same cases run on SQLite and on Postgres.

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { inspect } from 'node:util';
import type { IngestedUpdate } from '../core/connectors/core/cjs';
import type { TickOutcome } from '../telegram/TelegramFleet';
import type { TelegramUpdateContext, TelegramUpdateHandler } from '../telegram/TelegramUpdateRouter';
import type { LinkAttemptEvent } from '../links/linkListeners';
import { ConvCardHandleEntity } from '../entities/ConvCardHandleEntity';
import { ConvConnectorStateEntity } from '../entities/ConvConnectorStateEntity';
import { buildTelegramRig, fakeToken, openTelegramDatabase, pressUpdate, secretPartOf, seedBot, telegramDelivery, textUpdate, type TelegramRig } from './telegramRig.testkit';
import type { HarnessDatabase, OpenDatabase } from './conversationHarness';

const OP = '424242';
const P1 = '515151';
const P2 = '616161';
const PERSON = 1001;
const DAY = 86_400_000;

/** An app handler that records what it saw (and handles it). */
class Recorder implements TelegramUpdateHandler {
  readonly seen: IngestedUpdate[] = [];
  readonly contexts: TelegramUpdateContext[] = [];
  constructor(private readonly onUpdate?: (update: IngestedUpdate, context: TelegramUpdateContext) => Promise<void>) {}

  async handle(update: IngestedUpdate, context: TelegramUpdateContext): Promise<boolean> {
    this.seen.push(update);
    this.contexts.push(context);
    await this.onUpdate?.(update, context);
    return true;
  }

  ids(): number[] {
    return this.seen.map((update) => Number(/(\d+)$/.exec(update.type === 'inbound' ? update.inbound.updateRef : update.type === 'press' ? update.envelope.updateRef : '0')?.[1]));
  }
}

export function describeTelegramFleet(name: string, database: () => HarnessDatabase): void {
  describe(`Telegram fleet on ${name}`, () => {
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

    const stateOf = (instance: string = OP) => db.dataSource.getRepository(ConvConnectorStateEntity).findOneOrFail({ where: { channel: 'telegram', instance } });
    /** A second process on the same database, Bot API and secret store. */
    const otherWorker = () => buildTelegramRig(db, { api: rig.api, secrets: rig.secrets, clock: rig.clock });

    it('polls the operator bot: updates in order, the offset persisted after each one, the lease owned', async () => {
      const app = new Recorder();
      rig.router.register(app);
      expect(await rig.fleet.add(seedBot(rig, OP, null))).toEqual({ ok: true, instance: OP });
      rig.api.push(OP, textUpdate(10, PERSON, 'one'), textUpdate(11, PERSON, 'two'));
      const outcome = await rig.fleet.tick(OP);
      expect(outcome).toMatchObject({ status: 'polled', updates: 2, handled: 2, failed: 0 });
      expect(app.ids()).toEqual([10, 11]);
      expect(await rig.states.offsetOf('telegram', OP)).toBe(12);
      expect(await stateOf()).toMatchObject({ leaseOwner: rig.fleet.leaseOwnerOf(OP), failures: 0, lastCode: null });
      // The spec named no `@username`: the one `getMe` answered when the bot started (the link screen's `t.me/<username>` needs it).
      expect(rig.fleet.status()).toMatchObject([{ instance: OP, scope: 'operator', owned: true, username: `bot_${OP}` }]);
    });

    it('two workers, one bot: never both polling, round after round, including when they start together', async () => {
      const other = await otherWorker();
      await rig.fleet.add(seedBot(rig, OP, null));
      await other.fleet.add({ secretRef: `secret-${OP}`, ownerUserId: null });
      for (let round = 0; round < 6; round += 1) {
        const before = rig.api.callsOf(OP, 'getUpdates').length;
        const outcomes = await Promise.all([rig.fleet.tick(OP), other.fleet.tick(OP)]);
        expect(outcomes.filter((outcome) => outcome.status === 'polled')).toHaveLength(1);
        expect(outcomes.filter((outcome) => outcome.status === 'elsewhere')).toHaveLength(1);
        expect(rig.api.callsOf(OP, 'getUpdates').length - before).toBe(1);
      }
      expect(rig.api.maxConcurrentPolls.get(OP)).toBe(1);
      await other.fleet.stop();
    });

    it('a dead owner is replaced once its lease ran out; the new owner skips what the old one finished', async () => {
      const other = await otherWorker();
      const first = new Recorder();
      const second = new Recorder();
      rig.router.register(first);
      other.router.register(second);
      await rig.fleet.add(seedBot(rig, OP, null));
      await other.fleet.add({ secretRef: `secret-${OP}`, ownerUserId: null });
      rig.api.push(OP, textUpdate(10, PERSON, 'one'), textUpdate(11, PERSON, 'two'));
      expect((await rig.fleet.tick(OP)).status).toBe('polled');
      expect((await other.fleet.tick(OP)).status).toBe('elsewhere');
      rig.clock.now += rig.options.leaseMs + 1;
      // The fake Bot API still holds 10 and 11 (the first owner never confirmed them to Telegram): the new owner must not run them again.
      const takeover = await other.fleet.tick(OP);
      expect(takeover).toMatchObject({ status: 'polled', updates: 2, handled: 0, skipped: 2 });
      expect(second.seen).toHaveLength(0);
      expect(first.ids()).toEqual([10, 11]);
      expect((await stateOf()).leaseOwner).toBe(other.fleet.leaseOwnerOf(OP));
      expect((await rig.fleet.tick(OP)).status).toBe('elsewhere');
      await other.fleet.stop();
    });

    it('a worker that loses its lease in the middle of a batch stops there and reports a violation', async () => {
      const other = await otherWorker();
      const seenByOther = new Recorder();
      other.router.register(seenByOther);
      let stolen = false;
      const slow = new Recorder(async () => {
        if (stolen) return;
        stolen = true;
        rig.clock.now += rig.options.leaseMs + 1;
        await other.fleet.tick(OP);
      });
      rig.router.register(slow);
      await rig.fleet.add(seedBot(rig, OP, null));
      await other.fleet.add({ secretRef: `secret-${OP}`, ownerUserId: null });
      rig.api.push(OP, textUpdate(10, PERSON, 'one'), textUpdate(11, PERSON, 'two'));
      const outcome = await rig.fleet.tick(OP);
      expect(outcome).toMatchObject({ status: 'lost', handled: 1 });
      expect(slow.ids()).toEqual([10]);
      expect(seenByOther.ids()).toEqual([10, 11]);
      expect(rig.log.of('conversation.connector.poll').filter((trace) => trace.outcome === 'violation')).toMatchObject([{ fields: { code: 'LEASE_LOST', instance: OP } }]);
      await other.fleet.stop();
    });

    it('resumes from the stored offset after a restart, and the stored offset never goes down', async () => {
      await rig.fleet.add(seedBot(rig, OP, null));
      rig.api.push(OP, textUpdate(10, PERSON, 'a'), textUpdate(11, PERSON, 'b'), textUpdate(12, PERSON, 'c'));
      await rig.fleet.tick(OP);
      expect(await rig.states.offsetOf('telegram', OP)).toBe(13);
      await rig.fleet.stop();
      const restarted = await otherWorker();
      await restarted.fleet.add({ secretRef: `secret-${OP}`, ownerUserId: null });
      await restarted.fleet.tick(OP);
      expect(rig.api.callsOf(OP, 'getUpdates').at(-1)?.payload.offset).toBe(13);
      expect(await rig.states.advance('telegram', OP, restarted.fleet.leaseOwnerOf(OP) as string, 5, rig.clock.now, 1000)).toBe(true);
      expect(await rig.states.offsetOf('telegram', OP)).toBe(13);
      expect(await rig.states.raiseOffset('telegram', OP, 3, rig.clock.now)).toBe(false);
      expect(await rig.states.raiseOffset('telegram', OP, 20, rig.clock.now)).toBe(true);
      expect(await rig.states.offsetOf('telegram', OP)).toBe(20);
      await restarted.fleet.stop();
    });

    it('a failed poll is reported by its code with a backoff; a refused operator token is a violation, a personal one is not', async () => {
      await rig.fleet.add(seedBot(rig, OP, null));
      await rig.fleet.add(seedBot(rig, P1, 7));
      rig.api.failNext(OP, 'getUpdates', 401);
      rig.api.failNext(P1, 'getUpdates', 401);
      expect(await rig.fleet.tick(OP)).toMatchObject({ status: 'failed', code: 'TOKEN_INVALID' });
      expect(await rig.fleet.tick(P1)).toMatchObject({ status: 'failed', code: 'TOKEN_INVALID' });
      expect(await stateOf(OP)).toMatchObject({ failures: 1, lastCode: 'TOKEN_INVALID' });
      const polls = rig.log.of('conversation.connector.poll');
      expect(polls.map((trace) => [trace.fields.scope, trace.outcome])).toEqual([['operator', 'violation'], ['user', 'info']]);
      rig.api.failNext(OP, 'getUpdates', 500);
      const again = await rig.fleet.tick(OP);
      expect(again).toMatchObject({ status: 'failed', code: 'TELEGRAM_UNAVAILABLE' });
      expect(again.delayMs).toBeGreaterThanOrEqual(10_000);
      expect((await rig.fleet.tick(OP)).status).toBe('polled');
      expect(await stateOf(OP)).toMatchObject({ failures: 0, lastCode: null });
      rig.api.failNext(OP, 'getUpdates', 418);
      expect(await rig.fleet.tick(OP)).toMatchObject({ status: 'failed', code: 'OTHER' });
      expect(await stateOf(OP)).toMatchObject({ failures: 1, lastCode: 'OTHER' });
    });

    it('a handler that throws loses that update only: the poll goes on, the trace has a code and no message', async () => {
      rig.router.register(new Recorder(async (update) => {
        if (update.type === 'inbound' && update.inbound.updateRef.endsWith(':10')) throw new Error(`boom with ${secretPartOf(fakeToken(OP))}`);
      }));
      await rig.fleet.add(seedBot(rig, OP, null));
      rig.api.push(OP, textUpdate(10, PERSON, 'one'), textUpdate(11, PERSON, 'two'));
      expect(await rig.fleet.tick(OP)).toMatchObject({ status: 'polled', updates: 2, handled: 1, failed: 1 });
      expect(await rig.states.offsetOf('telegram', OP)).toBe(12);
      expect(rig.log.of('conversation.telegram.update')).toEqual([{ check: 'conversation.telegram.update', outcome: 'violation', fields: { instance: OP, code: 'HANDLER_FAILED' } }]);
      expect(JSON.stringify(rig.log.records)).not.toContain('boom');
    });

    it('the link handler runs before the app: a /start code never reaches the app nor a trace, a plain /start does', async () => {
      const app = new Recorder();
      rig.router.register(app);
      const events: LinkAttemptEvent[] = [];
      rig.listeners.register({ onLinkAttempt: (event) => void events.push(event) });
      await rig.fleet.add(seedBot(rig, OP, null));
      const issued = await rig.links.issueCode(7, 'telegram', OP, rig.clock.now);
      rig.api.push(OP, textUpdate(10, PERSON, `/start ${issued.code}`), textUpdate(11, PERSON, '/start'), textUpdate(12, 2002, `/start ${issued.code}`));
      expect(await rig.fleet.tick(OP)).toMatchObject({ updates: 3, handled: 3 });
      expect(app.ids()).toEqual([11]);
      expect(events.map((event) => [event.outcome, event.userId])).toEqual([['linked', 7], ['unknown', undefined]]);
      expect(events[0]).toMatchObject({ instance: OP, address: String(PERSON), lang: 'fr' });
      expect((await rig.links.linksOf(7, 'telegram')).map((link) => link.instance)).toEqual([OP]);
      expect(JSON.stringify(rig.log.records)).not.toContain(issued.code);
    });

    it('adds and removes bots at run time: the operator first and default, personal bots bounded, refusals by code', async () => {
      const small = await buildTelegramRig(db, { api: rig.api, secrets: rig.secrets, options: { maxPersonalBots: 2 } });
      const operator = seedBot(small, OP, null);
      expect(await small.fleet.add(operator)).toEqual({ ok: true, instance: OP });
      expect(await small.fleet.add(seedBot(small, '717171', null))).toEqual({ ok: false, code: 'OPERATOR_EXISTS' });
      expect((await small.fleet.add(seedBot(small, P1, 7))).ok).toBe(true);
      expect((await small.fleet.add(seedBot(small, P2, 8))).ok).toBe(true);
      expect(await small.fleet.add(seedBot(small, '818181', 9))).toEqual({ ok: false, code: 'TOO_MANY_BOTS' });
      expect(await small.fleet.add(operator)).toEqual({ ok: false, code: 'ALREADY_RUNNING' });
      expect(small.connectors.registry.instances('telegram')).toEqual([OP, P1, P2]);
      expect(await small.fleet.remove(P1)).toBe(true);
      expect(await small.fleet.remove(P1)).toBe(false);
      expect(small.connectors.registry.instances('telegram')).toEqual([OP, P2]);
      expect((await small.fleet.add(seedBot(small, '818181', 9))).ok).toBe(true);
      await small.fleet.stop();
    });

    it('two `add` of one bot at once start it once; a burst of personal bots stops at the bound', async () => {
      const small = await buildTelegramRig(db, { api: rig.api, secrets: rig.secrets, options: { maxPersonalBots: 2 } });
      const same = seedBot(small, OP, null);
      const twice = await Promise.all([small.fleet.add(same), small.fleet.add(same)]);
      expect(twice.map((result) => result.ok).sort()).toEqual([false, true]);
      expect(twice.find((result) => !result.ok)).toEqual({ ok: false, code: 'ALREADY_RUNNING' });
      expect(small.connectors.registry.instances('telegram')).toEqual([OP]);
      const burst = await Promise.all(['515151', '616161', '717171', '818181'].map((id, at) => small.fleet.add(seedBot(small, id, 10 + at))));
      expect(burst.filter((result) => result.ok)).toHaveLength(2);
      expect(burst.filter((result) => !result.ok)).toEqual([{ ok: false, code: 'TOO_MANY_BOTS' }, { ok: false, code: 'TOO_MANY_BOTS' }]);
      expect(small.log.of('conversation.telegram.bot').filter((trace) => trace.outcome === 'violation')).toHaveLength(0);
      await small.fleet.stop();
    });

    it('personal bots are registered only AFTER the operator\'s: with no operator bot (or a failing one) none starts, and an undirected delivery never reaches a personal bot', async () => {
      expect(await rig.fleet.add(seedBot(rig, P1, 7))).toEqual({ ok: false, code: 'OPERATOR_REQUIRED' });
      expect(rig.connectors.registry.instances('telegram')).toEqual([]);
      // The operator's token is unreadable: a whole `sync` registers no personal bot, whatever the order of the list, and says so.
      const broken = { secretRef: 'operator-missing', ownerUserId: null };
      expect(await rig.fleet.sync([seedBot(rig, P1, 7), seedBot(rig, P2, 8), broken])).toEqual({ added: 0, removed: 0, refused: 3 });
      expect(rig.connectors.registry.instances('telegram')).toEqual([]);
      expect(rig.log.of('conversation.telegram.bot').map((trace) => trace.fields.code)).toEqual(['OPERATOR_REQUIRED', 'TOKEN_UNREADABLE', 'OPERATOR_REQUIRED', 'OPERATOR_REQUIRED']);
      rig.book.omitInstance = true;
      const issued = await rig.links.issueCode(7, 'telegram', P1, rig.clock.now);
      await rig.links.redeem({ channel: 'telegram', instance: P1, code: issued.code, senderRef: rig.keys.refHasher().ref('telegram', String(PERSON)), address: String(PERSON) });
      expect(await rig.connectors.registry.deliver(telegramDelivery(7, { key: 'nobody' }))).toMatchObject({ status: 'failed' });
      expect(rig.api.callsOf(P1, 'sendMessage')).toHaveLength(0);
      // With the operator registered the personal ones follow.
      expect(await rig.fleet.sync([seedBot(rig, P1, 7), seedBot(rig, OP, null)])).toEqual({ added: 2, removed: 0, refused: 0 });
      expect(rig.connectors.registry.instances('telegram')).toEqual([OP, P1]);
    });

    it('a personal bot whose token Telegram does not accept as that very bot is refused (`getMe`): a made-up token cannot squat another owner\'s bot id', async () => {
      await rig.fleet.add(seedBot(rig, OP, null));
      rig.secrets.put('forged', 8, fakeToken(P1));
      rig.api.failNext(P1, 'getMe', 401);
      expect(await rig.fleet.add({ secretRef: 'forged', ownerUserId: 8 })).toEqual({ ok: false, code: 'IDENTITY_REFUSED' });
      expect(rig.connectors.registry.instances('telegram')).toEqual([OP]);
      expect(rig.fleet.specOf(P1)).toBeUndefined();
      // The real owner of that bot id is not locked out by the forger.
      expect(await rig.fleet.add(seedBot(rig, P1, 7))).toEqual({ ok: true, instance: P1 });
      expect(rig.fleet.specOf(P1)?.ownerUserId).toBe(7);
      // Two specs naming one bot id at once: one starts, the other is `ALREADY_RUNNING`, never a registry error.
      rig.secrets.put('copy-a', 9, fakeToken(P2));
      rig.secrets.put('copy-b', 10, fakeToken(P2));
      const both = await Promise.all([rig.fleet.add({ secretRef: 'copy-a', ownerUserId: 9 }), rig.fleet.add({ secretRef: 'copy-b', ownerUserId: 10 })]);
      expect(both.map((result) => result.ok).sort()).toEqual([false, true]);
      expect(both.find((result) => !result.ok)).toEqual({ ok: false, code: 'ALREADY_RUNNING' });
      expect(rig.log.of('conversation.telegram.bot').filter((trace) => trace.outcome === 'violation')).toHaveLength(0);
    });

    it('refuses what the secret store refuses (another owner, an operator secret for a user), a malformed token, a token already running under another reference', async () => {
      rig.secrets.put('operator-ref', null, fakeToken(OP));
      rig.secrets.put('mine', 7, fakeToken(P1));
      rig.secrets.put('malformed', 7, 'not-a-token');
      rig.secrets.put('wrong-kind', 7, fakeToken(P2), 'webpush.vapid');
      expect(await rig.fleet.add({ secretRef: 'mine', ownerUserId: null })).toEqual({ ok: false, code: 'TOKEN_UNREADABLE' });
      expect(await rig.fleet.add({ secretRef: 'operator-ref', ownerUserId: null })).toEqual({ ok: true, instance: OP });
      expect(await rig.fleet.add({ secretRef: 'operator-ref', ownerUserId: 7 })).toEqual({ ok: false, code: 'TOKEN_UNREADABLE' });
      expect(await rig.fleet.add({ secretRef: 'mine', ownerUserId: 8 })).toEqual({ ok: false, code: 'TOKEN_UNREADABLE' });
      expect(await rig.fleet.add({ secretRef: 'malformed', ownerUserId: 7 })).toEqual({ ok: false, code: 'TOKEN_MALFORMED' });
      expect(await rig.fleet.add({ secretRef: 'wrong-kind', ownerUserId: 7 })).toEqual({ ok: false, code: 'TOKEN_UNREADABLE' });
      rig.secrets.put('same-bot-again', 7, fakeToken(OP));
      expect(await rig.fleet.add({ secretRef: 'same-bot-again', ownerUserId: 7 })).toEqual({ ok: false, code: 'ALREADY_RUNNING' });
      expect(rig.fleet.status().map((bot) => bot.instance)).toEqual([OP]);
    });

    it('removing the operator does NOT promote a personal bot to default: an undirected delivery fails closed until an operator is registered again', async () => {
      await rig.fleet.add(seedBot(rig, OP, null));
      await rig.fleet.add(seedBot(rig, P1, 7));
      const issued = await rig.links.issueCode(7, 'telegram', P1, rig.clock.now);
      rig.api.push(P1, textUpdate(10, PERSON, `/start ${issued.code}`));
      await rig.fleet.tick(P1);
      rig.book.omitInstance = true;
      expect((await rig.connectors.registry.deliver(telegramDelivery(7, { key: 'k1' }))).status).toBe('sent');
      expect(rig.api.callsOf(OP, 'sendMessage')).toHaveLength(1);
      await rig.fleet.remove(OP);
      expect(await rig.connectors.registry.deliver(telegramDelivery(7, { key: 'k2' }))).toMatchObject({ status: 'failed', code: 'INSTANCE_REQUIRED' });
      expect(rig.api.callsOf(P1, 'sendMessage')).toHaveLength(0);
      expect(await rig.fleet.add(seedBot(rig, OP, null))).toEqual({ ok: true, instance: OP });
      expect((await rig.connectors.registry.deliver(telegramDelivery(7, { key: 'k3' }))).status).toBe('sent');
    });

    it('sync makes the running bots exactly the list, operator first whatever the order of the list', async () => {
      const operator = seedBot(rig, OP, null);
      const one = seedBot(rig, P1, 7);
      const two = seedBot(rig, P2, 8);
      expect(await rig.fleet.sync([one, two, operator])).toEqual({ added: 3, removed: 0, refused: 0 });
      expect(rig.connectors.registry.instances('telegram')).toEqual([OP, P1, P2]);
      expect(await rig.fleet.sync([operator, two])).toEqual({ added: 0, removed: 1, refused: 0 });
      expect(rig.fleet.status().map((bot) => bot.instance)).toEqual([OP, P2]);
      expect(await rig.fleet.sync([operator, two])).toEqual({ added: 0, removed: 0, refused: 0 });
      expect(await rig.fleet.sync([])).toEqual({ added: 0, removed: 2, refused: 0 });
      expect(rig.connectors.registry.instances('telegram')).toEqual([]);
    });

    it('never leaks a token: not in the traces, the statuses, the results, an inspected connector, even when the Bot API and a handler echo it', async () => {
      const token = fakeToken(OP);
      const secret = secretPartOf(token);
      rig.router.register(new Recorder(async () => {
        throw new Error(`handler echoes ${token}`);
      }));
      const added = await rig.fleet.add(seedBot(rig, OP, null));
      rig.api.failNext(OP, 'getUpdates', 500, JSON.stringify({ ok: false, description: `echo ${token}` }));
      const failed = await rig.fleet.tick(OP);
      rig.api.push(OP, textUpdate(10, PERSON, `my token is ${token}`));
      const handled = await rig.fleet.tick(OP);
      const refused = await rig.fleet.add({ secretRef: 'missing', ownerUserId: null });
      const everything = [JSON.stringify(rig.log.records), JSON.stringify(rig.fleet.status()), JSON.stringify([added, failed, handled, refused]), inspect(rig.connectors, { depth: 8, showHidden: true }), inspect(rig.connectors.registry.connector('telegram', OP), { depth: 8, showHidden: true }), inspect(rig.log, { depth: 8 })].join('\n');
      expect(everything).not.toContain(secret);
      expect(everything).not.toContain(token);
      expect(JSON.stringify(await db.dataSource.getRepository(ConvConnectorStateEntity).find())).not.toContain(secret);
    });

    it('a signed button comes back as a press only from where the card was sent, and only through the bot that sent it', async () => {
      const resolved: Array<{ ok: boolean; code?: string }> = [];
      const app = new Recorder(async (update, context) => {
        if (update.type !== 'press') return;
        const result = await context.resolvePress(update);
        resolved.push(result.ok === false ? { ok: false, code: result.code } : { ok: true });
      });
      await rig.fleet.add(seedBot(rig, OP, null));
      await rig.fleet.add(seedBot(rig, P1, 7));
      const issued = await rig.links.issueCode(7, 'telegram', OP, rig.clock.now);
      rig.api.push(OP, textUpdate(10, PERSON, `/start ${issued.code}`));
      await rig.fleet.tick(OP);
      rig.router.register(app);
      expect((await rig.connectors.registry.deliver(telegramDelivery(7, { buttons: true }))).status).toBe('sent');
      const sent = rig.api.callsOf(OP, 'sendMessage')[0].payload;
      const data = ((sent.reply_markup as { inline_keyboard: Array<Array<{ callback_data: string }>> }).inline_keyboard[0][0]).callback_data;
      const messageId = 101;
      rig.api.push(OP, pressUpdate(20, PERSON, messageId, data), pressUpdate(21, 9999, messageId, data), pressUpdate(22, PERSON, messageId + 5, data));
      rig.api.push(P1, pressUpdate(30, PERSON, messageId, data));
      await rig.fleet.tick(OP);
      await rig.fleet.tick(P1);
      expect(resolved).toEqual([{ ok: true }, { ok: false, code: 'UNKNOWN_CARD' }, { ok: false, code: 'UNKNOWN_CARD' }, { ok: false, code: 'BAD_MAC' }]);
      const traces = rig.log.of('conversation.press');
      expect(traces.map((trace) => trace.outcome)).toEqual(['ok', 'info', 'info', 'info']);
    });

    it('unlinking takes the right to answer back: a card already sent no longer resolves from that account, nor does a removed bot\'s', async () => {
      const resolved: boolean[] = [];
      rig.router.register(new Recorder(async (update, context) => {
        if (update.type === 'press') resolved.push((await context.resolvePress(update)).ok);
      }));
      await rig.fleet.add(seedBot(rig, OP, null));
      const issued = await rig.links.issueCode(7, 'telegram', OP, rig.clock.now);
      rig.api.push(OP, textUpdate(10, PERSON, `/start ${issued.code}`));
      await rig.fleet.tick(OP);
      await rig.connectors.registry.deliver(telegramDelivery(7, { buttons: true }));
      const data = ((rig.api.callsOf(OP, 'sendMessage')[0].payload.reply_markup as { inline_keyboard: Array<Array<{ callback_data: string }>> }).inline_keyboard[0][0]).callback_data;
      rig.api.push(OP, pressUpdate(20, PERSON, 101, data));
      await rig.fleet.tick(OP);
      const [link] = await rig.links.linksOf(7, 'telegram');
      await rig.links.unlink(7, link.id);
      rig.api.push(OP, pressUpdate(21, PERSON, 101, data));
      await rig.fleet.tick(OP);
      expect(resolved).toEqual([true, false]);
      // A bot removed for good takes its cards with it.
      const again = await rig.links.issueCode(7, 'telegram', OP, rig.clock.now);
      rig.api.push(OP, textUpdate(22, PERSON, `/start ${again.code}`));
      await rig.fleet.tick(OP);
      await rig.connectors.registry.deliver(telegramDelivery(7, { buttons: true, key: 'again' }));
      expect(await db.dataSource.getRepository(ConvCardHandleEntity).count()).toBe(1);
      await rig.links.removeInstance('telegram', OP);
      expect(await db.dataSource.getRepository(ConvCardHandleEntity).count()).toBe(0);
    });

    it('after a week of silence Telegram restarts its ids LOWER: the stale offset is dropped after an empty poll (store and connector) and the update is processed', async () => {
      const app = new Recorder();
      rig.router.register(app);
      await rig.fleet.add(seedBot(rig, OP, null));
      rig.api.push(OP, textUpdate(5000, PERSON, 'before'));
      await rig.fleet.tick(OP);
      expect(await rig.states.offsetOf('telegram', OP)).toBe(5001);
      // Five days of silence: the offset stays (Telegram still numbers on from it).
      rig.clock.now += 5 * DAY;
      await rig.fleet.tick(OP);
      expect(await rig.states.offsetOf('telegram', OP)).toBe(5001);
      expect(rig.api.callsOf(OP, 'getUpdates').at(-1)?.payload.offset).toBe(5001);
      // Seven days: an empty poll finds nothing pending, so the offset goes, here AND in the connector.
      rig.clock.now += 2 * DAY;
      await rig.fleet.tick(OP);
      expect(await rig.states.offsetOf('telegram', OP)).toBeNull();
      expect(rig.log.of('conversation.connector.poll').some((trace) => trace.fields.code === 'OFFSET_STALE')).toBe(true);
      // Telegram now numbers from a random id below the old offset: it is delivered and handled.
      rig.api.push(OP, textUpdate(7, PERSON, 'after the week'));
      expect(await rig.fleet.tick(OP)).toMatchObject({ status: 'polled', updates: 1, handled: 1, skipped: 0 });
      expect(rig.api.callsOf(OP, 'getUpdates').at(-1)?.payload.offset).toBeUndefined();
      expect(app.ids()).toEqual([5000, 7]);
      expect(await stateOf()).toMatchObject({ pollOffset: 8, lastUpdateAt: rig.clock.now });
    });

    it('a connector started on a stale offset starts without one, and the first update handled replaces the stale offset even when lower', async () => {
      const app = new Recorder();
      rig.router.register(app);
      await rig.fleet.add(seedBot(rig, OP, null));
      rig.api.push(OP, textUpdate(5000, PERSON, 'before'));
      await rig.fleet.tick(OP);
      await rig.fleet.tick(OP); // an empty poll confirms the first one to Telegram (the fake drops what is below the offset)
      await rig.fleet.stop();
      rig.clock.now += 8 * DAY;
      const restarted = await otherWorker();
      const second = new Recorder();
      restarted.router.register(second);
      await restarted.fleet.add({ secretRef: `secret-${OP}`, ownerUserId: null });
      rig.api.push(OP, textUpdate(3, PERSON, 'random id'));
      expect(await restarted.fleet.tick(OP)).toMatchObject({ status: 'polled', updates: 1, handled: 1, skipped: 0 });
      expect(rig.api.callsOf(OP, 'getUpdates').at(-1)?.payload.offset).toBeUndefined();
      expect(second.ids()).toEqual([3]);
      expect(await rig.states.offsetOf('telegram', OP)).toBe(4);
      await restarted.fleet.stop();
    });

    it('a restart in the middle of a cycle never gives two polls at once nor handles an update twice: the old runtime frees the lease when its cycle ends', async () => {
      const app = new Recorder();
      rig.router.register(app);
      const spec = seedBot(rig, OP, null);
      await rig.fleet.add(spec);
      rig.api.push(OP, textUpdate(10, PERSON, 'one'));
      let release: () => void = () => undefined;
      let checked: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const checkpoint = new Promise<void>((resolve) => (checked = resolve));
      let during: TickOutcome | null = null;
      rig.api.onPoll = async () => {
        rig.api.onPoll = null;
        await rig.fleet.restart(OP);
        // The new runtime asks for the lease while the old cycle is still inside its long poll: it must not poll.
        during = await rig.fleet.tick(OP);
        checked();
        await gate;
      };
      const oldCycle = rig.fleet.tick(OP);
      await checkpoint;
      expect(during).toMatchObject({ status: 'elsewhere' });
      expect(rig.api.callsOf(OP, 'getUpdates')).toHaveLength(1);
      release();
      expect(await oldCycle).toMatchObject({ status: 'stopped' });
      expect(app.ids()).toEqual([]);
      expect(await rig.fleet.tick(OP)).toMatchObject({ status: 'polled', updates: 1, handled: 1 });
      expect(app.ids()).toEqual([10]);
      expect(rig.api.maxConcurrentPolls.get(OP)).toBe(1);
    });

    it('the lease is checked BEFORE each dispatch: a lease lost on the way means the handler does not run at all', async () => {
      const app = new Recorder();
      rig.router.register(app);
      await rig.fleet.add(seedBot(rig, OP, null));
      rig.api.push(OP, textUpdate(10, PERSON, 'one'));
      const real = rig.states.renew.bind(rig.states);
      let calls = 0;
      jest.spyOn(rig.states, 'renew').mockImplementation(async (...args) => (++calls === 2 ? false : real(...args)));
      expect(await rig.fleet.tick(OP)).toMatchObject({ status: 'lost', handled: 0 });
      expect(app.seen).toHaveLength(0);
      jest.restoreAllMocks();
    });

    it('a handler that never answers is cut at the handler timeout: that update fails, the batch goes on, the lease stays held', async () => {
      const slow = await buildTelegramRig(db, { api: rig.api, secrets: rig.secrets, clock: rig.clock, options: { handlerTimeoutMs: 40 } });
      const seen: number[] = [];
      slow.router.register({
        handle: (update) => {
          const id = Number(/(\d+)$/.exec(update.type === 'inbound' ? update.inbound.updateRef : '0')?.[1]);
          seen.push(id);
          return id === 10 ? new Promise<boolean>(() => undefined) : true;
        },
      });
      await slow.fleet.add(seedBot(slow, OP, null));
      rig.api.push(OP, textUpdate(10, PERSON, 'hangs'), textUpdate(11, PERSON, 'goes on'));
      expect(await slow.fleet.tick(OP)).toMatchObject({ status: 'polled', updates: 2, handled: 1, failed: 1 });
      expect(seen).toEqual([10, 11]);
      expect(await slow.states.offsetOf('telegram', OP)).toBe(12);
      expect(slow.log.of('conversation.telegram.update')).toEqual([{ check: 'conversation.telegram.update', outcome: 'violation', fields: { instance: OP, code: 'HANDLER_TIMEOUT' } }]);
      await slow.fleet.stop();
    });

    it('a lease lost while the poll was in flight drops the batch AND the connector\'s pending offset: when the lease comes back the batch is fetched again, never confirmed unhandled', async () => {
      const app = new Recorder();
      rig.router.register(app);
      await rig.fleet.add(seedBot(rig, OP, null));
      rig.api.push(OP, textUpdate(10, PERSON, 'one'), textUpdate(11, PERSON, 'two'));
      rig.api.onPoll = async () => {
        rig.api.onPoll = null;
        rig.clock.now += rig.options.leaseMs + 1;
        expect(await rig.states.tryLease('telegram', OP, 'thief', rig.clock.now, rig.options.leaseMs)).toBe(true);
      };
      expect(await rig.fleet.tick(OP)).toMatchObject({ status: 'lost', handled: 0 });
      expect(app.seen).toHaveLength(0);
      rig.clock.now += rig.options.leaseMs + 1;
      expect(await rig.fleet.tick(OP)).toMatchObject({ status: 'polled', updates: 2, handled: 2 });
      expect(rig.api.callsOf(OP, 'getUpdates').at(-1)?.payload.offset).toBeUndefined();
      expect(app.ids()).toEqual([10, 11]);
    });

    it('the real loop starts, polls, and stop() frees the lease', async () => {
      const app = new Recorder();
      rig.router.register(app);
      await rig.fleet.add(seedBot(rig, OP, null));
      rig.api.push(OP, textUpdate(10, PERSON, 'one'));
      rig.fleet.start();
      for (let waited = 0; waited < 3000 && app.seen.length === 0; waited += 25) await new Promise((resolve) => setTimeout(resolve, 25));
      expect(app.ids()).toEqual([10]);
      expect(rig.fleet.status()[0]).toMatchObject({ owned: true, running: true });
      await rig.fleet.stop();
      expect((await stateOf()).leaseOwner).toBeNull();
      expect(rig.fleet.status()[0].running).toBe(false);
      const calls = rig.api.callsOf(OP, 'getUpdates').length;
      await new Promise((resolve) => setTimeout(resolve, 1300));
      expect(rig.api.callsOf(OP, 'getUpdates')).toHaveLength(calls);
    });
  });
}
