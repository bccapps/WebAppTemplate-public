/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

// The notification part of the module (no DOM): the pure model of the screens, the browser side of Web Push, the service worker's handlers (what a push shows, where a click may go),
// the calls of the `notify` routes.
import { describe, expect, it, vi } from 'vitest';
import { channelLabelKey, channelStateKey, channelToggleable, formDefaultsOf, formatWhen, noticeHref, noticeToneClass, notifyErrorLabelKey, prefsPatchOf } from './pure/notifyView';
import { pushSupportOf, subscriptionBodyOf, urlBase64ToUint8Array, webPushStateOf } from './pure/pushSubscription';
import { clickTargetOf, installConversationPushHandlers, pushPayloadOf, type PushScope } from './pure/pushHandlers';
import { NOTIFY_ERROR_CODES, type ConversationNotifyChannelDto, type ConversationNotifyPrefsDto } from './types/notifyTypes';

const calls: Array<{ method: string; url: string; body?: unknown }> = [];
type Settle = { then: (cb: (value: unknown) => void) => Settle; fail: (cb: (payload: unknown) => void) => Settle; error: (cb: (payload: unknown) => void) => Settle; notAuthorized: (cb: (payload: unknown) => void) => Settle };
let outcome: { ok?: unknown; fail?: unknown } = { ok: {} };
const settle = (): Settle => {
  const result: Settle = {
    then: (cb) => (outcome.fail === undefined && cb(outcome.ok), result),
    fail: (cb) => (outcome.fail !== undefined && cb(outcome.fail), result),
    error: () => result,
    notAuthorized: () => result,
  };
  return result;
};
vi.mock('../../common/core/http/HttpService', () => ({
  httpService: {
    get: (url: string) => (calls.push({ method: 'GET', url }), settle()),
    post: (url: string, body: unknown) => (calls.push({ method: 'POST', url, body }), settle()),
    put: (url: string, body: unknown) => (calls.push({ method: 'PUT', url, body }), settle()),
  },
}));
vi.mock('../../common/services/ConfigurationService', () => ({ configurationService: { getApiUrl: (module: string) => `https://hub.test/api/v1#${module}` } }));
const { conversationNotifyApi, toNotifyError } = await import('./services/notifyApi');

const channel = (extra: Partial<ConversationNotifyChannelDto> = {}): ConversationNotifyChannelDto => ({ channel: 'webpush', enabled: false, adminDisabled: false, ready: true, notReadyCode: null, ...extra });

