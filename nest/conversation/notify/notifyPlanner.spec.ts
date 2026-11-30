/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { beforeAll, describe, expect, it } from '@jest/globals';
import type { DeliveryChannel, DeliveryPlanEntry, Notice } from '../core/types';
import { loadCoreOnce, notice } from './testing/notifyRig.testkit';
import { corePlanner, enforceNeverMuted, groupCategories, isProtocolRelativeAfterNormalising, renderNotice, validateNotice, type PlanInput } from './notifyPlanner';

const channel = (kind: string, extra: Partial<DeliveryChannel> = {}): DeliveryChannel => ({ kind, enabled: true, adminDisabled: false, position: 0, ready: true, ...extra });
const input = (extra: Partial<PlanInput> = {}): PlanInput => ({
  category: 'info',
  priority: 'normal',
  enabledKinds: ['webpush', 'email'],
  channels: [channel('webpush'), channel('email')],
  prefs: { criticalBypass: true, quietHours: { start: '22:00', end: '07:00' } },
  localMinute: 23 * 60,
  ...extra,
});
const decisions = (entries: DeliveryPlanEntry[]) => Object.fromEntries(entries.map((entry) => [entry.kind, entry.type === 'send' ? 'send' : entry.code]));

describe('the core\'s delivery plan (planDelivery) as the notifier uses it', () => {
  beforeAll(() => loadCoreOnce());

  it('quiet hours silence an info notice; approval and security always pass; a critical info passes only with the bypass', () => {
    expect(decisions(corePlanner(input()))).toEqual({ webpush: 'QUIET_HOURS', email: 'QUIET_HOURS' });
    expect(decisions(corePlanner(input({ category: 'security' })))).toEqual({ webpush: 'send', email: 'send' });
    expect(decisions(corePlanner(input({ category: 'approval', prefs: { criticalBypass: false, quietHours: { start: '22:00', end: '07:00' } } })))).toEqual({ webpush: 'send', email: 'send' });
    expect(decisions(corePlanner(input({ priority: 'critical' })))).toEqual({ webpush: 'send', email: 'send' });
    expect(decisions(corePlanner(input({ priority: 'critical', prefs: { criticalBypass: false, quietHours: { start: '22:00', end: '07:00' } } })))).toEqual({ webpush: 'QUIET_HOURS', email: 'QUIET_HOURS' });
  });

  it('a clock outside the window, or no clock, and the other reasons of a skip', () => {
    expect(decisions(corePlanner(input({ localMinute: 12 * 60 })))).toEqual({ webpush: 'send', email: 'send' });
    const { localMinute: _clock, ...noClock } = input();
    expect(decisions(corePlanner(noClock))).toEqual({ webpush: 'send', email: 'send' });
    expect(decisions(corePlanner(input({ localMinute: 12 * 60, channels: [channel('webpush', { enabled: false }), channel('email', { adminDisabled: true })] })))).toEqual({ webpush: 'DISABLED', email: 'ADMIN_DISABLED' });
    expect(decisions(corePlanner(input({ localMinute: 12 * 60, channels: [channel('webpush', { ready: false, notReadyCode: 'NOT_LINKED' }), channel('email')], excludeKinds: ['email'] })))).toEqual({ webpush: 'NOT_LINKED', email: 'ROUTED_OFF' });
    expect(decisions(corePlanner(input({ localMinute: 12 * 60, enabledKinds: ['email'] })))).toEqual({ webpush: 'KIND_DISABLED', email: 'send' });
  });

  it('the hourly caps skip with CAPPED', () => {
    const quota = { userCount: 4, userLimit: 3, appCount: 1, criticalLimit: 60, userAllCount: 4 };
    expect(decisions(corePlanner(input({ localMinute: 12 * 60, quota })))).toEqual({ webpush: 'CAPPED', email: 'CAPPED' });
    expect(decisions(corePlanner(input({ localMinute: 12 * 60, quota: { ...quota, userCount: 3 } })))).toEqual({ webpush: 'send', email: 'send' });
    expect(decisions(corePlanner(input({ localMinute: 12 * 60, quota: { userCount: 1, appCount: 11, appLimit: 10, criticalLimit: 60, userAllCount: 1 } })))).toEqual({ webpush: 'CAPPED', email: 'CAPPED' });
  });

  it('the caps group approvals on one side and info with security on the other', () => {
    expect(groupCategories('approval')).toEqual(['approval']);
    expect(groupCategories('info')).toEqual(['info', 'security']);
    expect(groupCategories('security')).toEqual(['info', 'security']);
  });
});

