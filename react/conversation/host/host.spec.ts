/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// Lot CX0, front (no DOM): the in-app display rules, the host's decisions, the Web Push session rule, a notice as a toast, the badge count, the calls of the
// box and admin routes.
import { describe, expect, it, vi } from 'vitest';
import type { ToastNotice } from '../../common/core/toast/ToastService';
import type { ConversationNoticeDto } from '../notify/types/notifyTypes';
import { decideInappDisplay, displayNotice, noticeTag, shouldPromptForPermission, type NoticeSurface } from './pure/inappDisplay';
import { createConversationHostRules, firstOpenHandle, type ConversationHostDeps } from './pure/hostRules';
import { showConversationNotice, toastTextOf } from './pure/showNotice';
import { createWebPushSessionTracker, webPushActionOnSessionChange } from './pure/webPushSession';

const calls: Array<{ method: string; url: string; body?: unknown }> = [];
type Settle = { then: (cb: (value: unknown) => void) => Settle; fail: (cb: (payload: unknown) => void) => Settle; error: (cb: (payload: unknown) => void) => Settle; notAuthorized: (cb: (payload: unknown) => void) => Settle };
const settle = (): Settle => {
  const result: Settle = { then: (cb) => (cb({}), result), fail: () => result, error: () => result, notAuthorized: () => result };
  return result;
};
vi.mock('../../common/core/http/HttpService', () => ({
  httpService: {
    get: (url: string) => (calls.push({ method: 'GET', url }), settle()),
    post: (url: string, body: unknown) => (calls.push({ method: 'POST', url, body }), settle()),
    patch: (url: string, body: unknown) => (calls.push({ method: 'PATCH', url, body }), settle()),
  },
}));
vi.mock('../../common/services/ConfigurationService', () => ({ configurationService: { getApiUrl: (module: string) => `https://hub.test/api/v1#${module}` } }));
const { conversationNotifyApi } = await import('../notify/services/notifyApi');
const { adminChannelsQuery, conversationAdminApi } = await import('../admin/services/adminApi');
const { badgeText } = await import('./pure/badge');

const notice = (extra: Partial<ConversationNoticeDto> = {}): ConversationNoticeDto => ({
  id: 'n-1', noticeType: 'app.event', source: 'app', category: 'info', priority: 'normal', title: { raw: 'Title' }, body: { key: 'app.body', params: { done: true } }, url: '/p/1', data: null, createdAt: 1, read: false, ...extra,
});

function surface(permission: ReturnType<NoticeSurface['permission']>, native: boolean | 'throw' = true): NoticeSurface & { toasts: number; natives: number } {
  const state = { toasts: 0, natives: 0 };
  return Object.assign(state, {
    permission: () => permission,
    showToast: () => void (state.toasts += 1),
    showNative: async () => {
      state.natives += 1;
      if (native === 'throw') throw new Error('blocked');
      return native;
    },
  });
}

describe('in-app display', () => {
  it('native only for the browser display with a granted permission; the toast otherwise, and on any failure of the native path', async () => {
    expect(decideInappDisplay('browser', 'granted')).toBe('native');
    for (const [wanted, permission] of [['browser', 'default'], ['browser', 'denied'], ['browser', 'unsupported'], ['toast', 'granted'], [null, 'granted']] as const) expect(decideInappDisplay(wanted, permission)).toBe('toast');
    const input = { title: 't', body: 'b', tag: 'x', url: null };
    expect(await displayNotice('browser', input, surface('granted'))).toBe('native');
    for (const failing of [surface('granted', false), surface('granted', 'throw')]) {
      expect(await displayNotice('browser', input, failing)).toBe('toast');
      expect([failing.natives, failing.toasts]).toEqual([1, 1]);
    }
    const throwing = { ...surface('granted'), permission: () => { throw new Error('no api'); } };
    expect(await displayNotice('browser', input, throwing)).toBe('toast');
  });

  it('the prompt only for the browser display while the browser can still ask and the person did not dismiss it; a stable tag per target', () => {
    expect(shouldPromptForPermission('browser', 'default', false)).toBe(true);
    for (const [wanted, permission, dismissed] of [['toast', 'default', false], ['browser', 'granted', false], ['browser', 'denied', false], ['browser', 'default', true], [null, 'default', false]] as const) {
      expect(shouldPromptForPermission(wanted, permission, dismissed)).toBe(false);
    }
    expect(noticeTag({ id: 'a', url: '/p/1' })).toBe(noticeTag({ id: 'b', url: '/p/1' }));
    expect(noticeTag({ id: 'a', url: null })).toBe('vx-conversation:a');
  });

  it('a notice becomes a toast whose click opens its app path only, critical as an error; its boolean params become words', async () => {
    const toasts: ToastNotice[] = [];
    const navigated: string[] = [];
    const env = { translate: (key: string) => key, toast: (input: ToastNotice) => void toasts.push(input), navigate: (path: string) => void navigated.push(path), surface: (show: () => void) => ({ permission: () => 'default' as const, showNative: async () => true, showToast: show }) };
    expect(await showConversationNotice(notice({ priority: 'critical' }), 'toast', env)).toBe('toast');
    expect(toasts[0]).toMatchObject({ level: 'error', title: { raw: 'Title' }, body: { key: 'app.body', params: { done: 'true' } }, hint: { key: 'conversation.host.openHint' } });
    toasts[0].onOpen?.();
    expect(navigated).toEqual(['/p/1']);
    await showConversationNotice(notice({ url: '//evil.example.org', category: 'approval' }), 'toast', env);
    expect([toasts[1].level, toasts[1].onOpen]).toEqual(['warning', undefined]);
    expect(toastTextOf(null)).toBeNull();
  });
});

