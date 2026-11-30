/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The tables of the notification lot on a real database (SQLite and Postgres): preferences, Web Push subscriptions, targets, the in-app box, their migration
// helpers, erasure and retention. Every security rule has a case that fails when the rule is removed.

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { ConversationNotifyError } from '../notifyErrors';
import { ConversationWebPush } from '../ConversationWebPush';
import { type HarnessDatabase } from '../../testing/conversationHarness';
import { browserSubscription, buildNotifyRig, loadCoreOnce, notice, NOON, openNotifyDatabase, vapidPair, type NotifyRig } from './notifyRig.testkit';
import type { OpenDatabase } from '../../testing/conversationHarness';

const refusal = (code: string, field?: string) => expect.objectContaining({ code, ...(field === undefined ? {} : { field }) });

export function describeNotifyServices(name: string, database: () => HarnessDatabase): void {
  describe(`notification services on ${name}`, () => {
    let db: OpenDatabase;
    let rig: NotifyRig;

    beforeEach(async () => {
      await loadCoreOnce();
      db = await openNotifyDatabase(database());
      rig = buildNotifyRig(db);
    });
    afterEach(() => db.close());

    describe('preferences (conv_user_pref)', () => {
      it('no row = the defaults; a save writes one row; partial updates keep the other fields; quiet hours clear with null', async () => {
        expect(await rig.prefs.get(7)).toEqual({ quietHours: null, timezone: 'UTC', criticalBypass: true, routing: null, inappDisplay: 'toast', updatedAt: null });
        expect(await rig.prefs.update(7, { quietHours: { start: '22:00', end: '07:00' }, timezone: 'Europe/Paris' }, 1000)).toEqual({ quietHours: { start: '22:00', end: '07:00' }, timezone: 'Europe/Paris', criticalBypass: true, routing: null, inappDisplay: 'toast', updatedAt: 1000 });
        expect(await rig.prefs.update(7, { criticalBypass: false }, 2000)).toMatchObject({ quietHours: { start: '22:00', end: '07:00' }, timezone: 'Europe/Paris', criticalBypass: false, updatedAt: 2000 });
        expect(await rig.prefs.update(7, { quietHours: null }, 3000)).toMatchObject({ quietHours: null, timezone: 'Europe/Paris', criticalBypass: false });
        expect(await db.dataSource.getRepository('ConvUserPrefEntity').count()).toBe(1);
        expect(rig.log.of('conversation.notify.prefs')).toHaveLength(3);
      });

      it('refuses malformed input before any write (a bound alone, a bad time, an unknown zone, a non-boolean)', async () => {
        for (const patch of [{ quietHours: { start: '22:00' } }, { quietHours: { start: '25:00', end: '07:00' } }, { timezone: 'Mars/Base' }, { criticalBypass: 'yes' }, 'text', null]) {
          await expect(rig.prefs.update(7, patch)).rejects.toEqual(refusal('INVALID_INPUT'));
        }
        await expect(rig.prefs.update(0, {})).rejects.toEqual(refusal('INVALID_INPUT'));
        expect(await db.dataSource.getRepository('ConvUserPrefEntity').count()).toBe(0);
      });

      it('the app port, when it answers, decides quiet hours, bypass and routing; the zone stays the table\'s', async () => {
        const withPort = buildNotifyRig(db, { prefsPort: { deliveryPrefsOf: async () => ({ criticalBypass: false, routing: { info: ['email'] } }) } });
        await withPort.prefs.update(7, { timezone: 'Europe/Paris', quietHours: { start: '01:00', end: '02:00' } });
        expect(await withPort.prefs.deliveryPrefsOf(7)).toEqual({ prefs: { criticalBypass: false, routing: { info: ['email'] } }, timezone: 'Europe/Paris' });
        const failing = buildNotifyRig(db, { prefsPort: { deliveryPrefsOf: async () => { throw new Error('port down'); } } });
        expect((await failing.prefs.deliveryPrefsOf(7)).prefs).toEqual({ criticalBypass: true, quietHours: { start: '01:00', end: '02:00' } });
      });

      it('CX0: saves a routing (each category to channel kinds) and the in-app display, plans with the routing, refuses a malformed one before any write', async () => {
        expect(await rig.prefs.update(7, { routing: { security: ['webpush', 'webpush'], info: [] }, inappDisplay: 'browser' }, 1000)).toMatchObject({ routing: { security: ['webpush'], info: [] }, inappDisplay: 'browser' });
        expect((await rig.prefs.deliveryPrefsOf(7)).prefs.routing).toEqual({ security: ['webpush'], info: [] });
        const malformed = [{ routing: { approval: [] } }, { routing: { security: [] } }, { routing: { other: ['webpush'] } }, { routing: { info: ['Web Push'] } }, { routing: [] }, { routing: { info: 'webpush' } }, { inappDisplay: 'popup' }];
        for (const patch of malformed) await expect(rig.prefs.update(8, patch)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
        expect(await rig.prefs.get(8)).toMatchObject({ routing: null, inappDisplay: 'toast', updatedAt: null });
        expect((await rig.prefs.update(7, { routing: null }, 2000)).routing).toBeNull();
        const base = { quietStart: null, quietEnd: null, timezone: 'UTC', criticalBypass: true, updatedAt: 1 };
        const counts = await rig.migration.importUserPrefs([{ ...base, userId: 8, routing: { approval: ['webpush'] }, inappDisplay: 'browser' }, { ...base, userId: 9, routing: { approval: [] } }, { ...base, userId: 3, inappDisplay: 'popup' as never }]);
        expect(counts).toMatchObject({ source: 3, copied: 1, skipped: 2, consistent: true });
        expect(await rig.prefs.get(8)).toMatchObject({ routing: { approval: ['webpush'] }, inappDisplay: 'browser' });
      });

      it('imports one row per person: the latest wins, conflicts counted, a person who has a row keeps it, malformed skipped; a re-run copies nothing', async () => {
        await rig.prefs.update(9, { timezone: 'Europe/Paris' }, 5000);
        const rows = [
          { userId: 7, quietStart: '22:00', quietEnd: '07:00', timezone: 'Europe/Paris', criticalBypass: true, updatedAt: 100 },
          { userId: 7, quietStart: '23:00', quietEnd: '06:00', timezone: 'America/New_York', criticalBypass: false, updatedAt: 200 },
          { userId: 8, quietStart: null, quietEnd: null, timezone: 'UTC', criticalBypass: true, updatedAt: 300 },
          { userId: 9, quietStart: null, quietEnd: null, timezone: 'Asia/Tokyo', criticalBypass: true, updatedAt: 400 },
          { userId: 3, quietStart: '22:00', quietEnd: null, timezone: 'UTC', criticalBypass: true, updatedAt: 1 },
          { userId: -1, quietStart: null, quietEnd: null, timezone: 'UTC', criticalBypass: true, updatedAt: 1 },
        ];
        const counts = await rig.migration.importUserPrefs(rows);
        expect(counts).toEqual({ source: 6, copied: 2, present: 2, skipped: 2, conflicts: 1, consistent: true });
        expect(await rig.prefs.get(7)).toMatchObject({ quietHours: { start: '23:00', end: '06:00' }, timezone: 'America/New_York', criticalBypass: false, updatedAt: 200 });
        expect((await rig.prefs.get(9)).timezone).toBe('Europe/Paris');
        expect(await rig.migration.importUserPrefs(rows)).toEqual({ source: 6, copied: 0, present: 4, skipped: 2, conflicts: 1, consistent: true });
        expect(rig.log.of('conversation.notify.migration')[0]).toMatchObject({ outcome: 'ok', fields: { what: 'prefs', source: 6, copied: 2, present: 2, skipped: 2, conflicts: 1 } });
      });

      it('forgets only the account\'s row', async () => {
        await rig.prefs.update(7, { criticalBypass: false });
        await rig.prefs.update(8, { criticalBypass: false });
        expect(await rig.prefs.forgetUser(7)).toBe(1);
        expect((await rig.prefs.get(8)).updatedAt).not.toBeNull();
        expect((await rig.prefs.get(7)).updatedAt).toBeNull();
      });
    });

    describe('web push subscriptions (conv_webpush_subscription)', () => {
      it('stores a valid subscription for the person, turns their webpush channel on once, and answers the VAPID public key', async () => {
        expect(rig.webpush.available()).toBe(true);
        expect(await rig.webpush.publicKey()).toBe(rig.options.webpush?.publicKey);
        expect(await rig.userChannels.get(7, 'webpush')).toBeNull();
        expect(await rig.webpush.subscribe(7, browserSubscription('a'), 1000)).toEqual({ subscriptions: 1 });
        expect(await rig.userChannels.get(7, 'webpush')).toMatchObject({ enabled: true });
        await rig.userChannels.setEnabled(7, 'webpush', false);
        await rig.webpush.subscribe(7, browserSubscription('b'), 2000);
        expect(await rig.userChannels.get(7, 'webpush')).toMatchObject({ enabled: false });
        expect((await rig.webpush.listFor(7)).map((sub) => sub.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/a', 'https://fcm.googleapis.com/fcm/send/b']);
        expect(rig.log.of('conversation.notify.webpush').map((record) => record.fields.action)).toEqual(['subscribed', 'subscribed']);
      });

      it('with a key source: the public key is the source\'s each time; no pair (or a failing source) = unavailable, nothing stored', async () => {
        let pair: { publicKey: string; secretRef: string } | null = null;
        const failing = { current: async () => Promise.reject(new Error('store down')) };
        const dynamic = new ConversationWebPush(rig.repos.subs, rig.userChannels, rig.log, rig.options, { current: async () => pair });
        expect(await dynamic.publicKey()).toBeNull();
        await expect(dynamic.subscribe(7, browserSubscription('a'), 1000)).rejects.toMatchObject({ code: 'CHANNEL_UNAVAILABLE' });
        expect(await rig.repos.subs.count()).toBe(0);
        pair = { publicKey: vapidPair().publicKey, secretRef: 'r2' };
        expect(await dynamic.publicKey()).toBe(pair.publicKey);
        expect(await dynamic.subscribe(7, browserSubscription('a'), 1000)).toEqual({ subscriptions: 1 });
        expect(await new ConversationWebPush(rig.repos.subs, rig.userChannels, rig.log, rig.options, failing).publicKey()).toBeNull();
      });

      it('takes the keys either flat or under keys (the browser\'s toJSON), and refuses a foreign host, http, bad keys, junk', async () => {
        const sub = browserSubscription('c');
        await rig.webpush.subscribe(7, { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth }, userAgent: 'x'.repeat(500) });
        expect((await rig.repos.subs.findOneByOrFail({ endpoint: sub.endpoint })).userAgent).toHaveLength(256);
        const bad: unknown[] = [
          { ...browserSubscription(), endpoint: 'https://evil.example.org/push/1' },
          { ...browserSubscription(), endpoint: 'http://fcm.googleapis.com/fcm/send/1' },
          { ...browserSubscription(), endpoint: 'https://127.0.0.1/push' },
          { ...browserSubscription(), p256dh: 'AAAA' },
          { ...browserSubscription(), auth: 'AAAA' },
          { endpoint: 12 },
          'text',
          null,
        ];
        for (const input of bad) await expect(rig.webpush.subscribe(8, input)).rejects.toEqual(refusal('INVALID_INPUT'));
        expect(await rig.webpush.count(8)).toBe(0);
      });

      it('is refused when the channel is not configured, and past the per-person limit (an endpoint already theirs is refreshed, not counted twice)', async () => {
        const unconfigured = buildNotifyRig(db, { notify: { webpush: undefined } });
        (unconfigured.options as { webpush: unknown }).webpush = null;
        await expect(unconfigured.webpush.subscribe(7, browserSubscription())).rejects.toEqual(refusal('CHANNEL_UNAVAILABLE'));
        const limited = buildNotifyRig(db, { notify: { maxSubscriptionsPerUser: 2 } });
        await limited.webpush.subscribe(7, browserSubscription('1'));
        await limited.webpush.subscribe(7, browserSubscription('2'));
        await expect(limited.webpush.subscribe(7, browserSubscription('3'))).rejects.toEqual(refusal('LIMIT_REACHED'));
        expect(await limited.webpush.subscribe(7, { ...browserSubscription('x'), endpoint: 'https://fcm.googleapis.com/fcm/send/1' })).toEqual({ subscriptions: 2 });
        expect(await limited.webpush.subscribe(8, browserSubscription('4'))).toEqual({ subscriptions: 1 });
      });

      it('a browser that subscribes under another account MOVES to it (one browser, one person); the endpoint stays one row', async () => {
        const sub = browserSubscription('shared');
        await rig.webpush.subscribe(7, sub);
        expect(await rig.webpush.subscribe(8, sub)).toEqual({ subscriptions: 1 });
        expect(await rig.webpush.count(7)).toBe(0);
        expect(await rig.repos.subs.count({ where: { endpoint: sub.endpoint } })).toBe(1);
        expect(rig.log.of('conversation.notify.webpush').map((record) => record.fields.action)).toEqual(['subscribed', 'moved']);
      });

      it('a known endpoint posted WITHOUT the stored keys is never moved: refused like a malformed endpoint (no existence leaked), traced move-refused, the row untouched', async () => {
        const mine = browserSubscription('victim');
        await rig.webpush.subscribe(7, mine);
        const other = browserSubscription('other');
        const forged = [{ ...mine, auth: other.auth }, { ...mine, p256dh: other.p256dh }, { ...mine, p256dh: other.p256dh, auth: other.auth }];
        for (const body of forged) await expect(rig.webpush.subscribe(8, body)).rejects.toEqual(refusal('INVALID_INPUT', 'endpoint'));
        // The answer is the one of a malformed endpoint: same code and field.
        await expect(rig.webpush.subscribe(8, { ...other, endpoint: 'https://evil.example.org/x' })).rejects.toEqual(refusal('INVALID_INPUT', 'endpoint'));
        expect(await rig.repos.subs.findOneByOrFail({ endpoint: mine.endpoint })).toMatchObject({ userId: 7, p256dh: mine.p256dh, auth: mine.auth });
        expect(await rig.webpush.count(8)).toBe(0);
        expect(rig.log.of('conversation.notify.webpush').filter((record) => record.fields.action === 'move-refused')).toHaveLength(3);
        expect(JSON.stringify(rig.log.records)).not.toContain(mine.endpoint);
        // The owner can still refresh their own row with new keys; the browser that holds the keys can still move.
        await rig.webpush.subscribe(7, { ...mine, auth: other.auth });
        expect(await rig.repos.subs.findOneByOrFail({ endpoint: mine.endpoint })).toMatchObject({ userId: 7, auth: other.auth });
        expect(await rig.webpush.subscribe(8, { ...mine, auth: other.auth })).toEqual({ subscriptions: 1 });
        expect(await rig.repos.subs.findOneByOrFail({ endpoint: mine.endpoint })).toMatchObject({ userId: 8 });
      });

      it('a move counts against the new owner\'s limit', async () => {
        const limited = buildNotifyRig(db, { notify: { maxSubscriptionsPerUser: 1 } });
        const sub = browserSubscription('a');
        await limited.webpush.subscribe(7, sub);
        await limited.webpush.subscribe(8, browserSubscription('b'));
        await expect(limited.webpush.subscribe(8, sub)).rejects.toEqual(refusal('LIMIT_REACHED'));
        expect(await limited.webpush.count(7)).toBe(1);
      });

      it('unsubscribes only the caller\'s own endpoint: a stranger\'s or an unknown one is untouched and answers the same', async () => {
        const mine = browserSubscription('mine');
        const theirs = browserSubscription('theirs');
        await rig.webpush.subscribe(7, mine);
        await rig.webpush.subscribe(8, theirs);
        expect(await rig.webpush.unsubscribe(7, theirs.endpoint)).toEqual({ subscriptions: 1 });
        expect(await rig.webpush.unsubscribe(7, 'https://fcm.googleapis.com/fcm/send/unknown')).toEqual({ subscriptions: 1 });
        expect(await rig.webpush.count(8)).toBe(1);
        expect(await rig.webpush.unsubscribe(7, mine.endpoint)).toEqual({ subscriptions: 0 });
        await expect(rig.webpush.unsubscribe(7, 12)).rejects.toEqual(refusal('INVALID_INPUT', 'endpoint'));
      });

      it('imports by endpoint: copied once, present never overwritten (whoever owns it), malformed skipped; counts consistent; the keys are never traced', async () => {
        const existing = browserSubscription('e');
        await rig.webpush.subscribe(9, existing);
        const fresh = browserSubscription('f');
        const rows = [
          { userId: 7, ...fresh, createdAt: 123, lastUsedAt: 456 },
          { userId: 8, ...existing },
          { userId: 7, ...browserSubscription('g'), p256dh: 'bad' },
          { userId: 0, ...browserSubscription('h') },
        ];
        expect(await rig.migration.importWebPushSubscriptions(rows)).toEqual({ source: 4, copied: 1, present: 1, skipped: 2, consistent: true });
        expect(await rig.repos.subs.findOneByOrFail({ endpoint: fresh.endpoint })).toMatchObject({ userId: 7, createdAt: 123, lastUsedAt: 456 });
        expect((await rig.repos.subs.findOneByOrFail({ endpoint: existing.endpoint })).userId).toBe(9);
        expect(await rig.migration.importWebPushSubscriptions(rows)).toMatchObject({ copied: 0, present: 2, skipped: 2 });
        expect(JSON.stringify(rig.log.records)).not.toContain(fresh.auth);
        expect(JSON.stringify(rig.log.records)).not.toContain('fcm.googleapis.com');
      });

      it('forgets only the account\'s subscriptions', async () => {
        await rig.webpush.subscribe(7, browserSubscription('1'));
        await rig.webpush.subscribe(8, browserSubscription('2'));
        expect(await rig.webpush.forgetUser(7)).toBe(1);
        expect(await rig.webpush.count(8)).toBe(1);
      });
    });

    describe('targets (conv_notify_target)', () => {
      it('keeps a verified e-mail and a webhook with the REFERENCE of its key; an http or credentialed URL is refused for a user, http allowed for an administrator', async () => {
        await rig.targets.setEmail(7, ' Me@Example.ORG ');
        expect(await rig.targets.get(7, 'email')).toEqual({ channel: 'email', address: 'me@example.org', secretRef: null, verified: true });
        await rig.targets.setWebhook(7, 'https://hooks.example.org/in', 'whk-ref', { admin: false });
        expect(await rig.targets.get(7, 'webhook')).toMatchObject({ address: 'https://hooks.example.org/in', secretRef: 'whk-ref', verified: false });
        for (const url of ['http://hooks.example.org/in', 'https://u:p@hooks.example.org/in', 'ftp://x.example.org', 12]) await expect(rig.targets.setWebhook(7, url, 'r', { admin: false })).rejects.toEqual(refusal('INVALID_INPUT'));
        await expect(rig.targets.setWebhook(7, 'https://hooks.example.org/in', 'bad ref!', { admin: false })).rejects.toEqual(refusal('INVALID_INPUT'));
        await rig.targets.setWebhook(7, 'http://10.0.0.5/in', 'whk-ref', { admin: true });
        expect(await rig.targets.get(7, 'webhook')).toMatchObject({ address: 'http://10.0.0.5/in' });
        await expect(rig.targets.setEmail(7, 'not an address')).rejects.toEqual(refusal('INVALID_INPUT'));
        expect(await db.dataSource.getRepository('ConvNotifyTargetEntity').count()).toBe(2);
      });

      it('imports e-mail only when verified, webhooks with their secret reference; never overwrites; counts consistent', async () => {
        await rig.targets.setEmail(9, 'nine@example.org');
        const rows = [
          { userId: 7, channel: 'email', address: 'seven@example.org', verified: true },
          { userId: 8, channel: 'email', address: 'eight@example.org', verified: false },
          { userId: 7, channel: 'webhook', address: 'https://hooks.example.org/a', secretRef: 'ref-a', verified: true },
          { userId: 9, channel: 'email', address: 'other@example.org', verified: true },
          { userId: 7, channel: 'telegram', address: 'x', verified: true },
        ];
        expect(await rig.migration.importChannelTargets(rows)).toEqual({ source: 5, copied: 2, present: 1, skipped: 2, consistent: true });
        expect((await rig.targets.get(9, 'email'))?.address).toBe('nine@example.org');
        expect(await rig.targets.get(7, 'webhook')).toMatchObject({ secretRef: 'ref-a' });
        expect(await rig.targets.get(8, 'email')).toBeNull();
      });
    });

    describe('in-app box (conv_notice)', () => {
      it('stores one entry per person, deduplicated by dedupKey per person (another person with the same key gets theirs), and lists newest first with the unread count', async () => {
        const first = await rig.inbox.store(7, notice({ dedupKey: 'k1', title: { key: 'a.b', params: { n: 1 } } }), 1000);
        expect(first.stored).toBe(true);
        const again = await rig.inbox.store(7, notice({ dedupKey: 'k1' }), 2000);
        expect(again).toEqual({ id: first.id, stored: false });
        expect((await rig.inbox.store(8, notice({ dedupKey: 'k1' }), 2000)).stored).toBe(true);
        await rig.inbox.store(7, notice({ url: '/p/1', body: { raw: 'body' }, data: { project: 'p1', n: 2 } }), 3000);
        await rig.inbox.store(7, notice(), 4000);
        const listed = await rig.inbox.list(7);
        expect(listed.unread).toBe(3);
        expect(listed.notices.map((entry) => entry.createdAt)).toEqual([4000, 3000, 1000]);
        expect(listed.notices[1]).toMatchObject({ url: '/p/1', body: { raw: 'body' }, data: { project: 'p1', n: 2 }, category: 'info', priority: 'normal', read: false });
        expect(listed.notices[2].title).toEqual({ key: 'a.b', params: { n: 1 } });
        expect((await rig.inbox.list(8)).notices).toHaveLength(1);
      });

      it('reads (acknowledges) only the caller\'s own entry: a stranger\'s, an unknown id and a non-UUID are the same NOT_FOUND; reading twice changes nothing', async () => {
        const { id } = await rig.inbox.store(7, notice({ category: 'security' }), 1000);
        for (const asked of [[8, id], [7, '00000000-0000-4000-8000-000000000000'], [7, 'not-a-uuid'], [7, 12]] as const) {
          await expect(rig.inbox.markRead(asked[0], asked[1], 2000)).rejects.toEqual(refusal('NOT_FOUND'));
        }
        expect((await rig.inbox.list(7)).unread).toBe(1);
        expect(await rig.inbox.markRead(7, id, 2000)).toMatchObject({ id, read: true });
        await rig.inbox.markRead(7, id.toUpperCase(), 9000);
        expect((await rig.repos.notices.findOneByOrFail({ id })).readAt).toBe(2000);
        expect((await rig.inbox.list(7, { unreadOnly: true })).notices).toHaveLength(0);
        expect(rig.log.of('conversation.notify.inbox')).toHaveLength(1);
      });

      it('tells the person\'s open tabs (the id only, to that person only) when a notice is stored or read; a stream that fails never fails the write', async () => {
        const { id } = await rig.inbox.store(7, notice({ title: { raw: 'Secret words' } }), 1000);
        await rig.inbox.store(7, notice({ dedupKey: 'd' }), 2000);
        await rig.inbox.store(7, notice({ dedupKey: 'd' }), 3000);
        await rig.inbox.markRead(7, id, 4000);
        await rig.inbox.markRead(7, id, 5000);
        expect(rig.stream.published.map((entry) => [entry.topic, entry.event.type, entry.audience])).toEqual([
          ['conversation.notices', 'notice.created', { userId: 7 }],
          ['conversation.notices', 'notice.created', { userId: 7 }],
          ['conversation.notices', 'notice.read', { userId: 7 }],
        ]);
        expect(JSON.stringify(rig.stream.published)).not.toContain('Secret words');
        rig.stream.failing = true;
        await expect(rig.inbox.store(8, notice(), 6000)).resolves.toMatchObject({ stored: true });
        expect((await rig.inbox.list(8)).notices).toHaveLength(1);
      });

      it('keeps the newest maxNoticesPerUser entries of a person only (entries older than an hour)', async () => {
        const small = buildNotifyRig(db, { notify: { maxNoticesPerUser: 10 } });
        const step = 2 * 3_600_000;
        for (let i = 1; i <= 13; i += 1) await small.inbox.store(7, notice({ title: { raw: `n${i}` } }), i * step);
        await small.inbox.store(8, notice(), 1);
        const kept = await small.inbox.list(7);
        expect(kept.notices).toHaveLength(10);
        expect(kept.notices[9].createdAt).toBe(4 * step);
        expect((await small.inbox.list(8)).notices).toHaveLength(1);
      });

      it('never prunes an entry created in the last hour: the caps count it (a burst cannot erase its own count)', async () => {
        const small = buildNotifyRig(db, { notify: { maxNoticesPerUser: 10 } });
        for (let i = 0; i < 14; i += 1) {
          const { id } = await small.inbox.store(7, notice({ dedupKey: `b${i}` }), NOON + i);
          await small.inbox.recordExternalSent(id);
        }
        expect((await small.inbox.list(7)).notices).toHaveLength(14);
        expect(await small.inbox.externalCounts(7, ['info', 'security'], NOON - 1)).toEqual({ group: 14, all: 14, app: 14 });
        // An hour later the next store shrinks the box to its bound, the newest first.
        await small.inbox.store(7, notice({ dedupKey: 'later' }), NOON + 2 * 3_600_000);
        expect((await small.inbox.list(7)).notices).toHaveLength(10);
        expect((await small.inbox.list(7)).notices[0].createdAt).toBe(NOON + 2 * 3_600_000);
      });

      it('counts the external deliveries of the last hour by group (approvals; info and security), per person and for the app', async () => {
        const a = await rig.inbox.store(7, notice({ category: 'approval' }), NOON);
        const b = await rig.inbox.store(7, notice({ category: 'info' }), NOON);
        const c = await rig.inbox.store(8, notice({ category: 'security' }), NOON);
        const old = await rig.inbox.store(7, notice({ category: 'info' }), NOON - 2 * 3_600_000);
        for (const id of [a.id, b.id, b.id, c.id, old.id]) await rig.inbox.recordExternalSent(id);
        expect(await rig.inbox.externalCounts(7, ['approval'], NOON - 3_600_000)).toEqual({ group: 1, all: 3, app: 4 });
        expect(await rig.inbox.externalCounts(7, ['info', 'security'], NOON - 3_600_000)).toEqual({ group: 2, all: 3, app: 4 });
        expect(await rig.inbox.externalCounts(9, ['info'], NOON - 3_600_000)).toEqual({ group: 0, all: 0, app: 4 });
      });

      it('retention: the daily purge deletes entries older than the retention only', async () => {
        const days = 86_400_000;
        await rig.inbox.store(7, notice({ title: { raw: 'old' } }), NOON - 100 * days);
        await rig.inbox.store(7, notice({ title: { raw: 'fresh' } }), NOON - 10 * days);
        expect(await rig.maintenance.purge(NOON)).toEqual({ notices: 1 });
        expect((await rig.inbox.list(7)).notices.map((entry) => entry.title)).toEqual([{ raw: 'fresh' }]);
        expect(rig.log.of('conversation.notify.purge')).toMatchObject([{ outcome: 'ok', fields: { notices: 1 } }]);
      });
    });

    describe('account erasure', () => {
      it('deletes the account\'s box, preferences, subscriptions and targets, and nobody else\'s', async () => {
        for (const userId of [7, 8]) {
          await rig.inbox.store(userId, notice(), NOON);
          await rig.prefs.update(userId, { criticalBypass: false });
          await rig.webpush.subscribe(userId, browserSubscription(`u${userId}`));
          await rig.targets.setEmail(userId, `u${userId}@example.org`);
        }
        await rig.erasure.onAccountErased(7);
        expect((await rig.inbox.list(7)).notices).toHaveLength(0);
        expect((await rig.prefs.get(7)).updatedAt).toBeNull();
        expect(await rig.webpush.count(7)).toBe(0);
        expect(await rig.targets.get(7, 'email')).toBeNull();
        expect((await rig.inbox.list(8)).notices).toHaveLength(1);
        expect((await rig.prefs.get(8)).updatedAt).not.toBeNull();
        expect(await rig.webpush.count(8)).toBe(1);
        expect(await rig.targets.get(8, 'email')).not.toBeNull();
        await rig.erasure.onAccountErased(7);
      });

      it('declares every user_id column of the lot to the account purge (delete, never null)', async () => {
        const { CONVERSATION_NOTIFY_PURGE_COLUMN_RULES } = await import('../ConversationNotifyErasure');
        expect(CONVERSATION_NOTIFY_PURGE_COLUMN_RULES.map((rule) => `${rule.table}.${rule.column}:${rule.action}`).sort()).toEqual([
          'conv_notice.user_id:delete',
          'conv_notify_target.user_id:delete',
          'conv_user_pref.user_id:delete',
          'conv_webpush_subscription.user_id:delete',
        ]);
        const { CONVERSATION_NOTIFY_ENTITIES } = await import('../notifyEntities');
        const tables = CONVERSATION_NOTIFY_ENTITIES.map((entity) => db.dataSource.getMetadata(entity).tableName).sort();
        expect(tables).toEqual(['conv_notice', 'conv_notify_target', 'conv_user_pref', 'conv_webpush_subscription']);
        for (const entity of CONVERSATION_NOTIFY_ENTITIES) expect(db.dataSource.getMetadata(entity).columns.some((column) => column.databaseName === 'user_id')).toBe(true);
      });
    });

    it('a ConversationNotifyError carries a code and never a value', () => {
      const error = new ConversationNotifyError('INVALID_INPUT', 'timezone');
      expect([error.code, error.field, error.message]).toEqual(['INVALID_INPUT', 'timezone', 'INVALID_INPUT']);
    });
  });
}