describe('enforceNeverMuted (defence in depth)', () => {
  const skipped: DeliveryPlanEntry[] = [{ type: 'skip', kind: 'email', code: 'QUIET_HOURS' }, { type: 'skip', kind: 'webpush', code: 'DISABLED' }, { type: 'send', kind: 'webhook' }];

  it('turns a quiet-hours skip of an approval or a security notice into a send and names it; touches nothing else', () => {
    for (const category of ['approval', 'security'] as const) {
      const { entries, overridden } = enforceNeverMuted(category, skipped);
      expect(entries).toEqual([{ type: 'send', kind: 'email' }, { type: 'skip', kind: 'webpush', code: 'DISABLED' }, { type: 'send', kind: 'webhook' }]);
      expect(overridden).toEqual(['email']);
    }
  });

  it('leaves an info notice\'s plan as it is', () => {
    expect(enforceNeverMuted('info', skipped)).toEqual({ entries: skipped, overridden: [], capOverridden: [] });
    const capped: DeliveryPlanEntry[] = [{ type: 'skip', kind: 'email', code: 'CAPPED' }];
    expect(enforceNeverMuted('info', capped, { userCount: 99, userLimit: 30, appCount: 1, userAllCount: 1, criticalLimit: 60 })).toEqual({ entries: capped, overridden: [], capOverridden: [] });
  });

  describe('the hourly caps and security', () => {
    const capped: DeliveryPlanEntry[] = [{ type: 'skip', kind: 'email', code: 'CAPPED' }, { type: 'skip', kind: 'webpush', code: 'DISABLED' }, { type: 'send', kind: 'webhook' }];
    const quota = (userAllCount: number) => ({ userCount: 99, userLimit: 30, appCount: 5000, appLimit: 1000, userAllCount, criticalLimit: 60 });

    it('a security notice passes a CAPPED skip while the person\'s total of the hour (this notice included) is within the absolute ceiling, and is reported', () => {
      const { entries, overridden, capOverridden } = enforceNeverMuted('security', capped, quota(60));
      expect(entries).toEqual([{ type: 'send', kind: 'email' }, { type: 'skip', kind: 'webpush', code: 'DISABLED' }, { type: 'send', kind: 'webhook' }]);
      expect([overridden, capOverridden]).toEqual([[], ['email']]);
    });

    it('past the absolute ceiling it stays capped', () => {
      const { entries, capOverridden } = enforceNeverMuted('security', capped, quota(61));
      expect(entries).toEqual(capped);
      expect(capOverridden).toEqual([]);
    });

    it('an approval keeps its per-group cap, and without a quota nothing changes', () => {
      expect(enforceNeverMuted('approval', capped, quota(1))).toEqual({ entries: capped, overridden: [], capOverridden: [] });
      expect(enforceNeverMuted('security', capped)).toEqual({ entries: capped, overridden: [], capOverridden: [] });
    });
  });
});

describe('the core\'s projection and validation of a notice', () => {
  beforeAll(() => loadCoreOnce());

  it('validates a notice and refuses an absolute link, a link with a query string, an unknown category', () => {
    expect(validateNotice(notice({ url: '/p/1' })).url).toBe('/p/1');
    expect(() => validateNotice(notice({ url: 'https://evil.example.org/x' }))).toThrow();
    expect(() => validateNotice(notice({ url: '/p?token=abc' }))).toThrow();
    // a path that only NORMALISES to a protocol-relative link (an open redirect once clicked) is refused too
    for (const trap of ['/.//evil.example.org', '/%2e//evil.example.org', '/a/..//evil.example.org', '/..//evil.example.org', '/%2E%2e//evil.example.org']) expect(() => validateNotice(notice({ url: trap }))).toThrow();
    expect(validateNotice(notice({ url: '/a/../b//c' })).url).toBe('/a/../b//c');
    expect([isProtocolRelativeAfterNormalising('/.//x'), isProtocolRelativeAfterNormalising('/\\/x'), isProtocolRelativeAfterNormalising('/a/b?x=//y')]).toEqual([true, true, false]);
    expect(() => validateNotice({ ...notice(), category: 'urgent' } as unknown as Notice)).toThrow();
  });

  it('words a notice for a channel\'s profile, in the person\'s language, with the app\'s templates and the link made absolute', () => {
    const plan = renderNotice(notice({ title: { key: 'deploy.title', params: { name: 'Hub' } }, url: '/p/1' }), { profile: 'webpush', lang: 'fr', channel: 'webpush', baseUrl: 'https://app.example.org', translations: { 'deploy.title': 'Déployé : {name}' } });
    expect(plan.markup).toBe('plain');
    expect(JSON.stringify(plan)).toContain('Déployé : Hub');
    expect(JSON.stringify(plan)).toContain('https://app.example.org/p/1');
    expect(JSON.stringify(renderNotice(notice({ title: { raw: 'Plain' } }), { profile: 'email', lang: 'en', channel: 'email' }))).toContain('Plain');
  });
});