describe('notification screens model', () => {
  it('labels: an error code of the module has its label, anything else is UNKNOWN; a channel has its own', () => {
    for (const code of NOTIFY_ERROR_CODES) expect(notifyErrorLabelKey(code)).toBe(`conversation.notify.error.${code}`);
    expect([notifyErrorLabelKey('SQL_ERROR_12'), notifyErrorLabelKey(null), notifyErrorLabelKey(undefined)]).toEqual(Array(3).fill('conversation.notify.error.UNKNOWN'));
    expect(channelLabelKey('email')).toBe('conversation.notify.channel.email');
  });

  it('a channel row says an administrator\'s switch-off first, then why it cannot send, and can be turned on only when able to send (off is always the person\'s)', () => {
    expect(channelStateKey(channel({ adminDisabled: true, ready: false }))).toBe('conversation.notify.channel.adminDisabled');
    expect(channelStateKey(channel({ ready: false, notReadyCode: 'NOT_LINKED' }))).toBe('conversation.notify.channel.notReady.NOT_LINKED');
    expect(channelStateKey(channel({ ready: false, notReadyCode: 'NOT_CONFIGURED' }))).toBe('conversation.notify.channel.notReady.NOT_CONFIGURED');
    expect(channelStateKey(channel({ ready: false, notReadyCode: 'SOMETHING_ELSE' }))).toBe('conversation.notify.channel.notReady.NOT_LINKED');
    expect(channelStateKey(channel())).toBeNull();
    expect(channelToggleable(channel())).toBe(true);
    expect(channelToggleable(channel({ ready: false }))).toBe(false);
    expect(channelToggleable(channel({ ready: false, enabled: true }))).toBe(true);
    expect(channelToggleable(channel({ adminDisabled: true, enabled: true }))).toBe(false);
  });

  it('a notice\'s link is an anchor only when it is a path of the app; its tone follows the priority, then the category', () => {
    expect([noticeHref('/p/1?x=1'), noticeHref('/')]).toEqual(['/p/1?x=1', '/']);
    for (const bad of ['https://evil.example.org', '//evil.example.org', 'javascript:alert(1)', '/a b', '/a\\b', '', null, undefined]) expect(noticeHref(bad)).toBeNull();
    // a path that only NORMALISES to `//host` is no link either
    for (const trap of ['/.//evil.example.org', '/%2e//evil.example.org', '/a/..//evil.example.org', '/..//evil.example.org', '/%2E%2e//evil.example.org']) expect(noticeHref(trap)).toBeNull();
    expect(noticeHref('/a/../b?x=//y#//z')).toBe('/a/../b?x=//y#//z');
    expect(noticeToneClass('info', 'critical')).toBe('cq-notice--critical');
    expect(noticeToneClass('security', 'normal')).toBe('cq-notice--security');
  });

  it('formats a date in a language, empty for a value that is not a date', () => {
    expect(formatWhen(Date.UTC(2026, 10, 30, 12, 0), 'en')).toMatch(/2026/);
    expect(formatWhen(Number.NaN, 'en')).toBe('');
    expect(formatWhen(0, 'not a language')).not.toBe('');
  });

  it('the form makes a patch: quiet hours both or neither, a zone, the bypass; a bound alone or a malformed time is refused (as the server does)', () => {
    expect(prefsPatchOf({ start: '22:00', end: '07:00', timezone: ' Europe/Paris ', criticalBypass: false })).toEqual({ ok: true, patch: { quietHours: { start: '22:00', end: '07:00' }, timezone: 'Europe/Paris', criticalBypass: false } });
    expect(prefsPatchOf({ start: '', end: '', timezone: 'UTC', criticalBypass: true })).toEqual({ ok: true, patch: { quietHours: null, timezone: 'UTC', criticalBypass: true } });
    expect(prefsPatchOf({ start: '22:00', end: '', timezone: 'UTC', criticalBypass: true })).toEqual({ ok: false, field: 'quietHours' });
    expect(prefsPatchOf({ start: '', end: '07:00', timezone: 'UTC', criticalBypass: true })).toEqual({ ok: false, field: 'quietHours' });
    expect(prefsPatchOf({ start: '25:00', end: '07:00', timezone: 'UTC', criticalBypass: true })).toEqual({ ok: false, field: 'quietHours' });
    expect(prefsPatchOf({ start: '', end: '', timezone: '  ', criticalBypass: true })).toEqual({ ok: false, field: 'timezone' });
    const prefs: ConversationNotifyPrefsDto = { quietHours: { start: '22:00', end: '07:00' }, timezone: 'UTC', criticalBypass: false, routing: null, inappDisplay: 'browser', channels: [] };
    expect(formDefaultsOf(prefs)).toEqual({ start: '22:00', end: '07:00', timezone: 'UTC', criticalBypass: false, inappDisplay: 'browser' });
    // CX0: the in-app display joins the patch when the form gives a known one, never an unknown value
    expect(prefsPatchOf({ start: '', end: '', timezone: 'UTC', criticalBypass: true, inappDisplay: 'browser' })).toEqual({ ok: true, patch: { quietHours: null, timezone: 'UTC', criticalBypass: true, inappDisplay: 'browser' } });
    expect(prefsPatchOf({ start: '', end: '', timezone: 'UTC', criticalBypass: true, inappDisplay: 'popup' })).toEqual({ ok: true, patch: { quietHours: null, timezone: 'UTC', criticalBypass: true } });
    expect(formDefaultsOf({ ...prefs, quietHours: null })).toMatchObject({ start: '', end: '' });
  });
});