describe('host rules', () => {
  function deps(extra: Partial<ConversationHostDeps> = {}) {
    const opened: string[] = [];
    const shown: Array<{ id: string; wanted: string }> = [];
    let current: string | null = null;
    const base: ConversationHostDeps = {
      openTickets: async () => [{ id: 'h-1', status: 'open' }, { id: 'h-2', status: 'open' }],
      notice: async (id) => notice({ id, noticeType: id === 'question' ? 'conversation.question' : 'app.event' }),
      display: async () => 'browser',
      isVisible: () => true,
      current: () => current,
      openTicket: (handle) => void (opened.push(handle), (current = handle)),
      showNotice: async (item, wanted) => void shown.push({ id: item.id, wanted }),
      ...extra,
    };
    return { base, opened, shown, close: () => (current = null) };
  }
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('at mount, the questions already there are not offered again; an explicit link opens the first open one', async () => {
    const quiet = deps();
    const rules = createConversationHostRules(quiet.base);
    await rules.start(false);
    await rules.resync();
    expect(quiet.opened).toEqual([]);
    const explicit = deps();
    await createConversationHostRules(explicit.base).start(true);
    expect(explicit.opened).toEqual(['h-1']);
    expect(firstOpenHandle([{ id: 'a', status: 'answered' }, { id: 'b', status: 'open' }], new Set(['x']))).toBe('b');
  });

  it('a new question opens its modal only when the tab is visible and none is open; a question\'s box entry is never shown as a notice', async () => {
    const live = deps();
    const rules = createConversationHostRules(live.base);
    await rules.start(false);
    await flush();
    rules.onEvent({ type: 'ticket.opened', id: 'h-9' });
    rules.onEvent({ type: 'ticket.opened', id: 'h-10' });
    expect(live.opened).toEqual(['h-9']);
    rules.onEvent({ type: 'notice.created', id: 'question' });
    rules.onEvent({ type: 'notice.created', id: 'n-2' });
    rules.onEvent({ type: 'notice.created' });
    await flush();
    expect(live.shown).toEqual([{ id: 'n-2', wanted: 'browser' }]);
    const hidden = deps({ isVisible: () => false });
    const hiddenRules = createConversationHostRules(hidden.base);
    hiddenRules.onEvent({ type: 'ticket.opened', id: 'h-9' });
    expect(hidden.opened).toEqual([]);
  });

  it('a resync offers a question missed meanwhile, never one the person closed', async () => {
    const missed = deps({ openTickets: async () => [{ id: 'h-3', status: 'open' }] });
    const rules = createConversationHostRules(missed.base);
    rules.dismissed('h-3');
    await rules.resync();
    expect(missed.opened).toEqual([]);
    const fresh = deps({ openTickets: async () => [{ id: 'h-4', status: 'open' }] });
    await createConversationHostRules(fresh.base).resync();
    expect(fresh.opened).toEqual(['h-4']);
  });

  it('the Web Push subscription leaves with the person who had it (logout, another account), never on a reload', async () => {
    expect([webPushActionOnSessionChange(1, 1), webPushActionOnSessionChange(null, 1), webPushActionOnSessionChange(1, null), webPushActionOnSessionChange(1, 2)]).toEqual(['keep', 'keep', 'unsubscribe', 'unsubscribe']);
    const unsubscribe = vi.fn(async () => undefined);
    const tracker = createWebPushSessionTracker(unsubscribe, 7);
    expect([tracker.observe(7), tracker.observe(null), tracker.observe(8)]).toEqual(['keep', 'unsubscribe', 'keep']);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe('badge and calls of the CX0 routes', () => {
  it('the badge counts open questions and unread notices, 99+ above 99, nothing at zero', () => {
    expect([badgeText(0, 0), badgeText(2, 3), badgeText(50, 60), badgeText(-1, 0)]).toEqual([null, '5', '99+', null]);
  });

  it('uses getApiUrl(conversation) and the resource paths of the box and admin routes', async () => {
    calls.length = 0;
    await conversationNotifyApi.inbox();
    await conversationNotifyApi.notice('a/b');
    await conversationNotifyApi.readNotices(['x', 'y']);
    await conversationNotifyApi.readNotices('all');
    await conversationAdminApi.channels({ userId: 7, channel: 'webpush' });
    await conversationAdminApi.setAdminDisabled(7, 'web push', true);
    expect(calls).toEqual([
      { method: 'GET', url: 'https://hub.test/api/v1#conversation/conversation/me/inbox' },
      { method: 'GET', url: 'https://hub.test/api/v1#conversation/conversation/me/notices/a%2Fb' },
      { method: 'POST', url: 'https://hub.test/api/v1#conversation/conversation/me/notices/read', body: { ids: ['x', 'y'] } },
      { method: 'POST', url: 'https://hub.test/api/v1#conversation/conversation/me/notices/read', body: { all: true } },
      { method: 'GET', url: 'https://hub.test/api/v1#conversation/admin/conversation/channels?userId=7&channel=webpush' },
      { method: 'PATCH', url: 'https://hub.test/api/v1#conversation/admin/conversation/users/7/channels/web%20push', body: { adminDisabled: true } },
    ]);
    expect(adminChannelsQuery()).toBe('');
  });
});
