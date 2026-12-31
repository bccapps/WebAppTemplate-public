/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The delivery host, the card resolver and the maintenance on a real database: the same cases run on SQLite and on Postgres.

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { pressOriginOf } from '../core/connectors/core/cjs';
import { DeliveryInFlightError } from '../host/ConversationDeliveryHost';
import { userRawId as discordUserRawId } from '../core/connectors/discord/cjs';
import { DISCORD_PRESS_RULE } from '../inbound/inboundConstants';
import { ConvCardHandleEntity } from '../entities/ConvCardHandleEntity';
import { ConvDeliveryEntity } from '../entities/ConvDeliveryEntity';
import { ConvMessageRefEntity } from '../entities/ConvMessageRefEntity';
import { ConversationMessageRefs } from '../links/ConversationMessageRefs';
import { buildDeliveryRig, deliverRequest, FakeConnector, openDatabase, TEST_RULE, type DeliveryRig, type HarnessDatabase, type OpenDatabase } from './conversationHarness';

export function describeDeliveryHost(name: string, database: () => HarnessDatabase): void {
  describe(`ConversationDeliveryHost and ConversationCardResolver on ${name}`, () => {
    let db: OpenDatabase;
    let rig: DeliveryRig;

    beforeEach(async () => {
      db = await openDatabase(database());
      rig = buildDeliveryRig(db);
      rig.targets.set('test', 'u1', { account: '4242', target: { address: '9001' }, userId: 7 });
    });
    afterEach(async () => {
      jest.restoreAllMocks();
      await db.close();
    });

    const rows = () => db.dataSource.getRepository(ConvDeliveryEntity).find();
    const handles = () => db.dataSource.getRepository(ConvCardHandleEntity).find();

    it('sends once and records the sent refs ONLY after `sent`; a resend of the same key is a duplicate', async () => {
      const first = await rig.registry.deliver(deliverRequest());
      expect(first.status).toBe('sent');
      expect(rig.connector.executed).toHaveLength(1);
      expect(await rows()).toMatchObject([{ state: 'delivered', userId: 7, sentRefs: '["m1"]' }]);
      const again = await rig.registry.deliver(deliverRequest());
      expect(again.status).toBe('duplicate');
      expect(rig.connector.executed).toHaveLength(1);
      expect(rig.log.of('conversation.delivery').map((trace) => trace.outcome)).toEqual(['ok', 'info']);
    });

    it('a channel whose rule keeps no sent id (`keepsSentIds: false`): the row says delivered with `[]`, a resend is still a duplicate, and the reply routing keeps its KEYED reference', async () => {
      rig = buildDeliveryRig(db, { connector: new FakeConnector({ channel: 'private', onExecute: async () => ({ result: { status: 'sent' }, sent: ['wamid.PERSONAL15550000001'] }) }) });
      rig.bindings.register('private', { ...TEST_RULE, keepsSentIds: false });
      const refs = new ConversationMessageRefs(db.dataSource.getRepository(ConvMessageRefEntity), rig.keys);
      rig.targets.set('private', 'u1', { account: '4242', target: { address: '9001' }, userId: 7, conversationId: 'card:x:1', replyRefs: { subject: 'x1' } });
      expect((await rig.registry.deliver(deliverRequest({ channel: 'private' }))).status).toBe('sent');
      expect(await rows()).toMatchObject([{ state: 'delivered', userId: 7, sentRefs: '[]' }]);
      expect(JSON.stringify(await rows())).not.toContain('PERSONAL');
      expect((await rig.registry.deliver(deliverRequest({ channel: 'private' }))).status).toBe('duplicate');
      expect(rig.connector.executed).toHaveLength(1);
      const replyRef = rig.keys.refHasher().ref('private', TEST_RULE.sentRawId('bot1', '9001', 'wamid.PERSONAL15550000001'));
      expect(await refs.lookup('private', 'bot1', replyRef)).toEqual({ conversationId: 'card:x:1', subject: 'x1', userId: 7 });
    });

    it('replyRefs: the sent messages become keyed references of the conversation AFTER `sent` only, for an account only (never a raw id)', async () => {
      const refs = new ConversationMessageRefs(db.dataSource.getRepository(ConvMessageRefEntity), rig.keys);
      rig.targets.set('test', 'u2', { account: '4243', target: { address: '9002' }, userId: 8, conversationId: 'card:x:1', replyRefs: { subject: 'x1' } });
      rig.targets.set('test', 'u3', { account: '4244', target: { address: '9003' }, userId: null, replyRefs: {} });
      expect((await rig.registry.deliver(deliverRequest({ recipient: 'u2', key: 'k:a' }))).status).toBe('sent');
      const replyRef = rig.keys.refHasher().ref('test', TEST_RULE.sentRawId('bot1', '9002', 'm1'));
      expect(await refs.lookup('test', 'bot1', replyRef)).toEqual({ conversationId: 'card:x:1', subject: 'x1', userId: 8 });
      expect(JSON.stringify(await db.dataSource.getRepository(ConvMessageRefEntity).find())).not.toMatch(/9002|bot1\/9002/);
      expect((await rig.registry.deliver(deliverRequest({ recipient: 'u3', key: 'k:b' }))).status).toBe('sent');
      // No account: nothing is even attempted (a reference row could never be erased with an account).
      expect(rig.log.of('conversation.delivery').some((trace) => trace.fields.code === 'REPLY_REFS_FAILED')).toBe(false);
      rig.targets.set('test', 'u4', { account: '4245', target: { address: '9004' }, userId: 9, replyRefs: {} });
      jest.spyOn(rig.connector, 'execute').mockResolvedValueOnce({ result: { status: 'failed', failure: 'permanent', code: 'HTTP_400' }, sent: ['m9'] });
      expect((await rig.registry.deliver(deliverRequest({ recipient: 'u4', key: 'k:c' }))).status).toBe('failed');
      expect(await db.dataSource.getRepository(ConvMessageRefEntity).count()).toBe(1);
      expect((await rig.registry.deliver(deliverRequest({ key: 'k:d' }))).status).toBe('sent');
      expect(await db.dataSource.getRepository(ConvMessageRefEntity).count()).toBe(1);
    });

    it('a failed send releases the reservation, so the retry of the core is sent (never taken for a duplicate)', async () => {
      let attempt = 0;
      const connector = new FakeConnector({ onExecute: async () => (++attempt === 1 ? { result: { status: 'failed', failure: 'permanent', code: 'HTTP_400' }, sent: [] } : { result: { status: 'sent' }, sent: ['m9'] }) });
      rig = buildDeliveryRig(db, { connector });
      rig.targets.set('test', 'u1', { account: '4242' });
      expect((await rig.registry.deliver(deliverRequest())).status).toBe('failed');
      expect(await rows()).toHaveLength(0);
      expect((await rig.registry.deliver(deliverRequest())).status).toBe('sent');
      expect(connector.executed).toHaveLength(2);
      expect(await rows()).toMatchObject([{ state: 'delivered', sentRefs: '["m9"]' }]);
    });

    it('a failure that is certain (permanent, unauthorized, rate limited, refused before any request) releases the reservation at once', async () => {
      const certain = [
        { status: 'failed', failure: 'permanent', code: 'HTTP_400' },
        { status: 'failed', failure: 'unauthorized', code: 'TOKEN_INVALID' },
        { status: 'failed', failure: 'rateLimited', code: 'HTTP_429', retryAfterMs: 1000 },
        { status: 'failed', failure: 'transient', code: 'ADDRESS_REFUSED' },
      ] as const;
      for (const result of certain) {
        const connector = new FakeConnector({ onExecute: async () => ({ result, sent: [] }) });
        rig = buildDeliveryRig(db, { connector });
        rig.targets.set('test', 'u1', { account: '4242' });
        expect((await rig.registry.deliver(deliverRequest())).status).toBe('failed');
        expect(await rows()).toHaveLength(0);
      }
    });

    it('an UNCERTAIN failure (timeout, network, a 5xx, a connector that threw) keeps the reservation until the lease runs out: no immediate resend, then the retry goes', async () => {
      for (const code of ['TIMEOUT', 'NETWORK', 'HTTP_502', 'HTTP_408', 'CONNECTOR_THREW']) {
        await db.dataSource.getRepository(ConvDeliveryEntity).clear();
        let attempt = 0;
        const connector = new FakeConnector({ onExecute: async () => (++attempt === 1 ? { result: { status: 'failed', failure: 'transient', code }, sent: [] } : { result: { status: 'sent' }, sent: ['m2'] }) });
        rig = buildDeliveryRig(db, { connector, leaseMs: 250 });
        rig.targets.set('test', 'u1', { account: '4242' });
        expect((await rig.registry.deliver(deliverRequest())).status).toBe('failed');
        expect(await rows()).toMatchObject([{ state: 'reserved' }]);
        expect(rig.log.of('conversation.delivery').map((trace) => trace.fields.code)).toEqual(['KEPT_UNCERTAIN']);
        // The core retries at once under the same key: the reservation is still held, nothing is sent.
        expect((await rig.registry.deliver(deliverRequest())).status).toBe('failed');
        expect(connector.executed).toHaveLength(1);
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect((await rig.registry.deliver(deliverRequest())).status).toBe('sent');
        expect(connector.executed).toHaveLength(2);
        expect(await rows()).toMatchObject([{ state: 'delivered', sentRefs: '["m2"]' }]);
      }
    });

    it('two workers reserving the same key at once: exactly one holds it, the other is told to retry later', async () => {
      const other = buildDeliveryRig(db);
      other.targets.set('test', 'u1', { account: '4242' });
      const outcomes = await Promise.allSettled([rig.host.resolve(deliverRequest()), other.host.resolve(deliverRequest())]);
      expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
      const lost = outcomes.find((outcome) => outcome.status === 'rejected');
      expect((lost as PromiseRejectedResult).reason).toBeInstanceOf(DeliveryInFlightError);
      expect(await rows()).toHaveLength(1);
    });

    it('two registries delivering the same key concurrently send ONE message (the loser is a transient failure, then a duplicate)', async () => {
      const slow = new FakeConnector({ onExecute: async () => { await new Promise((resolve) => setTimeout(resolve, 60)); return { result: { status: 'sent' }, sent: ['m1'] }; } });
      const a = buildDeliveryRig(db, { connector: slow });
      const b = buildDeliveryRig(db, { connector: slow });
      for (const peer of [a, b]) peer.targets.set('test', 'u1', { account: '4242' });
      const [ra, rb] = await Promise.all([a.registry.deliver(deliverRequest()), b.registry.deliver(deliverRequest())]);
      expect([ra.status, rb.status].sort()).toEqual(['failed', 'sent']);
      expect(slow.executed).toHaveLength(1);
      expect((await a.registry.deliver(deliverRequest())).status).toBe('duplicate');
      expect(slow.executed).toHaveLength(1);
    });

    it('a reservation whose lease ran out is taken over; the first worker then settles nothing and the second send is a violation', async () => {
      const stale = buildDeliveryRig(db, { leaseMs: 5 });
      stale.targets.set('test', 'u1', { account: '4242' });
      const request = deliverRequest();
      await stale.host.resolve(request);
      await new Promise((resolve) => setTimeout(resolve, 20));
      const takeover = deliverRequest();
      expect(await rig.host.resolve(takeover)).toBeDefined();
      await stale.host.record(request, { channel: 'test', result: { status: 'sent' }, sent: ['late'], handles: [] });
      expect(stale.log.of('conversation.delivery')).toMatchObject([{ outcome: 'violation', fields: { code: 'DUPLICATE_SENT' } }]);
      expect(await rows()).toMatchObject([{ state: 'reserved', sentRefs: '[]' }]);
      await rig.host.record(takeover, { channel: 'test', result: { status: 'sent' }, sent: ['m1'], handles: [] });
      expect(await rows()).toMatchObject([{ state: 'delivered', sentRefs: '["m1"]' }]);
    });

    it('a call that did not reserve (in flight, no target) settles nothing and never releases another worker\'s reservation', async () => {
      const holder = deliverRequest();
      await rig.host.resolve(holder);
      const loser = deliverRequest();
      await expect(rig.host.resolve(loser)).rejects.toBeInstanceOf(DeliveryInFlightError);
      await rig.host.record(loser, { channel: 'test', result: { status: 'failed', failure: 'transient', code: 'HOST_RESOLVE_FAILED' }, sent: [], handles: [] });
      expect(await rows()).toHaveLength(1);
      const stranger = deliverRequest({ recipient: 'nobody' });
      expect(await rig.host.resolve(stranger)).toBeUndefined();
      expect((await rig.registry.deliver(deliverRequest({ recipient: 'nobody' }))).code).toBe('NO_TARGET');
    });

    it('an edit of a delivered key replaces the refs; an edit with nothing delivered is a send', async () => {
      await rig.registry.deliver(deliverRequest());
      const edits: string[][] = [];
      const editing = new FakeConnector();
      (editing as unknown as { edit: unknown }).edit = async (request: { previous: readonly string[] }) => { edits.push([...request.previous]); return { result: { status: 'sent' }, sent: ['m1-edited'] }; };
      rig = buildDeliveryRig(db, { connector: editing });
      rig.targets.set('test', 'u1', { account: '4242' });
      expect((await rig.registry.deliver(deliverRequest({ edit: true }))).status).toBe('sent');
      expect(edits).toEqual([['m1']]);
      expect(await rows()).toMatchObject([{ state: 'delivered', sentRefs: '["m1-edited"]' }]);
      expect((await rig.registry.deliver(deliverRequest({ edit: true, key: 't:fresh' }))).status).toBe('sent');
      expect(await rows()).toHaveLength(2);
    });

    it('stores a handle per card keyed by references, never a raw chat, account or message id; a press resolves only from where it was sent', async () => {
      expect((await rig.registry.deliver(deliverRequest({ buttons: true }))).status).toBe('sent');
      const stored = await handles();
      expect(stored).toHaveLength(1);
      expect(JSON.stringify(stored)).not.toMatch(/4242|9001|bot1\/9001/);
      expect(JSON.stringify(await rows())).not.toContain('4242');
      const { handle, kind, cardRef } = stored[0];
      expect([kind, cardRef]).toEqual(['question', 'ticket-1']);
      const origin = (facts: Record<string, string>) => pressOriginOf({ from: '4242', chat: '9001', message: 'm1', ...facts });
      const resolver = rig.resolver.forChannel('test', 'bot1');
      expect(await resolver.resolve(handle, 0, origin({}))).toEqual({ card: { conversationId: 'q:test:1', kind: 'question', cardRef: 'ticket-1' } });
      for (const wrong of [{ chat: '9002' }, { message: 'm2' }, { from: '4243' }, { message: '' }]) expect(await resolver.resolve(handle, 0, origin(wrong))).toBeUndefined();
      expect(await resolver.resolve('XXXXXXXXXXXX', 0, origin({}))).toBeUndefined();
      expect(await rig.resolver.forChannel('test', 'bot2').resolve(handle, 0, origin({}))).toBeUndefined();
      expect(await rig.resolver.forChannel('other', 'bot1').resolve(handle, 0, origin({}))).toBeUndefined();
    });

    it('Discord: a card sent to `user:<id>` is pressed by that person, from the direct message the connector reported it sent to, and from nowhere else', async () => {
      const [user, dm, message, other] = ['100000000000000002', '100000000000000003', '100000000000000004', '100000000000000009'];
      const connector = new FakeConnector({ channel: 'discord', onExecute: async () => ({ result: { status: 'sent' }, sent: [`${dm}:${message}`] }) });
      rig = buildDeliveryRig(db, { connector });
      rig.bindings.register('discord', DISCORD_PRESS_RULE);
      rig.targets.set('discord', 'u1', { account: `user:${user}`, userId: 7 });
      expect((await rig.registry.deliver(deliverRequest({ channel: 'discord', buttons: true }))).status).toBe('sent');
      const [{ handle, accountRef }] = await handles();
      // The reference of her LINK (`parseIngest`'s sender): what unlinking revokes the cards by.
      expect(accountRef).toBe(rig.keys.refHasher().ref('discord', discordUserRawId(user)));
      const press = (facts: Record<string, string> = {}) => rig.resolver.forChannel('discord', 'bot1').resolve(handle, 0, pressOriginOf({ user, channel: dm, message, ...facts }));
      expect(await press()).toMatchObject({ card: { cardRef: 'ticket-1' } });
      for (const wrong of [{ channel: other }, { user: other }, { message: other }]) expect(await press(wrong)).toBeUndefined();
    });

    it('Discord: a card sent to a salon is pressed by the person it was sent for, there and nowhere else (not in her direct message, not by a friend who sees it)', async () => {
      const [user, dm, salon, message, friend] = ['100000000000000002', '100000000000000003', '100000000000000021', '100000000000000004', '100000000000000005'];
      const connector = new FakeConnector({ channel: 'discord', onExecute: async () => ({ result: { status: 'sent' }, sent: [`${salon}:${message}`] }) });
      rig = buildDeliveryRig(db, { connector });
      rig.bindings.register('discord', DISCORD_PRESS_RULE);
      rig.targets.set('discord', 'u1', { account: `user:${user}`, target: { address: salon }, userId: 7 });
      expect((await rig.registry.deliver(deliverRequest({ channel: 'discord', buttons: true }))).status).toBe('sent');
      const [{ handle, accountRef }] = await handles();
      expect(accountRef).toBe(rig.keys.refHasher().ref('discord', discordUserRawId(user)));
      const press = (facts: Record<string, string> = {}) => rig.resolver.forChannel('discord', 'bot1').resolve(handle, 0, pressOriginOf({ user, channel: salon, message, ...facts }));
      expect(await press()).toMatchObject({ card: { cardRef: 'ticket-1' } });
      for (const wrong of [{ user: friend }, { channel: dm }, { message: '100000000000000009' }]) expect(await press(wrong)).toBeUndefined();
    });

    it('the account is unlinked while its card is on the way: neither buttons nor reply references come back, for a first send and for an edit', async () => {
      const unlinked = async () => void (await db.dataSource.getRepository(ConvDeliveryEntity).clear());
      let during: () => Promise<void> = unlinked;
      const send = async (): Promise<{ result: { status: 'sent' }; sent: string[] }> => (await during(), { result: { status: 'sent' }, sent: ['m1'] });
      const connector = new FakeConnector({ onExecute: send });
      (connector as unknown as { edit: unknown }).edit = send;
      rig = buildDeliveryRig(db, { connector });
      rig.targets.set('test', 'u1', { account: '4242', target: { address: '9001' }, userId: 7, replyRefs: { subject: 'x1' } });
      const refs = () => db.dataSource.getRepository(ConvMessageRefEntity).find();
      expect((await rig.registry.deliver(deliverRequest({ buttons: true }))).status).toBe('sent');
      expect([await rows(), await handles(), await refs()]).toEqual([[], [], []]);
      during = async () => undefined;
      await rig.registry.deliver(deliverRequest({ buttons: true }));
      await db.dataSource.getRepository(ConvCardHandleEntity).clear();
      during = unlinked;
      expect((await rig.registry.deliver(deliverRequest({ buttons: true, edit: true }))).status).toBe('sent');
      expect([await rows(), await handles()]).toEqual([[], []]);
    });

    it('delivers through the instance the resolver names, or the channel default when it names none, and stores the card handle under the instance that served', async () => {
      const bot2 = new FakeConnector({ instance: 'bot2' });
      rig.connectors.unregister('test', 'bot1');
      rig.connectors.register(rig.connector, { default: true });
      rig.connectors.register(bot2);
      rig.targets.set('test', 'named', { account: '5001', target: { address: '9100' }, instance: 'bot2' });
      rig.targets.set('test', 'undirected', { account: '5002', target: { address: '9200' }, instance: '' });
      expect((await rig.registry.deliver(deliverRequest({ recipient: 'named', buttons: true }))).status).toBe('sent');
      expect((await rig.registry.deliver(deliverRequest({ recipient: 'undirected', buttons: true }))).status).toBe('sent');
      expect(bot2.executed).toHaveLength(1);
      expect(rig.connector.executed).toHaveLength(1);
      const stored = await handles();
      expect(stored.map((row) => row.instance).sort()).toEqual(['bot1', 'bot2']);
      expect((await rows()).map((row) => row.instance).sort()).toEqual(['', 'bot2']);
      // A press resolves only through the instance the card was delivered by (the one whose audience signed its buttons).
      const origin = (account: string, chat: string, message: string) => pressOriginOf({ from: account, chat, message });
      const onBot2 = stored.find((row) => row.instance === 'bot2')!;
      const onDefault = stored.find((row) => row.instance === 'bot1')!;
      expect(await rig.resolver.forChannel('test', 'bot2').resolve(onBot2.handle, 0, origin('5001', '9100', 'm1'))).toBeDefined();
      expect(await rig.resolver.forChannel('test', 'bot1').resolve(onBot2.handle, 0, origin('5001', '9100', 'm1'))).toBeUndefined();
      expect(await rig.resolver.forChannel('test', 'bot1').resolve(onDefault.handle, 0, origin('5002', '9200', 'm1'))).toBeDefined();
    });

    it('a target that names an instance nobody registered fails (never delivered through another bot)', async () => {
      rig.targets.set('test', 'ghost', { account: '5003', instance: 'nobody' });
      const result = await rig.registry.deliver(deliverRequest({ recipient: 'ghost' }));
      expect(result.status).toBe('failed');
      expect(rig.connector.executed).toHaveLength(0);
    });

    it('a card handle whose row has expired no longer resolves, even before the purge has deleted it (a live one still does)', async () => {
      await rig.registry.deliver(deliverRequest({ buttons: true }));
      const { handle } = (await handles())[0];
      const origin = pressOriginOf({ from: '4242', chat: '9001', message: 'm1' });
      const resolver = rig.resolver.forChannel('test', 'bot1');
      expect(await resolver.resolve(handle, 0, origin)).toBeDefined();
      await db.dataSource.getRepository(ConvCardHandleEntity).update({ handle }, { expiresAt: Date.now() - 1 });
      expect(await resolver.resolve(handle, 0, origin)).toBeUndefined();
      await db.dataSource.getRepository(ConvCardHandleEntity).update({ handle }, { expiresAt: Date.now() + 60_000 });
      expect(await resolver.resolve(handle, 0, origin)).toBeDefined();
    });

    it('a channel without a press rule stores no handle (and says so); an edited card keeps its handle and takes the new message', async () => {
      rig.targets.set('other', 'u1', { account: '4242', instance: 'x' });
      rig.connectors.registry.register(new FakeConnector({ channel: 'other', instance: 'x' }));
      expect((await rig.registry.deliver(deliverRequest({ channel: 'other', buttons: true }))).status).toBe('sent');
      expect(await handles()).toHaveLength(0);
      expect(rig.log.of('conversation.delivery').some((trace) => trace.fields.code === 'NO_PRESS_RULE')).toBe(true);
      await rig.registry.deliver(deliverRequest({ buttons: true }));
      const before = (await handles())[0];
      await rig.host.record(deliverRequest(), { channel: 'test', result: { status: 'sent' }, sent: [], handles: [] });
      expect((await handles())[0].handle).toBe(before.handle);
    });
  });
}