describe('web push in the browser', () => {
  it('turns the VAPID public key into bytes (base64url), and refuses anything else', () => {
    const point = Uint8Array.from({ length: 65 }, (_, index) => (index * 7 + 4) % 256);
    const encoded = btoa(String.fromCharCode(...point)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(Array.from(urlBase64ToUint8Array(encoded))).toEqual(Array.from(point));
    for (const bad of ['', 'a b', 'AAAA+AAA', 'AAAA/AAA', 'é']) expect(() => urlBase64ToUint8Array(bad)).toThrow();
  });

  it('the route\'s body of a subscription, with a bounded user agent; null when the endpoint or a key is missing', () => {
    expect(subscriptionBodyOf({ endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } }, 'x'.repeat(400))).toEqual({ endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' }, userAgent: 'x'.repeat(256) });
    expect(subscriptionBodyOf({ endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } })).toEqual({ endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } });
    const malformed: Array<Parameters<typeof subscriptionBodyOf>[0]> = [{}, { endpoint: '', keys: { p256dh: 'p', auth: 'a' } }, { endpoint: 'e', keys: { p256dh: 'p' } }, { endpoint: 'e', keys: null }];
    for (const bad of malformed) expect(subscriptionBodyOf(bad)).toBeNull();
  });

  it('support and state: unsupported without a service worker, push or notifications; denied once refused; the panel follows', () => {
    const all = { serviceWorker: true, pushManager: true, notification: true };
    expect(pushSupportOf({ ...all, serviceWorker: false })).toBe('unsupported');
    expect(pushSupportOf({ ...all, pushManager: false })).toBe('unsupported');
    expect(pushSupportOf({ ...all, notification: false })).toBe('unsupported');
    expect(pushSupportOf({ ...all, permission: 'denied' })).toBe('denied');
    expect(pushSupportOf({ ...all, permission: 'default' })).toBe('supported');
    expect(webPushStateOf({ loaded: false, available: true, support: 'supported', subscribed: false })).toEqual({ kind: 'loading' });
    expect(webPushStateOf({ loaded: true, available: false, support: 'supported', subscribed: false })).toEqual({ kind: 'unavailable' });
    expect(webPushStateOf({ loaded: true, available: true, support: 'unsupported', subscribed: true })).toEqual({ kind: 'unsupported' });
    expect(webPushStateOf({ loaded: true, available: true, support: 'denied', subscribed: false })).toEqual({ kind: 'denied' });
    expect(webPushStateOf({ loaded: true, available: true, support: 'supported', subscribed: false })).toEqual({ kind: 'off' });
    expect(webPushStateOf({ loaded: true, available: true, support: 'supported', subscribed: true })).toEqual({ kind: 'on' });
  });
});

