/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { describe, expect, it } from '@jest/globals';
import { NOTIFY_DEFAULTS, HHMM, isTimeZone, localMinuteOf } from './notifyConstants';
import { StaticVapidKeys, operatorVapidContact, resolveNotifyOptions } from './notifyOptions';

describe('notification options', () => {
  it('defaults: no channel, the module\'s caps, an app name', () => {
    expect(resolveNotifyOptions()).toMatchObject({ appName: 'App', webpush: null, email: null, webhook: false, quota: { userPerHour: NOTIFY_DEFAULTS.userPerHour, appPerHour: NOTIFY_DEFAULTS.appPerHour, criticalPerHour: NOTIFY_DEFAULTS.criticalPerHour }, noticeRetentionDays: 90, maxNoticesPerUser: 200, maxSubscriptionsPerUser: 10 });
  });

  it('keeps the channels the app configured and a webhook only when enabled', () => {
    const webpush = { publicKey: 'k', secretRef: 'r', contact: 'mailto:a@b.c' };
    const resolved = resolveNotifyOptions({ appName: ' Hub ', webpush, email: { messageIdDomain: 'example.org', fallbackSubject: 's' }, webhook: { enabled: true } });
    expect(resolved).toMatchObject({ appName: 'Hub', webpush, webhook: true });
    expect(resolved.email?.messageIdDomain).toBe('example.org');
    expect(resolveNotifyOptions({ webhook: { enabled: false } }).webhook).toBe(false);
  });

  it('a value out of its bounds (or not an integer) falls back to the default instead of failing the start-up', () => {
    const resolved = resolveNotifyOptions({ quota: { userPerHour: 0, appPerHour: 1.5, criticalPerHour: 99_999 }, noticeRetentionDays: 0, maxNoticesPerUser: 5000, maxSubscriptionsPerUser: -1 });
    expect(resolved.quota).toEqual({ userPerHour: 30, appPerHour: 1000, criticalPerHour: 60 });
    expect([resolved.noticeRetentionDays, resolved.maxNoticesPerUser, resolved.maxSubscriptionsPerUser]).toEqual([90, 200, 10]);
    expect(resolveNotifyOptions({ quota: { userPerHour: 5 }, noticeRetentionDays: 7 })).toMatchObject({ quota: { userPerHour: 5 }, noticeRetentionDays: 7 });
  });
});

describe('VAPID key source', () => {
  it('refuses a Web Push configuration with neither a key source nor the static pair (a start-up error)', () => {
    expect(() => resolveNotifyOptions({ webpush: { contact: 'mailto:a@b.c' } })).toThrow(/keys/);
    expect(() => resolveNotifyOptions({ webpush: { publicKey: 'k', contact: 'mailto:a@b.c' } })).toThrow(/keys/);
    class Source {
      async current() {
        return null;
      }
    }
    expect(resolveNotifyOptions({ webpush: { keys: Source, contact: 'mailto:a@b.c' } }).webpush?.keys).toBe(Source);
  });

  it('the static source answers the pair of the options (operator owner by default), null without Web Push', async () => {
    expect(await new StaticVapidKeys(null).current()).toBeNull();
    expect(await new StaticVapidKeys({ publicKey: 'k', secretRef: 'r', contact: 'mailto:a@b.c' }).current()).toEqual({ publicKey: 'k', secretRef: 'r', secretOwnerUserId: null });
    expect(await new StaticVapidKeys({ publicKey: 'k', secretRef: 'r', secretOwnerUserId: 4, contact: 'mailto:a@b.c' }).current()).toEqual({ publicKey: 'k', secretRef: 'r', secretOwnerUserId: 4 });
  });
});

describe('operatorVapidContact', () => {
  it('takes the first usable candidate: a mailto: or https: contact as is, a bare address as mailto:', () => {
    expect(operatorVapidContact('', 'ops@example.org')).toBe('mailto:ops@example.org');
    expect(operatorVapidContact(' https://ops.example.org/push ', 'ops@example.org')).toBe('https://ops.example.org/push');
    expect(operatorVapidContact('mailto:a@b.example', 'ops@example.org')).toBe('mailto:a@b.example');
  });

  it('skips what is not a contact and answers undefined when nothing is usable', () => {
    expect(operatorVapidContact(null, undefined, 42, 'http://ops.example.org', 'mailto:ops', 'not an address', 'a b@example.org')).toBeUndefined();
    expect(operatorVapidContact()).toBeUndefined();
    expect(operatorVapidContact('nope', 'ops@example.org')).toBe('mailto:ops@example.org');
  });
});

describe('time helpers', () => {
  it('accepts HH:MM only and known IANA zones only', () => {
    expect(['00:00', '07:30', '23:59'].every((time) => HHMM.test(time))).toBe(true);
    expect(['24:00', '7:30', '12:60', '12:5', ''].some((time) => HHMM.test(time))).toBe(false);
    expect(isTimeZone('Europe/Paris') && isTimeZone('UTC')).toBe(true);
    expect([isTimeZone('Mars/Base'), isTimeZone(''), isTimeZone(5), isTimeZone('x'.repeat(65))]).toEqual([false, false, false, false]);
  });

  it('the minute of the day in the person\'s zone (DST included), undefined for an unknown zone', () => {
    const noon = Date.UTC(2026, 10, 30, 12, 0);
    expect(localMinuteOf(noon, 'UTC')).toBe(12 * 60);
    expect(localMinuteOf(noon, 'Asia/Tokyo')).toBe(21 * 60);
    expect(localMinuteOf(noon, 'Europe/Paris')).toBe(13 * 60);
    expect(localMinuteOf(Date.UTC(2026, 6, 1, 12, 0), 'Europe/Paris')).toBe(14 * 60);
    expect(localMinuteOf(Date.UTC(2026, 10, 30, 23, 30), 'UTC')).toBe(23 * 60 + 30);
    expect(localMinuteOf(noon, 'Mars/Base')).toBeUndefined();
  });
});
