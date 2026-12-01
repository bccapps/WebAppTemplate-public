/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// `ConversationNotifier` end to end on a real database (SQLite and Postgres) with the real WASM core (`planDelivery`, `project`) and fake connectors: the box is always
// written, quiet hours and preferences, `approval` / `security` never silenced, `critical`, the hourly caps, the reservation (one delivery per channel and key, two workers),
// the hand-off of the target, the trust level of a webhook, a gone subscription, the refusals.

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ConvDeliveryEntity } from '../../entities/ConvDeliveryEntity';
import type { DeliveryPlanEntry } from '../../core/types';
import type { OpenDatabase, HarnessDatabase } from '../../testing/conversationHarness';
import { deliveryKeyOf } from '../ConversationNotifier';
import { NOTIFY_MAX_RECIPIENTS } from '../ConversationNotifier';
import { buildNotifyRig, loadCoreOnce, makeReady, notice, NIGHT, NOON, openNotifyDatabase, type NotifyRig } from './notifyRig.testkit';

const QUIET = { quietHours: { start: '22:00', end: '07:00' }, timezone: 'UTC' };
const HOUR = 3_600_000;

export function describeNotifier(name: string, database: () => HarnessDatabase): void {
  describe(`ConversationNotifier on ${name}`, () => {
    let db: OpenDatabase;
    let rig: NotifyRig;
    const executed = () => [rig.fakes.webpush, rig.fakes.email, rig.fakes.webhookUser, rig.fakes.webhookAdmin].flatMap((fake) => fake.executed.map(() => fake.channel));
    /** The outcome of each channel of the first recipient (`reason` of a skip or a failure, else the status); `only` keeps the channels a case is about. */
    const statuses = (results: Awaited<ReturnType<NotifyRig['notifier']['notify']>>, only: readonly string[] = ['webpush', 'email', 'webhook']) =>
      Object.fromEntries(results[0].external.filter((outcome) => only.includes(outcome.kind)).map((outcome) => [outcome.kind, outcome.reason ?? outcome.status]));

    beforeEach(async () => {
      await loadCoreOnce();
      db = await openNotifyDatabase(database());
      rig = buildNotifyRig(db);
    });
    afterEach(() => db.close());

    it('writes the box entry for every active recipient and delivers on every ready, enabled channel (webpush to each browser), with user_id on the delivery rows', async () => {
      await makeReady(rig, 7, ['webpush', 'email', 'webhook']);
      await rig.webpush.subscribe(7, (await import('./notifyRig.testkit')).browserSubscription('second'));
      const [result] = await rig.notifier.notify(notice({ title: { raw: 'Deployed' }, url: '/p/1' }), [7], { now: NOON });
      expect(result).toMatchObject({ userId: 7, inbox: 'stored' });
      expect(result.external.map((outcome) => `${outcome.kind}:${outcome.status}`).sort()).toEqual(['email:sent', 'webhook:sent', 'webpush:sent', 'webpush:sent']);
      expect(rig.fakes.webpush.executed).toHaveLength(2);
      expect(new Set(rig.fakes.webpush.executed.map((request) => request.key)).size).toBe(2);
      expect(rig.fakes.webhookUser.executed).toHaveLength(1);
      expect(rig.fakes.webhookAdmin.executed).toHaveLength(0);
      expect(rig.fakes.email.executed[0].target.address).toBe('user7@example.org');
      expect(rig.fakes.email.executed[0].plan.chunks.join(' ')).toContain('Deployed');
      const rows = await rig.repos.deliveries.find();
      expect(rows).toHaveLength(4);
      expect(new Set(rows.map((row) => row.userId))).toEqual(new Set([7]));
      expect(rows.every((row) => row.state === 'delivered')).toBe(true);
      expect((await rig.inbox.list(7)).notices).toHaveLength(1);
      expect(await rig.repos.notices.findOneByOrFail({ id: result.noticeId as string })).toMatchObject({ externalSent: 4 });
    });

    it('an info notice in the quiet hours reaches the box only; the same notice outside them is delivered', async () => {
      await makeReady(rig, 7, ['webpush', 'email']);
      await rig.prefs.update(7, QUIET);
      const night = await rig.notifier.notify(notice(), [7], { now: NIGHT });
      expect(night[0].inbox).toBe('stored');
      expect(statuses(night, ['webpush', 'email'])).toEqual({ webpush: 'QUIET_HOURS', email: 'QUIET_HOURS' });
      expect(executed()).toEqual([]);
      const noon = await rig.notifier.notify(notice(), [7], { now: NOON });
      expect(statuses(noon, ['webpush', 'email'])).toEqual({ webpush: 'sent', email: 'sent' });
    });

    it('approval and security are NEVER silenced by quiet hours, whatever the preferences', async () => {
      await makeReady(rig, 7, ['webpush', 'email']);
      await rig.prefs.update(7, { ...QUIET, criticalBypass: false });
      for (const category of ['approval', 'security'] as const) {
        const result = await rig.notifier.notify(notice({ category, dedupKey: `k-${category}` }), [7], { now: NIGHT });
        expect(statuses(result, ['webpush', 'email'])).toEqual({ webpush: 'sent', email: 'sent' });
      }
      expect(executed()).toHaveLength(4);
      // The core's own plan let them through: the safety net had nothing to override.
      expect(rig.log.of('conversation.notify.muted')).toEqual([]);
    });

    it('a critical info notice passes the quiet hours only when the person allows it (criticalBypass)', async () => {
      await makeReady(rig, 7, ['email']);
      await rig.prefs.update(7, { ...QUIET, criticalBypass: true });
      expect(statuses(await rig.notifier.notify(notice({ priority: 'critical', dedupKey: 'c1' }), [7], { now: NIGHT }), ['email'])).toEqual({ email: 'sent' });
      await rig.prefs.update(7, { criticalBypass: false });
      expect(statuses(await rig.notifier.notify(notice({ priority: 'critical', dedupKey: 'c2' }), [7], { now: NIGHT }), ['email'])).toEqual({ email: 'QUIET_HOURS' });
    });

    it('the person\'s time zone decides what night is', async () => {
      await makeReady(rig, 7, ['email']);
      // 23:30 UTC is 08:30 the next day in Tokyo: not quiet there.
      await rig.prefs.update(7, { ...QUIET, timezone: 'Asia/Tokyo' });
      expect(statuses(await rig.notifier.notify(notice(), [7], { now: NIGHT }), ['email'])).toEqual({ email: 'sent' });
    });

    it('safety net: a planner that silences a security or approval notice for quiet hours is overridden, delivered and reported (conversation.notify.muted)', async () => {
      // A planner that silences everything for quiet hours (what the core never does), on the channels that are enabled and able to send.
      const muting = (input: { channels: Array<{ kind: string; ready: boolean; enabled: boolean }> }): DeliveryPlanEntry[] => input.channels.filter((channel) => channel.ready && channel.enabled).map((channel) => ({ type: 'skip', kind: channel.kind, code: 'QUIET_HOURS' }));
      const bad = buildNotifyRig(db, { planner: muting as never });
      await makeReady(bad, 7, ['email']);
      const secure = await bad.notifier.notify(notice({ category: 'security' }), [7], { now: NIGHT });
      expect(secure[0].external).toMatchObject([{ kind: 'email', status: 'sent' }]);
      expect(bad.log.of('conversation.notify.muted')).toMatchObject([{ outcome: 'violation', fields: { kind: 'email', category: 'security' } }]);
      const info = await bad.notifier.notify(notice({ category: 'info' }), [7], { now: NIGHT });
      expect(info[0].external).toMatchObject([{ kind: 'email', status: 'skipped', reason: 'QUIET_HOURS' }]);
      expect(bad.log.of('conversation.notify.muted')).toHaveLength(1);
    });

    it('a channel the person switched off, an administrator turned off, or that cannot send (no subscription, no address) is skipped with the planner\'s code', async () => {
      await makeReady(rig, 7, ['email', 'webhook']);
      await rig.userChannels.setEnabled(7, 'email', false);
      await db.dataSource.getRepository('ConvUserChannelEntity').update({ userId: 7, channel: 'webhook' }, { adminDisabled: true });
      const result = await rig.notifier.notify(notice(), [7], { now: NOON });
      expect(statuses(result)).toEqual({ email: 'DISABLED', webhook: 'ADMIN_DISABLED', webpush: 'DISABLED' });
      await rig.userChannels.setEnabled(7, 'webpush', true);
      expect(statuses(await rig.notifier.notify(notice({ dedupKey: 'again' }), [7], { now: NOON })).webpush).toBe('NOT_LINKED');
      expect(executed()).toEqual([]);
    });

    it('caps a person\'s external deliveries per hour and group; the caps count only what was sent', async () => {
      const capped = buildNotifyRig(db, { notify: { quota: { userPerHour: 2 } } });
      await makeReady(capped, 7, ['email']);
      const outcomes: string[] = [];
      for (let i = 0; i < 4; i += 1) outcomes.push(statuses(await capped.notifier.notify(notice({ dedupKey: `n${i}` }), [7], { now: NOON + i }))['email']);
      expect(outcomes).toEqual(['sent', 'sent', 'CAPPED', 'CAPPED']);
      // The approval group has its own count.
      expect(statuses(await capped.notifier.notify(notice({ category: 'approval' }), [7], { now: NOON + 10 }))['email']).toBe('sent');
      // An hour later the window has moved on.
      expect(statuses(await capped.notifier.notify(notice({ dedupKey: 'later' }), [7], { now: NOON + 2 * HOUR }))['email']).toBe('sent');
    });

    it('a security notice is NOT silenced by the caps of ordinary notices: 31 info notices exhaust the person\'s 30 per hour, the security one still goes out (traced cap-overridden); an approval keeps its group', async () => {
      await makeReady(rig, 7, ['email']);
      const outcomes: string[] = [];
      for (let i = 0; i < 31; i += 1) outcomes.push(statuses(await rig.notifier.notify(notice({ dedupKey: `i${i}` }), [7], { now: NOON + i }), ['email'])['email']);
      expect(outcomes.slice(29)).toEqual(['sent', 'CAPPED']);
      const secure = await rig.notifier.notify(notice({ category: 'security', dedupKey: 's1' }), [7], { now: NOON + 40 });
      expect(secure[0].external.filter((outcome) => outcome.kind === 'email')).toMatchObject([{ kind: 'email', status: 'sent' }]);
      expect(rig.log.of('conversation.notify.cap-overridden')).toMatchObject([{ outcome: 'info', fields: { kind: 'email', category: 'security' } }]);
      expect(rig.log.of('conversation.notify.muted')).toEqual([]);
      // Another ordinary notice is still capped (the override is for security only).
      expect(statuses(await rig.notifier.notify(notice({ dedupKey: 'i-late' }), [7], { now: NOON + 50 }), ['email'])['email']).toBe('CAPPED');
    });

    it('a security notice is capped only past the absolute ceiling (criticalPerHour, every category counted); the app cap does not silence it either', async () => {
      const tight = buildNotifyRig(db, { notify: { quota: { userPerHour: 1, criticalPerHour: 4, appPerHour: 3 } } });
      await makeReady(tight, 7, ['email']);
      const run = async (category: 'info' | 'security', key: string) => statuses(await tight.notifier.notify(notice({ category, dedupKey: key }), [7], { now: NOON + tight.log.records.length }), ['email'])['email'];
      expect(await run('info', 'a')).toBe('sent');
      // 1 info sent (user group 1/1, app 1/3): security 2 -> over the user and then the app limit, within the ceiling of 4.
      expect([await run('security', 's1'), await run('security', 's2'), await run('security', 's3')]).toEqual(['sent', 'sent', 'sent']);
      // 4 sent in the hour: the fifth would be the 5th of a ceiling of 4.
      expect(await run('security', 's4')).toBe('CAPPED');
      expect(tight.log.of('conversation.notify.cap-overridden')).toHaveLength(3);
    });

    it('refuses before writing a notice whose link only normalises to a protocol-relative one (an open redirect from a push click)', async () => {
      for (const url of ['/.//evil.example.org', '/%2e//evil.example.org', '/a/..//evil.example.org', '/..//evil.example.org']) {
        await expect(rig.notifier.notify(notice({ url }), [7])).rejects.toMatchObject({ code: 'INVALID_INPUT', field: 'notice' });
      }
      expect(await rig.repos.notices.count()).toBe(0);
      expect(rig.log.of('conversation.notify.refused').map((record) => record.fields.reason)).toEqual(Array(4).fill('INVALID_NOTICE'));
      await expect(rig.notifier.notify(notice({ url: '/p/1//x' }), [7])).resolves.toHaveLength(1);
    });

    it('a webhook target nobody verified is never delivered to (not ready); once verified it is', async () => {
      await makeReady(rig, 7, ['email']);
      await rig.targets.setWebhook(7, 'https://hooks.example.org/in/7', 'ref-7', { admin: false });
      await rig.userChannels.setEnabled(7, 'webhook', true);
      const result = await rig.notifier.notify(notice({ dedupKey: 'wh1' }), [7], { now: NOON });
      expect(statuses(result, ['webhook'])).toEqual({ webhook: 'NOT_LINKED' });
      expect(rig.fakes.webhookUser.executed).toHaveLength(0);
      await rig.targets.setWebhook(7, 'https://hooks.example.org/in/7', 'ref-7', { admin: false, verified: true });
      expect(statuses(await rig.notifier.notify(notice({ dedupKey: 'wh2' }), [7], { now: NOON }), ['webhook'])).toEqual({ webhook: 'sent' });
    });

    it('the app-wide cap and the absolute per-person ceiling hold', async () => {
      const app = buildNotifyRig(db, { notify: { quota: { appPerHour: 1 } } });
      await makeReady(app, 7, ['email']);
      await makeReady(app, 8, ['email']);
      expect((await app.notifier.notify(notice({ dedupKey: 'a1' }), [7], { now: NOON }))[0].external[0].status).toBe('sent');
      expect((await app.notifier.notify(notice({ dedupKey: 'a2' }), [8], { now: NOON }))[0].external[0]).toMatchObject({ status: 'skipped', reason: 'CAPPED' });
    });

    it('one delivery per channel for the same dedupKey: the replay is a duplicate, the connector is not called again, the box keeps one entry', async () => {
      await makeReady(rig, 7, ['email']);
      const first = await rig.notifier.notify(notice({ dedupKey: 'once' }), [7], { now: NOON });
      const second = await rig.notifier.notify(notice({ dedupKey: 'once' }), [7], { now: NOON });
      expect(first[0].external[0].status).toBe('sent');
      expect(second[0].inbox).toBe('duplicate');
      expect(second[0].external.find((outcome) => outcome.kind === 'email')).toMatchObject({ status: 'duplicate' });
      expect(rig.fakes.email.executed).toHaveLength(1);
      expect((await rig.inbox.list(7)).notices).toHaveLength(1);
      expect(await rig.repos.deliveries.count()).toBe(1);
      // Another person with the same key is another delivery.
      await makeReady(rig, 8, ['email']);
      await rig.notifier.notify(notice({ dedupKey: 'once' }), [8], { now: NOON });
      expect(rig.fakes.email.executed).toHaveLength(2);
    });

    it('two workers notifying the same dedupKey at once send ONE message (the reservation of conv_delivery)', async () => {
      const other = buildNotifyRig(db);
      await makeReady(rig, 7, ['email']);
      const delayed = async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return { result: { status: 'sent' as const }, sent: ['x'] };
      };
      rig.fakes.email.script = null;
      other.fakes.email.script = null;
      rig.fakes.email.execute = async (request) => {
        rig.fakes.email.executed.push(request);
        return delayed();
      };
      other.fakes.email.execute = async (request) => {
        other.fakes.email.executed.push(request);
        return delayed();
      };
      const results = await Promise.all([rig.notifier.notify(notice({ dedupKey: 'race' }), [7], { now: NOON }), other.notifier.notify(notice({ dedupKey: 'race' }), [7], { now: NOON })]);
      expect(rig.fakes.email.executed.length + other.fakes.email.executed.length).toBe(1);
      expect(results.flatMap((result) => result[0].external.map((outcome) => outcome.status)).filter((status) => status === 'sent')).toHaveLength(1);
      expect(await db.dataSource.getRepository(ConvDeliveryEntity).count()).toBe(1);
    });

    it('a webpush subscription the push service reports gone is removed; the others are kept; a refusal of the service does not touch the person\'s switch', async () => {
      await makeReady(rig, 7, ['webpush']);
      await rig.webpush.subscribe(7, (await import('./notifyRig.testkit')).browserSubscription('second'));
      const [gone] = await rig.webpush.listFor(7);
      rig.fakes.webpush.script = (request) => (request.target.address === gone.address ? { result: { status: 'failed', failure: 'permanent', code: 'SUBSCRIPTION_GONE' }, sent: [] } : undefined);
      const [result] = await rig.notifier.notify(notice(), [7], { now: NOON });
      expect(result.external.filter((outcome) => outcome.kind === 'webpush').map((outcome) => outcome.reason ?? outcome.status).sort()).toEqual(['SUBSCRIPTION_GONE', 'sent']);
      expect((await rig.webpush.listFor(7)).map((sub) => sub.id)).not.toContain(gone.id);
      expect(await rig.webpush.count(7)).toBe(1);
      expect(await rig.userChannels.get(7, 'webpush')).toMatchObject({ enabled: true });
      expect(rig.log.of('conversation.notify.webpush').map((record) => record.fields.action)).toContain('gone');
    });

    it('a failed delivery is reported with its code, releases the reservation (a retry sends), and counts nothing against the caps', async () => {
      await makeReady(rig, 7, ['email']);
      rig.fakes.email.script = () => ({ result: { status: 'failed', failure: 'permanent', code: 'HTTP_400' }, sent: [] });
      const failed = await rig.notifier.notify(notice({ dedupKey: 'retry' }), [7], { now: NOON });
      expect(failed[0].external[0]).toMatchObject({ kind: 'email', status: 'failed', reason: 'HTTP_400' });
      expect(await rig.repos.notices.findOneByOrFail({ id: failed[0].noticeId as string })).toMatchObject({ externalSent: 0 });
      expect(await rig.repos.deliveries.count()).toBe(0);
      rig.fakes.email.script = null;
      expect((await rig.notifier.notify(notice({ dedupKey: 'retry' }), [7], { now: NOON }))[0].external[0].status).toBe('sent');
    });

    it('routes a webhook through the instance of the person\'s trust level (administrator: admin, else user)', async () => {
      await makeReady(rig, 7, ['webhook']);
      await makeReady(rig, 8, ['webhook']);
      rig.directory.admins.add(8);
      await rig.notifier.notify(notice({ dedupKey: 'w' }), [7, 8], { now: NOON });
      expect(rig.fakes.webhookUser.executed.map((request) => request.target.address)).toEqual(['https://hooks.example.org/in/7']);
      expect(rig.fakes.webhookAdmin.executed.map((request) => request.target.address)).toEqual(['https://hooks.example.org/in/8']);
    });

    it('hands each delivery its own target and secret reference through the context only: a request the notifier did not make has no target', async () => {
      const { currentNotifyDelivery } = await import('../notifyContext');
      await makeReady(rig, 7, ['webhook']);
      const seen: Array<{ address: string; ref: string | undefined; owner: number | null | undefined }> = [];
      rig.fakes.webhookUser.script = (request) => {
        const context = currentNotifyDelivery();
        seen.push({ address: request.target.address, ref: context?.secret?.ref, owner: context?.secret?.ownerUserId });
        return undefined;
      };
      await rig.notifier.notify(notice(), [7], { now: NOON });
      expect(seen).toEqual([{ address: 'https://hooks.example.org/in/7', ref: 'ref-7', owner: 7 }]);
      expect(currentNotifyDelivery()).toBeUndefined();
      const stray = await rig.connectors.registry.deliver({ requestId: 999, channel: 'email', recipient: 'u:7', key: deliveryKeyOf('stray'), edit: false, plan: { markup: 'plain', chunks: ['x'], buttons: [], fallbackReplies: [], attachments: [] } });
      expect(stray).toMatchObject({ status: 'failed', code: 'NO_TARGET' });
      expect(rig.fakes.email.executed).toHaveLength(0);
    });

    it('inside one delivery\'s context, a request for another recipient, another key or another channel has no target either (the context is matched whole)', async () => {
      const { withNotifyDelivery } = await import('../notifyContext');
      const plan = { markup: 'plain' as const, chunks: ['x'], buttons: [], fallbackReplies: [], attachments: [] };
      const key = deliveryKeyOf('mine');
      const delivery = { target: { address: 'someone@example.org' }, conversationId: 'n.x', cards: { conversationId: 'n.x' }, buttonsExpireAt: Date.now() + 1000, instance: 'mail', userId: 7, account: 'u:7' };
      const context = { channel: 'email', recipient: 'u:7', key, delivery };
      const ask = (overrides: Record<string, unknown>) => withNotifyDelivery(context, () => rig.connectors.registry.deliver({ requestId: 1, channel: 'email', recipient: 'u:7', key, edit: false, plan, ...overrides } as never));
      expect(await ask({ recipient: 'u:8' })).toMatchObject({ status: 'failed', code: 'NO_TARGET' });
      expect(await ask({ key: deliveryKeyOf('other') })).toMatchObject({ status: 'failed', code: 'NO_TARGET' });
      expect(await ask({ channel: 'webhook' })).toMatchObject({ status: 'failed', code: 'NO_TARGET' });
      expect(rig.fakes.email.executed).toHaveLength(0);
      expect(await ask({})).toMatchObject({ status: 'sent' });
      expect(rig.fakes.email.executed.map((request) => request.target.address)).toEqual(['someone@example.org']);
    });

    it('skips an inactive account without writing anything, and one recipient\'s failure (`failed`, never `skipped`) does not stop the others', async () => {
      await makeReady(rig, 8, ['email']);
      rig.directory.active.delete(9);
      rig.directory.failing.add(7);
      const results = await rig.notifier.notify(notice(), [7, 9, 8], { now: NOON });
      expect(results.map((result) => [result.userId, result.inbox, result.noticeId === null])).toEqual([[7, 'failed', true], [9, 'skipped', true], [8, 'stored', false]]);
      expect((await rig.inbox.list(9)).notices).toHaveLength(0);
      expect(rig.log.of('conversation.notify.plan').filter((record) => record.outcome === 'violation')).toHaveLength(1);
      expect(rig.log.of('conversation.notify.refused').map((record) => record.fields.reason)).toEqual(['INACTIVE_RECIPIENT']);
      expect(rig.fakes.email.executed).toHaveLength(1);
    });

    it('reports an error after the box entry as `failed` with that entry\'s id (the caller counts it; never an inactive account)', async () => {
      await makeReady(rig, 8, ['email']);
      rig.directory.localeOf = async (): Promise<string | null> => {
        throw new Error('directory down');
      };
      const [result] = await rig.notifier.notify(notice(), [8], { now: NOON });
      expect(result).toMatchObject({ userId: 8, inbox: 'failed', external: [] });
      const { notices } = await rig.inbox.list(8);
      expect(notices).toHaveLength(1);
      expect(result.noticeId).toBe(notices[0].id);
      expect(rig.log.of('conversation.notify.plan').map((record) => [record.outcome, record.fields])).toEqual([['violation', { reason: 'NOTIFY_FAILED', category: 'info', noticeId: notices[0].id }]]);
      expect(rig.log.of('conversation.notify.refused')).toEqual([]);
      expect(rig.fakes.email.executed).toHaveLength(0);
    });

    it('excludes the kinds the caller leaves out (a notice about a new link goes to the OTHER channels)', async () => {
      await makeReady(rig, 7, ['webpush', 'email']);
      const result = await rig.notifier.notify(notice(), [7], { now: NOON, excludeKinds: ['email'] });
      expect(statuses(result, ['webpush', 'email'])).toEqual({ email: 'ROUTED_OFF', webpush: 'sent' });
    });

    it('refuses a malformed notice, and more recipients than the bound, before writing anything', async () => {
      await expect(rig.notifier.notify({ noticeType: 'x', source: 's', category: 'info', title: { raw: 'x' }, url: 'https://evil.example.org/?token=1' }, [7])).rejects.toMatchObject({ code: 'INVALID_INPUT', field: 'notice' });
      await expect(rig.notifier.notify(notice({ category: 'urgent' as never }), [7])).rejects.toMatchObject({ code: 'INVALID_INPUT' });
      await expect(rig.notifier.notify(notice(), Array.from({ length: NOTIFY_MAX_RECIPIENTS + 1 }, (_, index) => index + 1))).rejects.toMatchObject({ code: 'INVALID_INPUT', field: 'recipients' });
      expect(await rig.repos.notices.count()).toBe(0);
      expect(rig.log.of('conversation.notify.refused').map((record) => record.fields.reason)).toEqual(['INVALID_NOTICE', 'INVALID_NOTICE', 'TOO_MANY_RECIPIENTS']);
    });

    it('an e-mail address that was never verified is never written to (the person has none to be reached on)', async () => {
      await rig.userChannels.setEnabled(7, 'email', true);
      await db.dataSource.getRepository('ConvNotifyTargetEntity').insert({ userId: 7, channel: 'email', address: 'unverified@example.org', secretRef: null, verified: false, createdAt: 1, updatedAt: 1 });
      const result = await rig.notifier.notify(notice(), [7], { now: NOON });
      expect(statuses(result, ['email'])).toEqual({ email: 'NOT_LINKED' });
      expect(rig.fakes.email.executed).toHaveLength(0);
      rig.directory.emails.set(7, 'verified@example.org');
      expect(statuses(await rig.notifier.notify(notice({ dedupKey: 'v' }), [7], { now: NOON }), ['email'])).toEqual({ email: 'sent' });
      expect(rig.fakes.email.executed.map((request) => request.target.address)).toEqual(['verified@example.org']);
    });

    it('every field of every trace the notifier emits is one its check declares (nothing else can reach a trace)', async () => {
      const registry = JSON.parse(readFileSync(join(__dirname, '..', '..', 'validation', 'checks.json'), 'utf8')) as { checks: Array<{ expect: { traces: string[] }; fields: Record<string, unknown> }> };
      const declared = new Map(registry.checks.flatMap((check) => check.expect.traces.map((trace) => [trace, new Set(Object.keys(check.fields))] as const)));
      await makeReady(rig, 7, ['webpush', 'email', 'webhook']);
      await rig.prefs.update(7, QUIET);
      await rig.notifier.notify(notice({ dedupKey: 'a' }), [7], { now: NIGHT });
      await rig.notifier.notify(notice({ category: 'security', dedupKey: 'b' }), [7], { now: NIGHT });
      await rig.notifier.notify(notice({ url: 'https://evil.example.org/?token=1' }), [7]).catch(() => undefined);
      await rig.notifier.notify(notice({ dedupKey: 'c' }), [9], { now: NOON });
      expect(rig.log.records.length).toBeGreaterThan(5);
      for (const record of rig.log.records.filter((entry) => entry.check.startsWith('conversation.notify.'))) {
        const allowed = declared.get(record.check);
        expect([record.check, allowed === undefined]).toEqual([record.check, false]);
        expect([record.check, Object.keys(record.fields).filter((key) => !(allowed as Set<string>).has(key))]).toEqual([record.check, []]);
      }
    });

    it('traces carry ids and codes, never an address, an endpoint, a key or the notice\'s words', async () => {
      await makeReady(rig, 7, ['webpush', 'email', 'webhook']);
      await rig.notifier.notify(notice({ title: { raw: 'Secret title words' }, body: { raw: 'Secret body words' } }), [7], { now: NOON });
      const text = JSON.stringify(rig.log.records);
      for (const leak of ['user7@example.org', 'hooks.example.org', 'fcm.googleapis.com', 'Secret title words', 'Secret body words', 'ref-7']) expect(text).not.toContain(leak);
      expect(rig.log.of('conversation.notify.delivery').length).toBeGreaterThan(0);
    });
  });
}