describe('service worker handlers (installConversationPushHandlers)', () => {
  const ORIGIN = 'https://app.example.org';

  interface Fake {
    scope: PushScope;
    shown: Array<{ title: string; options?: { body?: string; tag?: string; data?: unknown } }>;
    opened: string[];
    navigated: string[];
    listeners: Record<string, (event: never) => void>;
  }

  function fake(windows: Array<{ url: string; withNavigate?: boolean }> = []): Fake {
    const state: Fake = { scope: undefined as never, shown: [], opened: [], navigated: [], listeners: {} };
    state.scope = {
      location: { origin: ORIGIN },
      registration: { showNotification: async (title, options) => void state.shown.push({ title, options }) },
      clients: {
        matchAll: async () => windows.map((client) => ({ url: client.url, focus: async () => undefined, ...(client.withNavigate ? { navigate: async (url: string) => void state.navigated.push(url) } : {}) })),
        openWindow: async (url) => void state.opened.push(url),
      },
      addEventListener: (type, listener) => void (state.listeners[type] = listener),
    };
    return state;
  }

  const push = (state: Fake, data: unknown): Promise<unknown>[] => {
    const waits: Promise<unknown>[] = [];
    state.listeners.push({ data: { json: () => data }, waitUntil: (promise: Promise<unknown>) => waits.push(promise) } as never);
    return waits;
  };
  const click = (state: Fake, data: unknown): { closed: boolean; waits: Promise<unknown>[] } => {
    const out = { closed: false, waits: [] as Promise<unknown>[] };
    state.listeners.notificationclick({ notification: { close: () => void (out.closed = true), data }, waitUntil: (promise: Promise<unknown>) => out.waits.push(promise) } as never);
    return out;
  };

  it('shows the notification with its tag (a re-send replaces it) and the link a click may open', async () => {
    const state = fake();
    installConversationPushHandlers(state.scope);
    await Promise.all(push(state, { title: 'Deployed', body: 'Done', tag: 'abc_DEF-123', url: '/p/1' }));
    expect(state.shown).toEqual([{ title: 'Deployed', options: { body: 'Done', tag: 'abc_DEF-123', data: { url: '/p/1' } } }]);
  });

  it('shows nothing for a malformed push (no title, not an object, bad JSON), drops a tag that is not an opaque token and a link that is not the app\'s', async () => {
    const state = fake();
    installConversationPushHandlers(state.scope);
    for (const bad of [null, 'text', 5, {}, { title: '' }, { body: 'x' }]) expect(push(state, bad)).toHaveLength(0);
    state.listeners.push({ data: { json: () => { throw new Error('bad json'); } }, waitUntil: () => { throw new Error('must not show'); } } as never);
    state.listeners.push({ data: null, waitUntil: () => { throw new Error('must not show'); } } as never);
    await Promise.all(push(state, { title: 'T', tag: 'not a token!', url: 'https://evil.example.org/x' }));
    expect(state.shown).toEqual([{ title: 'T', options: { body: '', data: { url: null } } }]);
  });

  it('bounds the words and parses the payload strictly', () => {
    expect(pushPayloadOf({ title: 't'.repeat(500), body: 'b'.repeat(5000) })).toMatchObject({ title: 't'.repeat(200), body: 'b'.repeat(1000), tag: undefined, url: undefined });
    expect(pushPayloadOf({ title: 'T', body: 5, tag: 7, url: 3 })).toEqual({ title: 'T', body: '', tag: undefined, url: undefined });
  });

  it('a click closes the notification and opens the link in a window of the app (navigating an open one), else the home page; a foreign link is never opened', async () => {
    const fresh = fake();
    installConversationPushHandlers(fresh.scope);
    const closed = click(fresh, { url: '/p/1' });
    await Promise.all(closed.waits);
    expect([closed.closed, fresh.opened]).toEqual([true, ['/p/1']]);
    const open = fake([{ url: `${ORIGIN}/x`, withNavigate: true }]);
    installConversationPushHandlers(open.scope);
    await Promise.all(click(open, { url: '/p/2?a=1#h' }).waits);
    expect([open.navigated, open.opened]).toEqual([['/p/2?a=1#h'], []]);
    const foreign = fake();
    installConversationPushHandlers(foreign.scope);
    for (const url of ['https://evil.example.org/x', '//evil.example.org/x', 'javascript:alert(1)', undefined, 42, `${ORIGIN}//evil.example.org`, '/.//evil.example.org']) await Promise.all(click(foreign, { url }).waits);
    expect(foreign.opened).toEqual(Array(7).fill('/'));
  });

  it('the click target is a path of the app or an absolute URL of its own origin, normalised; anything else is null', () => {
    expect(clickTargetOf('/p/1', ORIGIN)).toBe('/p/1');
    expect(clickTargetOf(`${ORIGIN}/p/1?x=1#y`, ORIGIN)).toBe('/p/1?x=1#y');
    for (const bad of [undefined, '', '//evil.example.org', 'https://evil.example.org/p', 'http://app.example.org/p', 'javascript:alert(1)', 'data:text/html,x', '/a\\b', 'https://app.example.org.evil.example/p']) expect(clickTargetOf(bad, ORIGIN)).toBeNull();
    // a same-origin URL or a path whose NORMALISED path starts with `//` would be opened as a protocol-relative link (an open redirect): refused, with backslash and tab variants
    for (const trap of [`${ORIGIN}//evil.example.org`, `${ORIGIN}//evil.example.org/x?q=1#h`, '/.//evil.example.org', '/%2e//evil.example.org', '/a/..//evil.example.org', '/..//evil.example.org', '/\\/evil.example.org', '\\\\evil.example.org', '/\t/evil.example.org', `${ORIGIN}/\\/evil.example.org`]) expect(clickTargetOf(trap, ORIGIN), trap).toBeNull();
    expect(clickTargetOf('/a/../b//c?x=//y', ORIGIN)).toBe('/b//c?x=//y');
  });
});

describe('the calls of the notify routes', () => {
  it('uses getApiUrl(conversation) and the resource paths, and sends the endpoint of an unsubscribe in the body of a POST (never in a URL: access logs)', async () => {
    calls.length = 0;
    outcome = { ok: {} };
    await conversationNotifyApi.prefs();
    await conversationNotifyApi.updatePrefs({ criticalBypass: false, channels: { webpush: true } });
    await conversationNotifyApi.webpush();
    await conversationNotifyApi.subscribe({ endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } });
    await conversationNotifyApi.unsubscribe('https://push.example/1?a=b&c');
    await conversationNotifyApi.notices();
    await conversationNotifyApi.notices({ unread: true, limit: 5 });
    await conversationNotifyApi.readNotice('00000000-0000-4000-8000-000000000000');
    const base = 'https://hub.test/api/v1#conversation/conversation/me';
    expect(calls).toEqual([
      { method: 'GET', url: `${base}/prefs` },
      { method: 'PUT', url: `${base}/prefs`, body: { criticalBypass: false, channels: { webpush: true } } },
      { method: 'GET', url: `${base}/webpush` },
      { method: 'POST', url: `${base}/webpush`, body: { endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } } },
      { method: 'POST', url: `${base}/webpush/unsubscribe`, body: { endpoint: 'https://push.example/1?a=b&c' } },
      { method: 'GET', url: `${base}/notices` },
      { method: 'GET', url: `${base}/notices?unread=1&limit=5` },
      { method: 'POST', url: `${base}/notices/00000000-0000-4000-8000-000000000000/read`, body: {} },
    ]);
  });

  it('a failure is { code, status, field } with a code of the module, UNKNOWN otherwise, and never a message', async () => {
    outcome = { fail: { code: 'ADMIN_DISABLED', statusCode: 403, message: 'select * from conv_user_channel' } };
    await expect(conversationNotifyApi.updatePrefs({ channels: { webpush: true } })).rejects.toEqual({ code: 'ADMIN_DISABLED', status: 403, field: null });
    outcome = { fail: { code: 'WHATEVER', statusCode: 500 } };
    await expect(conversationNotifyApi.prefs()).rejects.toEqual({ code: 'UNKNOWN', status: 500, field: null });
    expect(toNotifyError({ code: 'INVALID_INPUT', statusCode: 400, raw: { details: { field: 'quietHours' } } })).toEqual({ code: 'INVALID_INPUT', status: 400, field: 'quietHours' });
    expect(toNotifyError(null)).toEqual({ code: 'UNKNOWN', status: 0, field: null });
    outcome = { ok: {} };
  });
});
